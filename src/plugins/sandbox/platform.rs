//! Shared process supervision for Wasm and built-in workers. The latter
//! need a larger address space for Tokio, SQL and rendering.
use std::{
    io,
    process::{Child, Command},
};

#[cfg(windows)]
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};

#[cfg(target_os = "linux")]
const PARENT_PID: &str = "CHENJIABAO_WORKER_PARENT_PID";

pub(in crate::plugins) fn configure(command: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        use windows_sys::Win32::System::Threading::CREATE_NO_WINDOW;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(target_os = "linux")]
    command.env(PARENT_PID, std::process::id().to_string());
    #[cfg(not(any(windows, target_os = "linux")))]
    let _ = command;
}

/// Keep this in the supervisor until the worker has exited. The Windows job
/// is unnamed and non-inheritable, so a host exit also closes its last handle.
#[must_use]
pub(in crate::plugins) struct Containment {
    #[cfg(windows)]
    _job: OwnedHandle,
}

pub(super) fn attach(child: &Child) -> io::Result<Containment> {
    attach_with_limit(child, 128 << 20)
}

pub(in crate::plugins) fn attach_native(child: &Child) -> io::Result<Containment> {
    attach_with_limit(child, 384 << 20)
}

#[cfg(windows)]
fn attach_with_limit(child: &Child, bytes: usize) -> io::Result<Containment> {
    use std::ptr;
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_ACTIVE_PROCESS,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, JOB_OBJECT_LIMIT_PROCESS_MEMORY,
        JOBOBJECT_BASIC_LIMIT_INFORMATION, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JobObjectExtendedLimitInformation, SetInformationJobObject,
    };

    // SAFETY: null attributes request a non-inheritable handle. A successful
    // call transfers ownership of a new job handle to this caller.
    let handle = unsafe { CreateJobObjectW(ptr::null(), ptr::null()) };
    if handle.is_null() {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: the checked handle has no other owner and uses CloseHandle.
    let job = unsafe { OwnedHandle::from_raw_handle(handle) };
    let limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION {
        BasicLimitInformation: JOBOBJECT_BASIC_LIMIT_INFORMATION {
            LimitFlags: JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
                | JOB_OBJECT_LIMIT_ACTIVE_PROCESS
                | JOB_OBJECT_LIMIT_PROCESS_MEMORY,
            ActiveProcessLimit: 1,
            ..Default::default()
        },
        ProcessMemoryLimit: bytes,
        ..Default::default()
    };
    // SAFETY: the buffer matches the information class and lives through the
    // synchronous call. Both raw handles are borrowed from live owners.
    let assigned = unsafe {
        SetInformationJobObject(
            job.as_raw_handle(),
            JobObjectExtendedLimitInformation,
            ptr::from_ref(&limits).cast(),
            size_of_val(&limits) as u32,
        ) != 0
            && AssignProcessToJobObject(job.as_raw_handle(), child.as_raw_handle()) != 0
    };
    if !assigned {
        return Err(io::Error::last_os_error());
    }
    Ok(Containment { _job: job })
}

#[cfg(not(windows))]
fn attach_with_limit(_: &Child, _: usize) -> io::Result<Containment> {
    Ok(Containment {})
}

pub(super) fn restrict() -> io::Result<()> {
    restrict_with_limit(256 << 20)
}

pub(in crate::plugins) fn restrict_native() -> io::Result<()> {
    restrict_with_limit(768 << 20)
}

#[cfg(windows)]
fn restrict_with_limit(_: usize) -> io::Result<()> {
    use windows_sys::Win32::System::{
        Diagnostics::Debug::{
            GetErrorMode, SEM_FAILCRITICALERRORS, SEM_NOGPFAULTERRORBOX, SEM_NOOPENFILEERRORBOX,
            SetErrorMode,
        },
        ErrorReporting::{WER_FAULT_REPORTING_NO_UI, WerSetFlags},
    };

    // SAFETY: only process-local flags, set during single-threaded startup.
    let result = unsafe {
        SetErrorMode(
            GetErrorMode()
                | SEM_FAILCRITICALERRORS
                | SEM_NOGPFAULTERRORBOX
                | SEM_NOOPENFILEERRORBOX,
        );
        WerSetFlags(WER_FAULT_REPORTING_NO_UI)
    };
    if result < 0 {
        return Err(io::Error::other(format!("WerSetFlags: {result:#x}")));
    }
    Ok(())
}

#[cfg(target_os = "linux")]
fn restrict_with_limit(bytes: usize) -> io::Result<()> {
    let set_flag = |option, value: libc::c_ulong| {
        let zero: libc::c_ulong = 0;
        // SAFETY: the three prctl operations below accept one scalar argument.
        // All unused variadic arguments must be full-width unsigned longs.
        if unsafe { libc::prctl(option, value, zero, zero, zero) } != 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    };
    // Linux tracks the thread that spawned us. The supervisor must live as
    // long as the worker. Recheck the PID in case it exited before prctl.
    set_flag(libc::PR_SET_PDEATHSIG, libc::SIGKILL as libc::c_ulong)?;
    let parent = std::env::var(PARENT_PID).ok().and_then(|s| s.parse().ok());
    // SAFETY: getppid takes no arguments and returns the current parent PID.
    if parent != Some(unsafe { libc::getppid() }) {
        return Err(io::Error::new(
            io::ErrorKind::BrokenPipe,
            "worker parent exited",
        ));
    }
    set_flag(libc::PR_SET_NO_NEW_PRIVS, 1)?;
    set_flag(libc::PR_SET_DUMPABLE, 0)?;

    // Infer the resource argument type for both glibc and musl. Never loosen
    // a tighter limit inherited from a container or service manager.
    let cap = |resource, maximum: libc::rlim_t| {
        let mut limit = libc::rlimit {
            rlim_cur: 0,
            rlim_max: 0,
        };
        // SAFETY: the rlimit buffer is writable, aligned and valid for this call.
        if unsafe { libc::getrlimit(resource, &mut limit) } != 0 {
            return Err(io::Error::last_os_error());
        }
        limit.rlim_cur = limit.rlim_cur.min(maximum);
        limit.rlim_max = limit.rlim_cur;
        // SAFETY: setrlimit reads the initialized buffer during this call.
        if unsafe { libc::setrlimit(resource, &limit) } != 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    };
    cap(libc::RLIMIT_CORE, 0)?;
    cap(libc::RLIMIT_AS, bytes as libc::rlim_t)
}

#[cfg(not(any(windows, target_os = "linux")))]
fn restrict_with_limit(_: usize) -> io::Result<()> {
    Ok(())
}

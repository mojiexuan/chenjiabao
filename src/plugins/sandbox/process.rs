//! The parent owns pipes, never guest code. A separate thread owns each
//! Child so it can terminate the worker even while a pipe read/write blocks.
use super::{MAX_INPUT_BYTES, MAX_OUTPUT_BYTES, platform, protocol};
use crate::{Error, Result};
use axum::http::StatusCode;
use std::{
    io::{self, BufReader, BufWriter},
    process::{Child, ChildStdin, ChildStdout, Command, Stdio},
    sync::{Arc, Condvar, Mutex, mpsc},
    thread,
    time::{Duration, Instant},
};

const START: Duration = Duration::from_secs(5);
const CALL: Duration = Duration::from_millis(250);
const POLL: Duration = Duration::from_millis(50);
const TIMEOUT: &str = "插件进程超时";
const EXIT: &str = "插件进程异常退出或通信中断";
const CLOSED: &str = "插件进程已停止";

fn unavailable(reason: &'static str) -> Error {
    Error::new(StatusCode::SERVICE_UNAVAILABLE, reason)
}

type Observer = Box<dyn FnOnce(&'static str) + Send>;

#[derive(Default)]
struct State {
    deadline: Option<Instant>,
    end: Option<&'static str>,
    observer: Option<Observer>,
}

#[derive(Default)]
struct Control {
    meter: crate::plugins::monitor::Meter,
    state: Mutex<State>,
    wake: Condvar,
}

impl Control {
    fn state(&self) -> std::sync::MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn finish(&self, reason: &'static str) {
        let mut state = self.state();
        if state.end.is_some() {
            return;
        }
        self.meter.stop();
        state.end = Some(reason);
        let observer = state.observer.take();
        drop(state);
        self.wake.notify_one();
        if reason != CLOSED
            && let Some(notify) = observer
        {
            notify(reason);
        }
    }

    fn supervise(&self, child: &mut Child) {
        loop {
            let state = self.state();
            if state.end.is_some() {
                return;
            }
            let wait = state.deadline.map_or(POLL, |deadline| {
                deadline.saturating_duration_since(Instant::now()).min(POLL)
            });
            if wait.is_zero() {
                drop(state);
                return self.finish(TIMEOUT);
            }
            if !matches!(child.try_wait(), Ok(None)) {
                drop(state);
                return self.finish(EXIT);
            }
            drop(self.wake.wait_timeout(state, wait));
        }
    }
}

struct Worker(Child);

impl Drop for Worker {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

struct Pipes {
    writer: BufWriter<ChildStdin>,
    reader: BufReader<ChildStdout>,
}

fn launch() -> io::Result<(Worker, platform::Containment, Pipes)> {
    // /proc/self/exe keeps the running build even during an atomic upgrade.
    #[cfg(target_os = "linux")]
    let mut command = Command::new("/proc/self/exe");
    #[cfg(not(target_os = "linux"))]
    let mut command = Command::new(std::env::current_exe()?);
    command
        .env_clear()
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(windows)]
    if let Some(root) = std::env::var_os("SystemRoot") {
        command.env("SystemRoot", &root).current_dir(root);
    }
    #[cfg(unix)]
    command.current_dir("/");
    #[cfg(not(test))]
    command.arg("--plugin-worker");
    #[cfg(test)]
    command
        .args([
            "--exact",
            "plugins::sandbox::process::tests::worker_entry",
            "--nocapture",
            "--test-threads=1",
        ])
        .env("MJX_TEST_WORKER", "1");
    platform::configure(&mut command);
    let mut worker = Worker(command.spawn()?);
    let limits = platform::attach(&worker.0)?;
    let pipes = Pipes {
        writer: BufWriter::with_capacity(MAX_INPUT_BYTES + 16, worker.0.stdin.take().unwrap()),
        reader: BufReader::with_capacity(MAX_OUTPUT_BYTES + 16, worker.0.stdout.take().unwrap()),
    };
    Ok((worker, limits, pipes))
}

pub(crate) struct Program {
    control: Arc<Control>,
    pipes: Mutex<Pipes>,
}

impl Program {
    pub(crate) fn compile(wasm: &[u8]) -> Result<Self> {
        let control = Arc::new(Control::default());
        let supervisor = control.clone();
        let (send, receive) = mpsc::sync_channel(1);
        // This thread also stays alive for Linux's parent-death signal.
        thread::Builder::new()
            .name("plugin-watch".into())
            .stack_size(256 * 1024)
            .spawn(move || match launch() {
                Ok((mut worker, _limits, pipes)) => {
                    supervisor.meter.start(worker.0.id());
                    if send.send(Ok(pipes)).is_ok() {
                        supervisor.supervise(&mut worker.0);
                    }
                }
                Err(error) => {
                    let _ = send.send(Err(error));
                }
            })
            .map_err(|_| unavailable("无法启动插件监控线程"))?;
        let pipes = receive
            .recv_timeout(START)
            .map_err(|_| {
                control.finish(CLOSED);
                unavailable("插件进程启动超时")
            })?
            .map_err(|error| {
                tracing::error!(%error, "无法启动插件进程");
                unavailable("无法启动插件进程")
            })?;
        let program = Self {
            control,
            pipes: Mutex::new(pipes),
        };
        program.exchange(START, |pipes| {
            #[cfg(test)]
            tests::skip_harness(&mut pipes.reader)?;
            protocol::compile(&mut pipes.writer, &mut pipes.reader, wasm)
        })?;
        Ok(program)
    }

    pub(crate) fn render(&self, input: &str) -> Result<String> {
        let started = Instant::now();
        let result = self.exchange(CALL, |pipes| {
            protocol::render(&mut pipes.writer, &mut pipes.reader, input)
        });
        self.control.meter.finish(started, result.is_ok());
        result
    }
    pub(in crate::plugins) fn meter(&self) -> &crate::plugins::monitor::Meter {
        &self.control.meter
    }

    fn exchange<T>(
        &self,
        budget: Duration,
        call: impl FnOnce(&mut Pipes) -> io::Result<Result<T>>,
    ) -> Result<T> {
        let mut pipes = self.pipes.lock().map_err(|_| unavailable(EXIT))?;
        let deadline = Instant::now() + budget;
        {
            let mut state = self.control.state();
            if let Some(reason) = state.end {
                return Err(unavailable(reason));
            }
            state.deadline = Some(deadline);
        }
        let reply = call(&mut pipes);
        let mut state = self.control.state();
        state.deadline = None;
        // A rejected module is the last complete reply before a normal EOF.
        if let Ok(Err(error)) = reply {
            return Err(error);
        }
        let reason = if let Some(reason) = state.end {
            reason
        } else if Instant::now() >= deadline {
            TIMEOUT
        } else if let Ok(result) = reply {
            return result;
        } else {
            EXIT
        };
        drop(state);
        self.control.finish(reason);
        Err(unavailable(reason))
    }

    // Activate fault reporting only once the candidate has been committed.
    // An exit between validation and publication must not be missed.
    pub(crate) fn on_failure(&self, notify: impl FnOnce(&'static str) + Send + 'static) {
        let mut state = self.control.state();
        if let Some(reason) = state.end {
            drop(state);
            if reason != CLOSED {
                notify(reason);
            }
        } else if state.observer.is_none() {
            state.observer = Some(Box::new(notify));
        }
    }

    pub(crate) fn shutdown(&self) {
        self.control.finish(CLOSED);
    }
}

impl Drop for Program {
    fn drop(&mut self) {
        self.shutdown();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, Read, Write};

    // current_exe() in unit tests is libtest. Run the same real pipe server
    // after consuming only its bounded, test-only output prefix.
    #[test]
    fn worker_entry() {
        if std::env::var_os("MJX_TEST_WORKER").is_none() {
            return;
        }
        platform::restrict().unwrap();
        println!("MJX_PIPE_READY");
        io::stdout().flush().unwrap();
        std::process::exit(i32::from(protocol::serve().is_err()));
    }

    pub(super) fn skip_harness(reader: &mut impl BufRead) -> io::Result<()> {
        for line in reader.take(4096).lines() {
            if line?.ends_with("MJX_PIPE_READY") {
                return Ok(());
            }
        }
        Err(io::ErrorKind::InvalidData.into())
    }

    fn echo() -> Program {
        let wasm = wat::parse_str(
            r#"(module (memory (export "memory") 1)
            (func (export "render") (param i32 i32) (result i64)
                local.get 0 i64.extend_i32_u i64.const 32 i64.shl
                local.get 1 i64.extend_i32_u i64.or))"#,
        )
        .unwrap();
        Program::compile(&wasm).unwrap()
    }

    #[test]
    fn concurrent_calls_never_mix_frames() {
        let program = echo();
        thread::scope(|scope| {
            for i in 0..8 {
                let program = &program;
                scope.spawn(move || {
                    for j in 0..32 {
                        let input = format!("你好 {i} {j}");
                        assert_eq!(program.render(&input).unwrap(), input);
                    }
                });
            }
        });
    }

    #[test]
    fn watchdog_interrupts_blocked_io_and_reports_once() {
        let program = echo();
        let (send, receive) = mpsc::channel();
        program.on_failure(move |why| send.send(why).unwrap());
        let start = Instant::now();
        // No request sent. The worker will wait forever for the first byte.
        let error = program
            .exchange(CALL, |pipes| {
                pipes.reader.read_exact(&mut [0])?;
                Ok(Ok(()))
            })
            .unwrap_err();
        assert_eq!(error.message, TIMEOUT);
        assert_eq!(receive.recv_timeout(START).unwrap(), TIMEOUT);
        assert!(start.elapsed() < START);
        assert!(program.render("closed").is_err());
        assert!(receive.try_recv().is_err());
    }
}

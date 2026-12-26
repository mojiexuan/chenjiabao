//! Private, multiplexed RPC over two anonymous pipes. No socket or filesystem
//! endpoint. Blocking pipe operations never run on an HTTP/SQL executor thread.
use crate::{Error, Result, kernel::Module, plugins::sandbox::platform};
use axum::{body::Bytes, http::StatusCode};
use std::{
    collections::BTreeMap,
    env,
    io::{self, BufReader, BufWriter, Read, Write},
    process::{Child, ChildStdout, Command, Stdio},
    sync::{
        Arc, Condvar, Mutex,
        atomic::{AtomicBool, Ordering},
        mpsc::{self, Receiver, SyncSender},
    },
    thread,
    time::{Duration, Instant},
};
use tokio::sync::{OwnedSemaphorePermit, Semaphore, oneshot};

const START: Duration = Duration::from_secs(5);
const DEADLINE: Duration = Duration::from_secs(5);
const POLL: Duration = Duration::from_millis(50);
const PENDING: usize = 128;
const MAX_INPUT: usize = 8 << 20;
pub(super) const MAX_OUTPUT: usize = 16 << 20;
const INPUT_BUDGET: usize = 32 << 20;
const OUTPUT_BUDGET: usize = 64 << 20;
const READY: &[u8; 8] = b"MJX-BIZ1";
const REQUEST: [u8; 4] = *b"REQ1";
const RESPONSE: [u8; 4] = *b"RES1";

fn invalid() -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, "业务插件通信无效")
}

fn unavailable() -> Error {
    Error::new(StatusCode::SERVICE_UNAVAILABLE, "业务插件暂不可用")
}

fn busy() -> Error {
    Error::new(StatusCode::SERVICE_UNAVAILABLE, "业务插件繁忙，请稍后重试")
}

struct Frame {
    id: u64,
    bytes: Bytes,
}

impl Frame {
    fn read_header(reader: &mut impl Read, op: [u8; 4], limit: usize) -> io::Result<(u64, usize)> {
        let mut header = [0; 16];
        reader.read_exact(&mut header)?;
        let id = u64::from_le_bytes(header[4..12].try_into().unwrap());
        let len = u32::from_le_bytes(header[12..].try_into().unwrap()) as usize;
        if header[..4] != op || id == 0 || len > limit {
            return Err(invalid());
        }
        Ok((id, len))
    }

    fn body(reader: &mut impl Read, len: usize) -> io::Result<Bytes> {
        let mut data = vec![0; len];
        reader.read_exact(&mut data)?;
        Ok(data.into())
    }

    fn write(self, writer: &mut impl Write, op: [u8; 4]) -> io::Result<()> {
        let mut header = [0; 16];
        header[..4].copy_from_slice(&op);
        header[4..12].copy_from_slice(&self.id.to_le_bytes());
        header[12..].copy_from_slice(&(self.bytes.len() as u32).to_le_bytes());
        writer.write_all(&header)?;
        writer.write_all(&self.bytes)?;
        writer.flush()
    }
}

// Hold the budget until the caller actually takes the buffered reply. Pending
// IDs are retired on a full response even if the HTTP request was cancelled.
type Reply = (Bytes, OwnedSemaphorePermit);

struct Pending {
    deadline: Instant,
    bytes: usize,
    reply: oneshot::Sender<Reply>,
}

#[derive(Default)]
struct Calls {
    next: u64,
    bytes: usize,
    pending: BTreeMap<u64, Pending>,
    writer: Option<SyncSender<Frame>>,
}

#[derive(Default)]
struct Control {
    meter: crate::plugins::monitor::Meter,
    reason: std::sync::OnceLock<&'static str>,
    dead: AtomicBool,
    calls: Mutex<Calls>,
    wake: Condvar,
}

impl Control {
    fn calls(&self) -> std::sync::MutexGuard<'_, Calls> {
        self.calls.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn stop(&self) {
        if !self.dead.swap(true, Ordering::AcqRel) {
            let calls = std::mem::take(&mut *self.calls());
            self.wake.notify_one();
            // Disconnect the writer and wake every caller, outside the lock.
            drop(calls);
        }
    }

    fn enqueue(&self, input: Bytes) -> Result<oneshot::Receiver<Reply>> {
        if input.len() > MAX_INPUT {
            return Err(Error::new(
                StatusCode::PAYLOAD_TOO_LARGE,
                "业务插件请求过大",
            ));
        }
        let mut calls = self.calls();
        if self.dead.load(Ordering::Acquire) {
            return Err(unavailable());
        }
        if calls.pending.len() >= PENDING || calls.bytes + input.len() > INPUT_BUDGET {
            return Err(busy());
        }
        let id = calls.next.checked_add(1).ok_or_else(unavailable)?;
        let bytes = input.len();
        // Keep issuance and queuing under one lock so the child can reject
        // replayed/out-of-order requests without remembering previous bodies.
        let writer = calls.writer.as_ref().ok_or_else(unavailable)?;
        if writer.try_send(Frame { id, bytes: input }).is_err() {
            drop(calls);
            self.stop();
            return Err(unavailable());
        }
        let (reply, receive) = oneshot::channel();
        calls.next = id;
        calls.bytes += bytes;
        calls.pending.insert(
            id,
            Pending {
                deadline: Instant::now() + DEADLINE,
                bytes,
                reply,
            },
        );
        Ok(receive)
    }

    fn receive(&self, reader: &mut impl Read, budget: &Arc<Semaphore>) -> io::Result<()> {
        let (id, len) = Frame::read_header(reader, RESPONSE, MAX_OUTPUT)?;
        if !self.calls().pending.contains_key(&id) {
            return Err(invalid());
        }
        // Only this dedicated reply thread ever acquires the budget. Apply
        // backpressure when callers have not yet consumed large responses.
        while budget.available_permits() < len {
            if self.dead.load(Ordering::Acquire) {
                return Err(io::ErrorKind::BrokenPipe.into());
            }
            thread::sleep(Duration::from_millis(1));
        }
        let permit = budget
            .clone()
            .try_acquire_many_owned(len as u32)
            .map_err(|_| invalid())?;
        let bytes = Frame::body(reader, len)?;
        let mut calls = self.calls();
        if Instant::now() >= calls.pending.get(&id).ok_or_else(invalid)?.deadline {
            let _ = self.reason.set("业务进程响应超时");
            return Err(io::ErrorKind::TimedOut.into());
        }
        let call = calls.pending.remove(&id).ok_or_else(invalid)?;
        calls.bytes -= call.bytes;
        drop(calls);
        let _ = call.reply.send((bytes, permit));
        Ok(())
    }

    fn monitor(&self, child: &mut Child) -> io::Result<()> {
        loop {
            if self.dead.load(Ordering::Acquire) {
                return Ok(());
            }
            if child.try_wait()?.is_some() {
                return Err(io::ErrorKind::BrokenPipe.into());
            }
            // Sequential IDs and equal budgets mean the first ID always
            // has the earliest deadline, even with out-of-order completion.
            let calls = self.calls();
            let wait = calls.pending.first_key_value().map_or(POLL, |(_, call)| {
                call.deadline
                    .saturating_duration_since(Instant::now())
                    .min(POLL)
            });
            if wait.is_zero() {
                let _ = self.reason.set("业务进程响应超时");
                return Err(io::ErrorKind::TimedOut.into());
            }
            if self.dead.load(Ordering::Acquire) {
                return Ok(());
            }
            drop(self.wake.wait_timeout(calls, wait));
        }
    }
}

pub(super) struct Worker(Arc<Control>);

impl Worker {
    pub(super) async fn call(&self, input: Bytes) -> Result<Bytes> {
        let started = Instant::now();
        let result = match self.0.enqueue(input) {
            Ok(reply) => reply
                .await
                .map(|(bytes, _)| bytes)
                .map_err(|_| unavailable()),
            Err(error) => Err(error),
        };
        self.0.meter.finish(started, result.is_ok());
        result
    }

    pub(super) fn meter(&self) -> &crate::plugins::monitor::Meter {
        &self.0.meter
    }

    pub(super) fn reason(&self) -> &'static str {
        self.0
            .reason
            .get()
            .copied()
            .unwrap_or("业务进程异常退出或通信中断")
    }

    pub(super) fn healthy(&self) -> bool {
        !self.0.dead.load(Ordering::Acquire)
    }

    pub(super) fn fail(&self) {
        let _ = self.0.reason.set("业务进程响应无效");
        self.0.stop();
    }
}

impl Drop for Worker {
    fn drop(&mut self) {
        self.fail();
    }
}

struct Process(Child);

impl Drop for Process {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn command(module: Module) -> io::Result<Command> {
    #[cfg(target_os = "linux")]
    let mut cmd = Command::new("/proc/self/exe");
    #[cfg(not(target_os = "linux"))]
    let mut cmd = Command::new(env::current_exe()?);
    cmd.arg("--business-worker")
        .arg(module.id())
        .env_clear()
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(windows)]
    if let Some(root) = env::var_os("SystemRoot") {
        cmd.env("SystemRoot", &root).current_dir(root);
    }
    #[cfg(unix)]
    cmd.current_dir("/");
    let mut inherit = |keys: &[&str]| {
        for key in keys {
            if let Some(value) = env::var_os(key) {
                cmd.env(key, value);
            }
        }
    };
    inherit(&[
        "DB_HOST",
        "DB_PORT",
        "DB_NAME",
        "DB_USER",
        "DB_PASSWORD",
        "NODE_ENV",
        "NUXT_PUBLIC_SITE_URL",
        "CMS_THEME",
    ]);
    if module == Module::Comments {
        inherit(&["NUXT_SESSION_PASSWORD"]);
    }
    let connections = env::var("DB_POOL_SIZE")
        .ok()
        .and_then(|s| s.parse::<u32>().ok())
        .unwrap_or(4)
        .clamp(1, 4);
    cmd.env("DB_POOL_SIZE", connections.to_string());
    platform::configure(&mut cmd);
    Ok(cmd)
}

fn thread(name: &str, run: impl FnOnce() + Send + 'static) -> io::Result<()> {
    thread::Builder::new()
        .name(name.into())
        .stack_size(256 * 1024)
        .spawn(run)?;
    Ok(())
}

fn replies(stdout: ChildStdout, control: &Control, ready: SyncSender<()>) -> io::Result<()> {
    let mut reader = BufReader::with_capacity(64 << 10, stdout);
    let mut banner = [0; 8];
    reader.read_exact(&mut banner)?;
    if &banner != READY || ready.send(()).is_err() {
        return Err(invalid());
    }
    let budget = Arc::new(Semaphore::new(OUTPUT_BUDGET));
    loop {
        control.receive(&mut reader, &budget)?;
    }
}

fn supervise(module: Module, control: &Arc<Control>, ready: SyncSender<()>) -> io::Result<()> {
    let mut process = Process(command(module)?.spawn()?);
    control.meter.start(process.0.id());
    let _limits = platform::attach_native(&process.0)?;
    let stdin = process.0.stdin.take().ok_or_else(invalid)?;
    let stdout = process.0.stdout.take().ok_or_else(invalid)?;
    let (writer, requests): (_, Receiver<Frame>) = mpsc::sync_channel(PENDING);
    {
        let mut calls = control.calls();
        // A slow operating-system spawn can finish after startup timed out.
        // Never publish a new sender after stop() disconnected all channels.
        if control.dead.load(Ordering::Acquire) {
            return Ok(());
        }
        calls.writer = Some(writer);
    }
    let tx = control.clone();
    thread("business-send", move || {
        let mut output = BufWriter::with_capacity(16 << 10, stdin);
        while let Ok(frame) = requests.recv() {
            if tx.dead.load(Ordering::Acquire) || frame.write(&mut output, REQUEST).is_err() {
                break;
            }
        }
        tx.stop();
    })?;
    let rx = control.clone();
    thread("business-recv", move || {
        let _ = replies(stdout, &rx, ready);
        rx.stop();
    })?;
    control.monitor(&mut process.0)
}

pub(super) fn spawn(module: Module) -> Result<Worker> {
    let worker = Worker(Arc::new(Control::default()));
    let control = worker.0.clone();
    let (ready, started) = mpsc::sync_channel(1);
    // Linux binds the parent-death signal to this spawning thread. Never
    // use a temporary runtime thread to own the process itself.
    thread("business-watch", move || {
        let result = supervise(module, &control, ready);
        control.stop();
        if let Err(error) = result {
            tracing::warn!(plugin=module.id(),%error,"业务插件进程已停止");
        }
    })
    .map_err(|_| unavailable())?;
    started.recv_timeout(START).map_err(|_| unavailable())?;
    if !worker.healthy() {
        return Err(unavailable());
    }
    Ok(worker)
}

fn incoming(reader: &mut impl Read, send: tokio::sync::mpsc::Sender<Frame>) -> io::Result<()> {
    let mut previous: u64 = 0;
    loop {
        let (id, len) = Frame::read_header(reader, REQUEST, MAX_INPUT)?;
        if previous.checked_add(1) != Some(id) {
            return Err(invalid());
        }
        previous = id;
        let bytes = Frame::body(reader, len)?;
        send.blocking_send(Frame { id, bytes })
            .map_err(|_| invalid())?;
    }
}

fn outgoing(mut frames: tokio::sync::mpsc::Receiver<Frame>) -> io::Result<()> {
    let mut output = BufWriter::with_capacity(64 << 10, io::stdout().lock());
    output.write_all(READY)?;
    output.flush()?;
    while let Some(frame) = frames.blocking_recv() {
        frame.write(&mut output, RESPONSE)?;
    }
    Ok(())
}

/// Called only after the worker's application and database pool are prepared.
/// Errors returned by the handler indicate a broken RPC contract. Normal
/// HTTP errors are encoded as successful application replies.
pub(super) async fn serve<F, Fut>(handler: F) -> io::Result<()>
where
    F: Fn(Bytes) -> Fut + Send + Sync + 'static,
    Fut: Future<Output = Result<Bytes>> + Send + 'static,
{
    let (send, mut requests) = tokio::sync::mpsc::channel(16);
    let (responses, receive) = tokio::sync::mpsc::channel(4);
    let (failed, mut done) = oneshot::channel();
    thread("business-input", move || {
        let _ = incoming(&mut io::stdin().lock(), send);
    })?;
    thread("business-output", move || {
        let _ = failed.send(outgoing(receive));
    })?;
    let mut running = tokio::task::JoinSet::new();
    loop {
        tokio::select! {
            status = &mut done => return status.map_err(|_| invalid())?,
            request = requests.recv(), if running.len() < 16 => {
                let Frame { id, bytes } = request.ok_or_else(invalid)?;
                let work = handler(bytes);
                running.spawn(async move { (id, work.await) });
            }
            completed = running.join_next(), if !running.is_empty() => {
                let (id, result) = completed.ok_or_else(invalid)?.map_err(|_| invalid())?;
                let bytes = result.map_err(|_| invalid())?;
                if bytes.len() > MAX_OUTPUT {
                    return Err(invalid());
                }
                responses.send(Frame { id, bytes }).await.map_err(|_| invalid())?;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn channel() -> (Control, Receiver<Frame>) {
        let control = Control::default();
        let (writer, receive) = mpsc::sync_channel(PENDING);
        control.calls().writer = Some(writer);
        (control, receive)
    }

    fn encode(id: u64, text: &'static [u8]) -> Vec<u8> {
        let mut out = Vec::new();
        Frame {
            id,
            bytes: Bytes::from_static(text),
        }
        .write(&mut out, RESPONSE)
        .unwrap();
        out
    }

    #[test]
    fn out_of_order_and_cancelled_replies_retire_only_their_own_ids() {
        let (control, requests) = channel();
        let mut first = control.enqueue(Bytes::from_static(b"one")).unwrap();
        drop(control.enqueue(Bytes::from_static(b"two")).unwrap());
        let mut last = control.enqueue(Bytes::from_static(b"three")).unwrap();
        for id in 1..=3 {
            assert_eq!(requests.try_recv().unwrap().id, id);
        }
        let budget = Arc::new(Semaphore::new(100));
        for (id, bytes) in [(3, &b"last"[..]), (2, b"discard"), (1, b"first")] {
            control
                .receive(&mut encode(id, bytes).as_slice(), &budget)
                .unwrap();
        }
        assert_eq!(budget.available_permits(), 91);
        assert_eq!(first.try_recv().unwrap().0, b"first"[..]);
        assert_eq!(last.try_recv().unwrap().0, b"last"[..]);
        assert_eq!(budget.available_permits(), 100);
        assert!(control.calls().pending.is_empty());
        assert_eq!(control.calls().bytes, 0);
        assert!(
            control
                .receive(&mut encode(3, b"repeat").as_slice(), &budget)
                .is_err()
        );
    }

    #[test]
    fn rejects_bad_frames_before_allocating_or_accepting_another_request() {
        let mut oversized = encode(1, b"");
        oversized[12..].copy_from_slice(&u32::MAX.to_le_bytes());
        for mut wire in [encode(0, b""), oversized] {
            wire.extend_from_slice(b"body");
            let mut input = wire.as_slice();
            assert!(Frame::read_header(&mut input, RESPONSE, MAX_OUTPUT).is_err());
            assert_eq!(input, b"body");
        }
        assert!(Frame::read_header(&mut encode(1, b"").as_slice(), REQUEST, MAX_INPUT).is_err());
        let mut wire = Vec::new();
        for _ in 0..2 {
            Frame {
                id: 1,
                bytes: Bytes::new(),
            }
            .write(&mut wire, REQUEST)
            .unwrap();
        }
        let (tx, mut rx) = tokio::sync::mpsc::channel(2);
        assert!(incoming(&mut wire.as_slice(), tx).is_err());
        assert_eq!(rx.try_recv().unwrap().id, 1);
        assert!(rx.try_recv().is_err());
    }

    #[test]
    fn saturation_is_recoverable_and_shutdown_fails_every_pending_call() {
        let (control, requests) = channel();
        let mut waiters = (0..PENDING)
            .map(|_| control.enqueue(Bytes::new()).unwrap())
            .collect::<Vec<_>>();
        assert!(control.enqueue(Bytes::new()).is_err());
        assert!(!control.dead.load(Ordering::Acquire));
        let budget = Arc::new(Semaphore::new(100));
        assert_eq!(requests.try_recv().unwrap().id, 1);
        control
            .receive(&mut encode(1, b"ok").as_slice(), &budget)
            .unwrap();
        assert_eq!(waiters[0].try_recv().unwrap().0, b"ok"[..]);
        waiters.push(control.enqueue(Bytes::new()).unwrap());
        control.stop();
        control.stop();
        for mut waiter in waiters.into_iter().skip(1) {
            assert!(matches!(
                waiter.try_recv(),
                Err(oneshot::error::TryRecvError::Closed)
            ));
        }
        assert!(control.enqueue(Bytes::new()).is_err());
    }
}

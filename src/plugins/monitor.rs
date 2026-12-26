//! Local to one host. Only atomics on the RPC path. Never retain a worker or
//! a router generation in the monitor.
use serde::Serialize;
use std::{
    collections::BTreeMap,
    sync::atomic::{AtomicU32, AtomicU64, Ordering::Relaxed},
    time::{Duration, Instant},
};

#[derive(Default)]
pub(super) struct Meter {
    pid: AtomicU32,
    calls: AtomicU64,
    errors: AtomicU64,
    sum: AtomicU64,
    last: AtomicU64,
    peak: AtomicU64,
}
impl Meter {
    pub fn start(&self, pid: u32) {
        self.pid.store(pid, Relaxed);
    }
    pub fn stop(&self) {
        self.pid.store(0, Relaxed);
    }
    pub fn finish(&self, start: Instant, ok: bool) {
        let micros = start.elapsed().as_micros() as u64;
        self.sum.fetch_add(micros, Relaxed);
        self.last.store(micros, Relaxed);
        self.peak.fetch_max(micros, Relaxed);
        if !ok {
            self.errors.fetch_add(1, Relaxed);
        }
        self.calls.fetch_add(1, Relaxed);
    }
}

#[derive(Default, Clone, Serialize)]
pub(crate) struct Status {
    pub id: String,
    pub name: String,
    pub native: bool,
    pub enabled: bool,
    pub pid: Option<u32>,
    pub calls: u64,
    pub errors: u64,
    pub avg_us: u64,
    pub last_us: u64,
    pub peak_us: u64,
    pub fault: Option<String>,
    #[serde(skip)]
    retryable: bool,
}
impl Status {
    pub(super) fn new(
        id: &str,
        name: &str,
        native: bool,
        enabled: bool,
        meter: Option<&Meter>,
        fault: Option<String>,
        retryable: bool,
    ) -> Self {
        let mut row = Self {
            id: id.into(),
            name: name.into(),
            native,
            enabled,
            fault,
            retryable,
            ..Self::default()
        };
        if let Some(m) = meter {
            row.pid = Some(m.pid.load(Relaxed)).filter(|p| *p != 0);
            row.calls = m.calls.load(Relaxed);
            row.errors = m.errors.load(Relaxed);
            row.avg_us = m.sum.load(Relaxed).checked_div(row.calls).unwrap_or(0);
            row.last_us = m.last.load(Relaxed);
            row.peak_us = m.peak.load(Relaxed);
        }
        row
    }
}

#[derive(Serialize)]
pub(crate) struct Row {
    #[serde(flatten)]
    pub status: Status,
    pub state: &'static str,
    pub last_fault: Option<String>,
    pub restarts: u64,
    pub attempts: u64,
    pub failures: u64,
    pub retry_ms: Option<u64>,
    pub cpu_pct: Option<f64>,
    pub rss_bytes: Option<u64>,
}

#[derive(Default)]
struct Health {
    streak: u32,
    due: Option<Instant>,
    since: Option<Instant>,
    last_fault: Option<String>,
    attempts: u64,
    failures: u64,
    restarts: u64,
    pid: Option<u32>,
    previous: Option<Status>,
}
struct Policy {
    base: Duration,
    cooldown: Duration,
    stable: Duration,
}
const LIMIT: u32 = 3;
impl Default for Policy {
    fn default() -> Self {
        fn ms(name: &str, default: u64) -> Duration {
            let value = std::env::var(name)
                .ok()
                .and_then(|s| s.parse().ok())
                .unwrap_or(default);
            Duration::from_millis(value.clamp(300, 3_600_000))
        }
        let base = ms("CMS_RECOVERY_BASE_MS", 10000).min(Duration::from_secs(60));
        Self {
            base,
            cooldown: ms("CMS_RECOVERY_COOLDOWN_MS", 300000).max(base * 4),
            stable: ms("CMS_RECOVERY_STABLE_MS", 60000),
        }
    }
}

impl Health {
    fn reset(&mut self) {
        self.streak = 0;
        self.due = None;
        self.since = None;
    }
    fn observe(&mut self, s: &Status, now: Instant, policy: &Policy) {
        if let Some(reason) = &s.fault {
            if self.since.is_some() || self.last_fault.as_ref() != Some(reason) {
                self.last_fault = Some(reason.clone());
                self.failures += 1;
            }
            self.since = None;
            if s.enabled && s.retryable {
                self.due.get_or_insert_with(|| {
                    now + if self.streak >= LIMIT {
                        policy.cooldown
                    } else {
                        policy.base * (1 << self.streak)
                    }
                });
            } else {
                self.reset();
            }
        } else if !s.enabled {
            self.reset();
            self.pid = None;
        } else {
            if self.due.take().is_some() || (self.pid.is_some() && self.pid != s.pid) {
                self.restarts += 1;
                self.since = None;
            }
            self.pid = s.pid;
            let since = self.since.get_or_insert(now);
            if now.duration_since(*since) >= policy.stable {
                self.streak = 0;
            }
        }
        if s.pid.is_some() {
            self.previous = Some(s.clone());
        }
    }
    fn attempt(&mut self, now: Instant, policy: &Policy) {
        self.attempts += 1;
        self.streak = self.streak.saturating_add(1);
        // Reserve a retry before dropping the lock. Even a failed DB commit
        // or failed process launch must pay the next backoff interval.
        self.due = Some(
            now + if self.streak >= LIMIT {
                policy.cooldown
            } else {
                policy.base * (1 << self.streak)
            },
        );
    }
    fn row(&self, mut status: Status, now: Instant) -> Row {
        let state = if status.fault.is_some() {
            if self.due.is_none() {
                "isolated"
            } else if self.streak >= LIMIT {
                "open"
            } else {
                "backoff"
            }
        } else if !status.enabled {
            "disabled"
        } else if self.streak > 0 {
            "probing"
        } else {
            "healthy"
        };
        if status.calls == 0
            && status.pid.is_none()
            && status.fault.is_some()
            && let Some(p) = &self.previous
        {
            status.calls = p.calls;
            status.errors = p.errors;
            status.last_us = p.last_us;
            status.avg_us = p.avg_us;
            status.peak_us = p.peak_us;
        }
        Row {
            status,
            state,
            last_fault: self.last_fault.clone(),
            restarts: self.restarts,
            attempts: self.attempts,
            failures: self.failures,
            retry_ms: self
                .due
                .map(|t| t.saturating_duration_since(now).as_millis() as u64),
            cpu_pct: None,
            rss_bytes: None,
        }
    }
}
#[derive(Default)]
pub(super) struct Recovery {
    policy: Policy,
    health: BTreeMap<String, Health>,
}
impl Recovery {
    pub fn update(&mut self, current: &[Status], manual: Option<&str>) {
        let now = Instant::now();
        self.health
            .retain(|id, _| current.iter().any(|s| &s.id == id));
        for s in current {
            let h = self.health.entry(s.id.clone()).or_default();
            if manual == Some(&s.id) {
                h.streak = 0;
                h.since = None;
            }
            h.observe(s, now, &self.policy);
        }
    }
    pub fn next(&mut self, current: &[Status]) -> Option<(String, bool)> {
        self.update(current, None);
        let now = Instant::now();
        let s = current
            .iter()
            .filter(|s| self.health[&s.id].due.is_some_and(|t| t <= now))
            .min_by_key(|s| self.health[&s.id].due)?;
        self.health.get_mut(&s.id)?.attempt(now, &self.policy);
        Some((s.id.clone(), s.native))
    }
    pub fn rows(&mut self, current: Vec<Status>) -> Vec<Row> {
        self.update(&current, None);
        let now = Instant::now();
        current
            .into_iter()
            .map(|s| self.health[&s.id].row(s, now))
            .collect()
    }
}

#[cfg(windows)]
fn sample(pid: u32) -> Option<(u64, u64)> {
    use std::os::windows::io::{FromRawHandle, OwnedHandle};
    use windows_sys::Win32::{
        Foundation::FILETIME,
        System::{ProcessStatus::*, Threading::*},
    };
    // SAFETY: query-only process handle, owned for the duration of the calls.
    // All output buffers have the exact size and alignment required by Win32.
    unsafe {
        let p = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, 0, pid);
        if p.is_null() {
            return None;
        }
        let _owned = OwnedHandle::from_raw_handle(p);
        let mut m: PROCESS_MEMORY_COUNTERS = std::mem::zeroed();
        let [mut start, mut end, mut kernel, mut user] = [FILETIME::default(); 4];
        if GetProcessTimes(p, &mut start, &mut end, &mut kernel, &mut user) == 0
            || K32GetProcessMemoryInfo(p, &mut m, std::mem::size_of_val(&m) as u32) == 0
        {
            return None;
        }
        let ticks = |v: FILETIME| (v.dwHighDateTime as u64) << 32 | v.dwLowDateTime as u64;
        Some(((ticks(kernel) + ticks(user)) * 100, m.WorkingSetSize as u64))
    }
}
#[cfg(target_os = "linux")]
fn sample(pid: u32) -> Option<(u64, u64)> {
    let stat = std::fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
    let mut fields = stat.rsplit_once(')')?.1.split_whitespace();
    let user = fields.nth(11)?.parse::<u64>().ok()?;
    let kernel = fields.next()?.parse::<u64>().ok()?;
    let rss = fields.nth(8)?.parse::<u64>().ok()?;
    // SAFETY: sysconf takes only the constant selector; no pointers.
    let (hz, page) = unsafe {
        (
            libc::sysconf(libc::_SC_CLK_TCK),
            libc::sysconf(libc::_SC_PAGESIZE),
        )
    };
    if hz <= 0 || page <= 0 {
        return None;
    }
    Some((
        ((user + kernel) as u128 * 1_000_000_000 / hz as u128) as u64,
        rss * page as u64,
    ))
}
#[cfg(not(any(target_os = "linux", windows)))]
fn sample(_: u32) -> Option<(u64, u64)> {
    None
}

pub(crate) async fn resources(mut rows: Vec<Row>) -> Vec<Row> {
    let start = Instant::now();
    let baseline: Vec<_> = rows.iter().map(|r| r.status.pid.and_then(sample)).collect();
    tokio::time::sleep(Duration::from_millis(120)).await;
    for (r, first) in rows.iter_mut().zip(baseline) {
        if let (Some((before, _)), Some((after, rss))) = (first, r.status.pid.and_then(sample)) {
            r.cpu_pct = Some(
                after.saturating_sub(before) as f64 * 100.0 / start.elapsed().as_nanos() as f64,
            );
            r.rss_bytes = Some(rss);
        }
    }
    rows
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn breaker_and_stable_window() {
        let mut h = Health::default();
        let t = Instant::now();
        let s = Duration::from_secs(1);
        let p = Policy {
            base: s,
            cooldown: s * 20,
            stable: s * 10,
        };
        let mut status = Status::new("test", "", true, true, None, Some("timeout".into()), true);
        h.observe(&status, t, &p);
        for n in [1, 3, 7, 27] {
            assert_eq!(h.due, Some(t + s * n));
            h.attempt(t + s * n, &p);
        }
        assert_eq!(h.row(status.clone(), t).state, "open");
        status.fault = None;
        h.observe(&status, t + s * 28, &p);
        assert_eq!(h.row(status.clone(), t).state, "probing");
        h.observe(&status, t + s * 38, &p);
        assert_eq!(h.row(status.clone(), t).state, "healthy");
        assert_eq!((h.attempts, h.restarts), (4, 1));
        status.fault = Some("invalid".into());
        status.retryable = false;
        h.observe(&status, t + s * 39, &p);
        assert!(h.due.is_none());
        status.retryable = true;
        status.enabled = false;
        h.observe(&status, t + s * 40, &p);
        assert!(h.due.is_none());
    }
    #[test]
    #[cfg(any(windows, target_os = "linux"))]
    fn reads_real_resident_memory() {
        assert!(sample(std::process::id()).unwrap().1 > 0);
    }
}

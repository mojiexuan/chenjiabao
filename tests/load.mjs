// TEST_PG_BIN=/path/to/bin node tests/load.mjs <candidate>
// All targets are local copies backed by a fresh, isolated cluster.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { availableParallelism } from 'node:os'
import { createHistogram } from 'node:perf_hooks'
import { createInterface } from 'node:readline'
import { Worker } from 'node:worker_threads'
import { read, withServers } from './bench-fixture.mjs'

assert.equal(process.argv.length, 3, '用法：node tests/load.mjs <待测程序>')
function integer(value, min, max) {
  const n = Number(value)
  assert.ok(Number.isSafeInteger(n) && n >= min && n <= max, '参数超出范围 ' + value)
  return n
}
const steps = (process.env.BENCH_STEPS || '500,1000,5000').split(',').map(v => integer(v, 1, 5000))
const seconds = integer(process.env.BENCH_SECONDS || 15, 1, 3600)
const soak = integer(process.env.BENCH_SOAK_SECONDS || 0, 0, 86400)
const soakReaders = integer(process.env.BENCH_SOAK_READERS || steps[0], 1, 5000)
const maxReaders = Math.max(...steps, soak ? soakReaders : 1)
const count = Math.min(maxReaders, integer(process.env.BENCH_WORKERS || Math.min(16, Math.ceil(availableParallelism() / 2)), 1, 16))
const encoding = process.env.BENCH_ENCODING || 'identity'
assert.ok(['identity', 'gzip'].includes(encoding))
const routes = {
  '/':'并发测试文章',
  '/posts':'并发测试文章',
  '/posts/bench-1':'这是一条测试评论',
}
const paths = process.env.BENCH_PATH ? [process.env.BENCH_PATH] : Object.keys(routes)
for (const path of paths) assert.ok(Object.hasOwn(routes, path), '路径不在测试列表中')
const counter = new Int32Array(new SharedArrayBuffer(12))
process.once('SIGINT', () => Atomics.store(counter, 0, 1))

// Sample only the server PID. Never include the client or database in RSS.
// One long-lived PowerShell process avoids cold-starting one every second.
async function memory(pid) {
  const windows = process.platform === 'win32'
  const child = windows
    ? spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      '$p = Get-Process -Id ' + pid + '; while (!$p.HasExited) {$p.Refresh(); $p.WorkingSet64; Start-Sleep -Milliseconds 500}'],
      {windowsHide:true})
    : spawn('sh', ['-c', 'while ps -o rss= -p "$1"; do sleep 0.5; done', 'rss', String(pid)])
  let last, peak, samples = 0, started
  let trend = []
  const lines = createInterface({input:child.stdout})
  lines.on('line', line => {
    const n = Number(line.trim()) * (windows ? 1 : 1024)
    if (n > 0) {
      last = n
      peak = Math.max(n, peak || 0)
      samples++
      const seconds = Math.floor((performance.now() - started) / 1000)
      if (seconds >= (trend.length + 1) * 30) trend.push({seconds, bytes:n})
    }
  })
  try {
    await Promise.race([
      once(lines, 'line', {signal:AbortSignal.timeout(10000)}),
      once(child, 'exit').then(() => {throw Error('无法读取服务进程 RSS')}),
    ])
    assert.ok(last, 'RSS 不可用')
    return {
      reset() { peak = last; samples = 0; started = performance.now(); trend = []; return last },
      report() { return {peak, end:last, samples, trend} },
      stop() { child.kill() },
    }
  } catch (error) {
    child.kill()
    throw error
  }
}
const round = n => Number(n.toFixed(3))

async function measure(workers, rss, kind, readers, seconds) {
  assert.equal(Atomics.load(counter, 1), 0)
  Atomics.store(counter, 2, 0)
  const begin = rss.reset()
  const start = performance.now() + 100
  const results = await Promise.all(workers.map(async (worker, i) => {
    const n = Math.floor(readers / count) + Number(i < readers % count)
    worker.postMessage({start, readers:n, seconds, offset:i})
    const [result] = await once(worker, 'message')
    return result
  }))
  if (Atomics.load(counter, 0)) throw Error('已中止测试')
  const elapsed = (Math.max(...results.map(r => r.end)) - start) / 1000
  const histogram = createHistogram()
  let bytes = 0
  const errors = {}
  for (const r of results) {
    histogram.add(r.histogram)
    bytes += r.bytes
    for (const [key, n] of Object.entries(r.errors)) errors[key] = (errors[key] || 0) + n
  }
  const failed = Object.values(errors).reduce((a,b) => a + b, 0)
  const ok = histogram.count
  const peak = Atomics.load(counter, 2)
  const rssBytes = {begin, ...rss.report()}
  const pct = p => ok ? histogram.percentile(p) / 1000 : null
  const result = {
    kind, readers, peakConnectedRequests:peak, seconds, elapsedSeconds:round(elapsed),
    ok, failed, errors, failurePct:round(100 * failed / (ok + failed || 1)),
    successRps:round(ok / elapsed), bodyMiBps:round(bytes / elapsed / 1048576),
    latencyMs:{p50:pct(50), p95:pct(95), p99:pct(99), max:pct(100)},
    serverRssBytes:rssBytes,
  }
  console.error(JSON.stringify(result))
  if (failed || !ok || !rssBytes.samples) process.exitCode = 1
  return result
}

await withServers(process.argv[2], null, async app => {
  for (const path of paths) {
    const {text} = await read(app, path, true)
    assert.ok(text.includes(routes[path]), '预热结果缺少样例内容 ' + path)
    if (app.enabled && path !== '/posts') assert.ok(text.includes('data-extension="ext.'))
  }
  const rss = await memory(app.child.pid)
  const workers = []
  try {
    await Promise.all(Array.from({length:count}, async () => {
      const worker = new Worker(new URL('./load-worker.mjs', import.meta.url), {
        workerData:{base:app.base, paths, capacity:Math.ceil(maxReaders / count), encoding, counter},
      })
      workers.push(worker)
      await once(worker, 'message')
    }))
    const results = []
    for (const readers of steps) results.push(await measure(workers, rss, 'step', readers, seconds))
    if (soak) results.push(await measure(workers, rss, 'soak', soakReaders, soak))
    const readyAfter = Boolean(await read(app, '/readyz').catch(() => false))
    if (!readyAfter) process.exitCode = 1
    console.log(JSON.stringify({
      node:process.version, workers:count, processors:availableParallelism(), platform:process.platform,
      encoding, paths, packages:app.enabled, readyAfter, results,
    }, null, 2))
  } finally {
    rss.stop()
    await Promise.all(workers.map(w => w.terminate()))
  }
})

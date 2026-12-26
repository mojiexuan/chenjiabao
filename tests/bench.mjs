// TEST_PG_BIN=/path/to/bin node tests/bench.mjs <baseline> <candidate>
// 匿名访客、HTTP/1.1 持久连接、完整响应时间。仅访问本次创建的本地临时集群。
import assert from 'node:assert/strict'
import { apps, read, api2, packages, both, business, concurrency, interrupted, withServers } from './bench-fixture.mjs'

assert.equal(process.argv.length, 4, '用法：node tests/bench.mjs <基线程序> <待测程序>')
const rounds = packages ? 64 : 16
const cases = [
  { path: '/', warmup: 128, rounds, count: 128, marker: '并发测试文章', plugin:'ext.home' },
  { path: '/posts/bench-1', warmup: 128, rounds, count: 128, marker: '正文段落', plugin:api2 ? 'ext.site-digest' : 'ext.reading-note' },
  // 搜索接口每分钟限 40 次。每个进程预热 8 次，另测 4 轮各 8 次，不调整应用限流。
  { path: '/api/search?q=bench', warmup: 8, rounds: 4, count: 8, marker: 'bench-1' },
]

if (business) {
  for (const [path, marker] of [
    ['/gallery', 'BenchAlbum'], ['/links', 'BenchLink'], ['/about', 'BenchTool'],
    ['/api/gallery', 'BenchPhoto'], ['/api/links', 'BenchLink'], ['/api/toolbox', 'BenchTool'],
    ['/api/posts/bench-1/comments', '这是一条测试评论'],
  ]) cases.push({ path, marker, warmup:128, rounds:16, count:128 })
}

async function batch(app, test, n, samples) {
  if (interrupted) throw Error('已中止测试')
  let next = 0
  await Promise.all(Array.from({ length: Math.min(n, concurrency) }, async () => {
    while (next < n) {
      const verify = next++ === 0 && !samples
      const result = await read(app, test.path, verify)
      if (verify) assert.ok(result.text.includes(test.marker), app.label + ' ' + test.path + ' 缺少样例数据')
      if (verify && packages && test.plugin) {
        assert.equal(result.text.includes('data-extension="' + test.plugin + '"'), app.enabled)
        if (api2 && app.enabled) assert.ok(result.text.includes('data-component="card"'))
      }
      if (samples) samples.push(result)
    }
  }))
}

function stats(samples) {
  const ms = samples.map(v => v.ms).sort((a, b) => a - b)
  const bytes = samples.map(v => v.bytes)
  const quantile = p => Number(ms[Math.ceil(ms.length * p) - 1].toFixed(3))
  return { p50: quantile(0.5), p95: quantile(0.95), p99: quantile(0.99), bytesMin: Math.min(...bytes), bytesMax: Math.max(...bytes) }
}

async function compare(test) {
  const { rounds } = test
  const samples = { baseline: [], candidate: [] }
  for (const app of apps) await batch(app, test, test.warmup)
  for (let i = 0; i < rounds; i++) {
    for (const app of i % 2 ? [...apps].reverse() : apps) {
      await batch(app, test, test.count, samples[app.label])
    }
  }
  const baseline = stats(samples.baseline), candidate = stats(samples.candidate)
  const delta = k => Number((100 * (candidate[k] / baseline[k] - 1)).toFixed(1))
  return { path: test.path, concurrency: Math.min(test.count, concurrency), rounds, n: test.count * rounds,
    baseline, candidate, changePct: { p50: delta('p50'), p95: delta('p95'), p99: delta('p99') } }
}

// Each slug is requested once per server. Alternate order and require the
// component on every response so silently omitting a plugin cannot look fast.
async function firstVisits() {
  const samples = { baseline: [], candidate: [] }
  const plugin = cases[1].plugin
  for (let i = 2; i <= 241; i++) {
    const path = '/posts/bench-' + i
    for (const app of i % 2 ? [...apps].reverse() : apps) {
      const result = await read(app, path, true)
      assert.ok(result.text.includes('data-extension="' + plugin + '"'), app.label + ' ' + path)
      if (api2) assert.ok(result.text.includes('data-component="card"'))
      samples[app.label].push(result)
    }
  }
  return { path:'/posts/bench-2…241', concurrency:1, n:240,
    baseline:stats(samples.baseline), candidate:stats(samples.candidate) }
}

await withServers(process.argv[3], process.argv[2], async () => {
  const results = []
  for (const test of cases) results.push(await compare(test))
  if (both) results.push(await firstVisits())
  console.log(JSON.stringify({ unit: 'ms', encoding: 'identity', results }, null, 2))
})

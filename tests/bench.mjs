// TEST_PG_BIN=/path/to/bin node tests/bench.mjs <baseline> <candidate>
// 匿名访客、HTTP/1.1 持久连接、完整响应时间。仅访问本次创建的本地临时集群。
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { Agent, get } from 'node:http'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { sample, variant } from './plugin-zip.mjs'

assert.equal(process.argv.length, 4, '用法：node tests/bench.mjs <基线程序> <待测程序>')
assert.ok(process.env.TEST_PG_BIN, '请设置 TEST_PG_BIN 指向 PostgreSQL bin 目录')
const { Client } = createRequire(new URL('../ui/package.json', import.meta.url))('pg')
const pgBin = resolve(process.env.TEST_PG_BIN)
const host = '127.0.0.1'
const concurrency = Number(process.env.BENCH_CONCURRENCY || 16)
assert.ok(Number.isInteger(concurrency) && concurrency >= 1 && concurrency <= 64)
const api2 = process.env.BENCH_API2 === '1'
const packages = api2 || process.env.BENCH_PACKAGES === '1'
const both = process.env.BENCH_BOTH === '1'
const business = process.env.BENCH_BUSINESS === '1'
assert.ok(!both || packages, 'BENCH_BOTH 需要同时启用 BENCH_PACKAGES 或 BENCH_API2')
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

const seed = String.raw`
  INSERT INTO categories (name,slug) VALUES ('工程实践','engineering');
  INSERT INTO posts (slug,title,excerpt,content,status,published_at,created_at,updated_at,views,featured,category_id)
  SELECT 'bench-'||n, '并发测试文章 Bench '||n, '本地基准样例 '||n,
      repeat(E'## 章节\n\n正文段落，包含 **重点**、[链接](/posts) 和中英文混排。Rust + PostgreSQL.\n\n', 12),
      'published', '2025-01-01'::timestamptz - n * interval '1 hour',
      '2025-01-01','2025-01-01',1000,n <= 2,(SELECT id FROM categories LIMIT 1)
  FROM generate_series(1,250) n;
  INSERT INTO comments (post_id,author_name,author_email,content,status,created_at)
  SELECT (SELECT id FROM posts WHERE slug='bench-1'),'访客 '||n,'guest@example.invalid',
      '这是一条测试评论 '||n,'approved','2025-01-01' FROM generate_series(1,8) n;
  ANALYZE;
`

async function port() {
  const server = createServer().listen(0, host)
  await once(server, 'listening')
  const value = server.address().port
  await new Promise(done => server.close(done))
  return value
}

const cwd = await mkdtemp(join(tmpdir(), 'mjx-bench-'))
const env = { SystemRoot: process.env.SystemRoot, PATH: process.env.PATH, TZ: 'UTC' }
const opts = { cwd, env, windowsHide: true, timeout: 60000 }
const pg = (tool, ...args) => execFileSync(join(pgBin, tool), args, opts)
// Windows 下守护进程不能继承 Node 等待读取的管道。
const ctl = (...args) => execFileSync(join(pgBin, 'pg_ctl'), ['-D', 'data', '-w', ...args], {
  ...opts, stdio: 'ignore',
})
const password = randomBytes(24).toString('hex')
const secret = randomBytes(32).toString('hex')
const user = 'bench_user'
const apps = []
let dbPort, started = false
let interrupted = false
process.once('SIGINT', () => { interrupted = true })

async function sql(database, query) {
  const client = new Client({ host, port: dbPort, user, password, database, ssl: false })
  await client.connect()
  try { await client.query(query) } finally { await client.end() }
}

// 首页、正文各启用一个示例包。BENCH_BOTH 用于对比两个版本的相同插件负载。
async function seedPackages(database) {
  const source = sample(api2 ? 'site-digest' : 'reading-note-v1')
  const article = api2 ? variant(source, {slot:'article.after-content'}) : source.bytes
  const home = variant(source, {id:'ext.home', slot:'home.after-hero'})
  const bundles = {}
  for (const [id, bytes] of [[source.manifest.id, article], ['ext.home', home]]) {
    bundles[id] = {
      enabled:true, digest:createHash('sha256').update(bytes).digest('hex'), bundle:bytes.toString('base64'),
      ...(api2 ? {epoch:1, grants:source.manifest.permissions} : {}),
    }
  }
  await sql(database, {
    text:"INSERT INTO site_settings(key,value) VALUES ('pluginCenter',$1),('pluginPackages',$2)",
    values:[{revision:1,disabled:[],values:{},history:[]}, bundles],
  })
}

async function start(label, path) {
  const database = 'bench_' + label
  await sql('postgres', 'CREATE DATABASE ' + database)
  const file = join(cwd, label + (process.platform === 'win32' ? '.exe' : ''))
  await copyFile(resolve(path), file)
  const settings = {
    ...env, HOST: host, PORT: String(await port()), NODE_ENV: 'production',
    DB_HOST: host, DB_PORT: String(dbPort), DB_NAME: database, DB_USER: user, DB_PASSWORD: password,
    NUXT_SESSION_PASSWORD: secret, ADMIN_EMAIL: 'admin@example.invalid',
    NUXT_PUBLIC_SITE_URL: 'https://bench.example.invalid',
  }
  execFileSync(file, ['--migrate'], { ...opts, env: settings })
  await sql(database, seed)
  if (business) await sql(database, `
    INSERT INTO albums(id,slug,title) VALUES (1,'bench-album','BenchAlbum');
    INSERT INTO photos(album_id,url,width,height,caption)
      SELECT 1,'https://example.invalid/'||n||'.jpg',100,100,'BenchPhoto '||n FROM generate_series(1,30) n;
    INSERT INTO friend_links(name,url,status)
      SELECT 'BenchLink '||n,'https://example.invalid/'||n,'approved' FROM generate_series(1,30) n;
    INSERT INTO tool_categories(id,name) VALUES (1,'BenchCategory');
    INSERT INTO tools(category_id,name)
      SELECT 1,'BenchTool '||n FROM generate_series(1,30) n;
  `)
  const enabled = packages && (both || label === 'candidate')
  if (enabled) await seedPackages(database)
  const child = spawn(file, [], { cwd, env: settings, windowsHide: true, stdio: ['ignore', 'ignore', 'inherit'] })
  const agent = new Agent({ keepAlive: true, maxSockets: concurrency })
  const base = 'http://' + host + ':' + settings.PORT
  const app = { label, child, agent, base, enabled }
  apps.push(app)
  for (let i = 0; i < 100 && !interrupted && child.exitCode == null; i++) {
    if (await read(app, '/readyz').catch(() => null)) return
    await sleep(100)
  }
  throw Error(label + ' 未就绪')
}

// 指定 identity 避免随机 CSRF 令牌和 nonce 引入压缩长度噪声。按下载完成计时，不含浏览器渲染。
function read(app, path, capture = false) {
  return new Promise((done, fail) => {
    const start = performance.now()
    const req = get(app.base + path, { agent: app.agent, headers: { 'accept-encoding': 'identity' } }, res => {
      let bytes = 0
      const parts = capture ? [] : undefined
      res.on('data', chunk => {
        bytes += chunk.length
        if (capture) parts.push(chunk)
      })
      res.on('error', fail)
      res.on('end', () => {
        if (res.statusCode !== 200) return fail(Error(app.label + ' ' + path + ' HTTP ' + res.statusCode))
        done({ ms: performance.now() - start, bytes, text: capture ? Buffer.concat(parts).toString() : '' })
      })
    })
    req.setTimeout(10000, () => req.destroy(Error('请求超时')))
    req.on('error', fail)
  })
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
  return { p50: quantile(0.5), p95: quantile(0.95), bytesMin: Math.min(...bytes), bytesMax: Math.max(...bytes) }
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
    baseline, candidate, changePct: { p50: delta('p50'), p95: delta('p95') } }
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

try {
  await writeFile(join(cwd, 'password'), password, { mode: 0o600 })
  pg('initdb', '-D', 'data', '--locale=C', '--encoding=UTF8', '--username', user,
    '--auth=scram-sha-256', '--pwfile=password', '--no-sync')
  dbPort = await port()
  ctl('start', '-l', 'postgres.log', '-o', '-h ' + host + ' -p ' + dbPort + ' -c unix_socket_directories=')
  started = true
  await start('baseline', process.argv[2])
  await start('candidate', process.argv[3])
  const results = []
  for (const test of cases) results.push(await compare(test))
  if (both) results.push(await firstVisits())
  console.log(JSON.stringify({ unit: 'ms', encoding: 'identity', results }, null, 2))
} finally {
  for (const { agent, child } of apps) {
    agent.destroy()
    if (child.exitCode == null && child.signalCode == null) {
      const exited = once(child, 'exit')
      child.kill()
      await exited
    }
  }
  if (started) ctl('stop', '-m', 'fast')
  await rm(cwd, { recursive: true, force: true, maxRetries: 5 })
}

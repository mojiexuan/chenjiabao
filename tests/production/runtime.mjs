import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

export const host = '127.0.0.1'

export async function freePort() {
  const probe = createServer().listen(0, host)
  await once(probe, 'listening')
  const { port } = probe.address()
  await new Promise(done => probe.close(done))
  return port
}

export const config = {
  DB_HOST: host,
  DB_NAME: 'postgres',
  DB_USER: 'test_admin',
  ADMIN_EMAIL: 'admin@example.invalid',
  NUXT_PUBLIC_SITE_URL: 'https://blog.example.invalid',
}

/** 复用 start 的 Node 参数，在独立工作目录运行，隔离项目 .env 和宿主机的服务配置。 */
export async function startApp(t, settings, useEnvFile = true) {
  const { scripts } = JSON.parse(await readFile('package.json', 'utf8'))
  const [command, ...args] = scripts.start.split(' ')
  assert.equal(command, 'node')
  args[args.length - 1] = resolve(args.at(-1))

  const cwd = await mkdtemp(join(tmpdir(), 'mjx-app-'))
  const port = await freePort()
  const base = `http://${host}:${port}`
  const env = { NITRO_HOST: host, NITRO_PORT: String(port) }
  if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot
  if (useEnvFile) {
    const lines = Object.entries(settings).map(([k, v]) => `${k}="${v}"`)
    await writeFile(join(cwd, '.env'), lines.join('\n'))
  } else {
    Object.assign(env, settings)
  }

  const child = spawn(process.execPath, args, { cwd, env, windowsHide: true })
  const closed = once(child, 'close')
  t.after(async () => {
    if (child.exitCode === null) child.kill('SIGKILL')
    await closed
    await rm(cwd, { recursive: true, force: true })
  })
  let log = ''
  child.stderr.on('data', chunk => { log = (log + chunk).slice(-3000) })
  const ready = new Promise(resolveReady => {
    child.stdout.on('data', chunk => {
      if (chunk.toString().includes('Listening on ')) resolveReady(true)
    })
  })
  const timeout = AbortSignal.timeout(30_000)
  const started = await Promise.race([
    ready,
    closed.then(() => false),
    once(timeout, 'abort').then(() => false),
  ])
  assert.ok(started, `生产服务未正常启动，请先执行 pnpm build。\n${log}`)

  return async (path, expected = 200, options = {}) => {
    const isApi = path.startsWith('/api/')
    const res = await fetch(base + path, {
      redirect: 'manual',
      signal: AbortSignal.timeout(15_000),
      ...options,
      headers: { accept: isApi ? 'application/json' : 'text/html', ...options.headers },
    })
    const body = await res.text()
    assert.equal(res.status, expected, `${path} 返回 ${res.status}，预期 ${expected}\n${log}`)
    return isApi ? JSON.parse(body) : body
  }
}

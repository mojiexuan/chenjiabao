// Real OS processes belonging exclusively to run.mjs's temporary copy of the server.
import assert from 'node:assert/strict'
import { ChildProcess, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { sample, variant } from './plugin-zip.mjs'

const windows = process.platform === 'win32'
const flag = '--plugin-worker'
const source = sample('reading-note-v1')
const guest = source.manifest.id
const dependent = 'ext.worker-child'
const sibling = 'ext.worker-sibling'
const adminPath = '/admin/plugins/packages'
const article = '/posts/center-a'
const visible = (html, id) => html.includes('data-extension="' + id + '"')

function checkHost(server) {
  assert.ok(server instanceof ChildProcess && server.pid > 1)
  assert.ok(server.exitCode == null && server.signalCode == null)
  const folder = dirname(server.spawnfile)
  assert.equal(realpathSync(dirname(folder)), realpathSync(tmpdir()))
  assert.match(basename(folder), /^mjx-integration-[a-zA-Z0-9]+$/)
  assert.equal(basename(server.spawnfile), windows ? 'blog.exe' : 'blog')
}

// Recheck the executable, command and exact parent after holding a handle.
// Never use a name-based process kill, even if only one test is running.
function windowsChildren(server, target) {
  const script = [
    '$ErrorActionPreference = "Stop"',
    'if ($env:EXPECTED_WORKER) {',
    '  $child = [Diagnostics.Process]::GetProcessById([int]$env:EXPECTED_WORKER)',
    '  $null = $child.Handle',
    '}',
    '$ids = @(Get-CimInstance Win32_Process -Filter ("ParentProcessId=" + $env:EXPECTED_PARENT) |',
    '  Where-Object { $_.ExecutablePath -eq $env:EXPECTED_BINARY -and $_.CommandLine -match " --plugin-worker$" } |',
    '  Select-Object -ExpandProperty ProcessId)',
    'if ($child) {',
    '  if ($child.HasExited -or $ids -notcontains $child.Id) { throw "Worker changed" }',
    '  $child.Kill()',
    '  if (-not $child.WaitForExit(3000)) { throw "Worker did not stop" }',
    '}',
    '$ids -join " "',
  ].join('\n')
  const shell = join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe')
  const result = execFileSync(shell, ['-NoProfile', '-NonInteractive', '-Command', script], {
    windowsHide:true, encoding:'utf8', timeout:10000,
    env:{...process.env, EXPECTED_PARENT:String(server.pid), EXPECTED_BINARY:realpathSync(server.spawnfile),
      EXPECTED_WORKER:target ? String(target) : ''},
  }).trim()
  return result ? result.split(/\s+/).map(Number) : []
}

function children(server) {
  checkHost(server)
  if (windows) return windowsChildren(server)
  const binary = realpathSync(server.spawnfile)
  // Linux spawns via the host's own executable descriptor. Workers do not
  // permit reading /proc/<worker>/exe, so verify the live host instead.
  const programs = [binary]
  if (process.platform === 'linux') {
    assert.equal(realpathSync('/proc/' + server.pid + '/exe'), binary)
    programs.push('/proc/self/exe')
  }
  const task = '/proc/' + server.pid + '/task'
  if (process.platform === 'linux' && existsSync(join(task, String(server.pid), 'children'))) {
    // A worker can be created by any runtime thread.
    const ids = new Set()
    for (const tid of readdirSync(task)) {
      try {
        const text = readFileSync(join(task, tid, 'children'), 'ascii').trim()
        if (!text) continue
        for (const pid of text.split(/\s+/)) {
          const args = readFileSync('/proc/' + pid + '/cmdline', 'utf8')
          if (programs.some(file => args === file + '\0' + flag + '\0')) ids.add(Number(pid))
        }
      } catch (e) {
        if (!['ENOENT','ESRCH'].includes(e.code)) throw e
      }
    }
    return [...ids]
  }
  // macOS and kernels without /proc/.../children. Only read command lines for
  // direct children of this one server.
  const ps = args => execFileSync('ps', args, {stdio:'pipe', encoding:'utf8', timeout:3000})
  const lines = ps(['-ax','-o','pid=,ppid=']).split('\n')
  return lines.flatMap(line => {
    const [pid, parent] = line.trim().split(/\s+/)
    if (Number(parent) !== server.pid) return []
    try {
      const command = ps(['-ww','-p',pid,'-o','command=']).trim()
      return programs.some(file => command === file + ' ' + flag) ? [Number(pid)] : []
    } catch (e) {
      if (e.status === 1 && !running(Number(pid))) return []
      throw e
    }
  })
}

function signalWorker(server, pid, signal) {
  checkHost(server)
  assert.ok(Number.isSafeInteger(pid) && pid > 1 && pid !== server.pid)
  if (windows) {
    assert.equal(signal, 'SIGKILL')
    windowsChildren(server, pid)
  } else {
    assert.ok(children(server).includes(pid), 'Worker changed')
    process.kill(pid, signal)
  }
}

async function until(check, message, timeout = 5000) {
  const deadline = Date.now() + timeout
  do {
    if (await check()) return
    await sleep(50)
  } while (Date.now() < deadline)
  assert.fail(message)
}

async function count(server, expected) {
  let ids
  await until(() => (ids = children(server)).length === expected, '预期插件进程数 ' + expected)
  return ids
}

function running(pid) {
  try {
    process.kill(pid, 0)
    // A container's PID 1 may not yet have collected an orphan that exited.
    return process.platform !== 'linux' || !/^State:\s+Z/m.test(readFileSync('/proc/' + pid + '/status', 'utf8'))
  } catch (e) {
    if (['ESRCH','ENOENT'].includes(e.code)) return false
    throw e
  }
}

export async function testWorkers({getHost, request, admin, inspect, submit, restart}) {
  const server = getHost()
  const install = async data => submit(await inspect(data, 'install'))
  const change = (id, action) => submit({id, action, ...(action === 'uninstall' ? {confirm:'1'} : {})})
  const check = async active => {
    const home = await request('/')
    const html = await request(article)
    assert.equal(visible(home, dependent), active)
    assert.equal(visible(html, guest), active)
    assert.ok(visible(html, sibling))
    await request('/readyz')
  }
  const quarantined = async () => {
    await until(async () => {
      const html = await request(adminPath, 200, {headers:admin.headers})
      const state = id => html.split('data-package-id="' + id + '"')[1]?.match(/data-state="([^"]+)"/)?.[1]
      assert.equal(state(sibling), 'enabled')
      return state(guest) === 'quarantined' && state(dependent) === 'quarantined'
    }, '进程异常退出后应自动隔离插件及其依赖方')
    assert.equal(getHost(), server)
    await check(false)
  }

  await count(server, 0)
  const preview = await inspect(source.bytes, 'install')
  await count(server, 0)
  await submit(preview)
  const [victim] = await count(server, 1)
  await install(variant(source, {id:dependent, requires:[guest], slot:'home.after-hero'}))
  const pair = await count(server, 2)
  assert.ok(pair.includes(victim))
  await install(variant(source, {id:sibling}))
  const all = await count(server, 3)
  assert.ok(pair.every(pid => all.includes(pid)))
  const healthy = all.find(pid => !pair.includes(pid))

  // Concurrent cold and hot reads share the same workers and keep the host responsive.
  const pages = [article, '/posts/center-b', '/posts/center-post', '/posts/suite-post']
  await Promise.all(Array.from({length:24}, async (_, i) => {
    const page = await request(pages[i % pages.length])
    assert.ok(visible(page, guest) && visible(page, sibling))
  }))
  await check(true)
  assert.deepEqual(new Set(children(server)), new Set(all))

  // No further render is needed to detect an idle process death.
  signalWorker(server, victim, 'SIGKILL')
  await quarantined()
  await change(guest, 'restart')
  const resumed = await count(server, 3)
  assert.ok(!resumed.includes(victim) && resumed.includes(healthy))
  await check(true)

  // Terminate only the disposable host. All of its workers must exit too.
  checkHost(server)
  const exited = once(server, 'exit')
  assert.ok(server.kill('SIGKILL'))
  await exited
  await until(() => !resumed.some(running), '临时服务退出后仍有插件进程运行')
  await restart({})
  const second = getHost()
  assert.notEqual(second, server)
  const restored = await count(second, 3)
  await check(true)
  await change(dependent, 'disable')
  await count(second, 2)
  await change(guest, 'disable')
  const [remaining] = await count(second, 1)
  assert.ok(restored.includes(remaining))
  await until(() => restored.every(pid => pid === remaining || !running(pid)), '停用后仍有插件进程运行')
  await check(false)
  await change(sibling, 'uninstall')
  await count(second, 0)
  await until(() => !running(remaining), '卸载后仍有插件进程运行')
  await change(dependent, 'uninstall')
  await change(guest, 'uninstall')

  // A stopped worker cannot answer IPC or exit normally. The deadline must
  // interrupt a cold render and let the host keep serving other requests.
  if (!windows) {
    await install(source.bytes)
    const [blocked] = await count(second, 1)
    signalWorker(second, blocked, 'SIGSTOP')
    try {
      const start = performance.now()
      const page = await request(article, 200, {signal:AbortSignal.timeout(5000)})
      assert.ok(!visible(page, guest))
      assert.ok(performance.now() - start < 5000)
      assert.match(await request(adminPath, 200, {headers:admin.headers}), /data-package-id="ext\.reading-note"[^>]*data-state="quarantined"/)
      await request('/readyz')
      await count(second, 0)
      await until(() => !running(blocked), '超时的插件进程未退出')
    } finally {
      if (children(second).includes(blocked)) signalWorker(second, blocked, 'SIGCONT')
    }
    await change(guest, 'uninstall')
  }
}

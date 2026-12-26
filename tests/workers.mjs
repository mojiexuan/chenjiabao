// Real OS processes belonging exclusively to run.mjs's temporary copy of the server.
import assert from 'node:assert/strict'
import { ChildProcess, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { sample, variant } from './plugin-zip.mjs'
import { modules, checkModules } from './plugins.mjs'

const windows = process.platform === 'win32'
const flag = '--plugin-worker'
const businessFlag = '--business-worker '
const commands = new Set([flag, ...modules.map(id => businessFlag + id)])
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
function windowsChildren(server, target, command) {
  const script = [
    '$ErrorActionPreference = "Stop"',
    'if ($env:EXPECTED_WORKER) {',
    '  $child = [Diagnostics.Process]::GetProcessById([int]$env:EXPECTED_WORKER)',
    '  $null = $child.Handle',
    '}',
    '$workers = @(Get-CimInstance Win32_Process -Filter ("ParentProcessId=" + $env:EXPECTED_PARENT) |',
    '  ForEach-Object {',
    '    if ($_.ExecutablePath -eq $env:EXPECTED_BINARY -and $_.CommandLine -cmatch " (--plugin-worker|--business-worker (?:comments|gallery|links|toolbox))$") {',
    '      [PSCustomObject]@{ id=[int]$_.ProcessId; command=$Matches[1] }',
    '    }',
    '  })',
    'if ($child) {',
    '  $known = @($workers | Where-Object { $_.id -eq $child.Id -and $_.command -ceq $env:EXPECTED_COMMAND })',
    '  if ($child.HasExited -or $known.Count -ne 1) { throw "Worker changed" }',
    '  $child.Kill()',
    '  if (-not $child.WaitForExit(3000)) { throw "Worker did not stop" }',
    '}',
    'ConvertTo-Json -InputObject $workers -Compress',
  ].join('\n')
  const shell = join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe')
  const result = execFileSync(shell, ['-NoProfile', '-NonInteractive', '-Command', script], {
    windowsHide:true, encoding:'utf8', timeout:10000,
    env:{...process.env, EXPECTED_PARENT:String(server.pid), EXPECTED_BINARY:realpathSync(server.spawnfile),
      EXPECTED_WORKER:target ? String(target) : '', EXPECTED_COMMAND:command || ''},
  }).trim()
  return JSON.parse(result)
}

function inspectWorkers(server) {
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
    const workers = new Map()
    for (const tid of readdirSync(task)) {
      try {
        const text = readFileSync(join(task, tid, 'children'), 'ascii').trim()
        if (!text) continue
        for (const pid of text.split(/\s+/)) {
          const [file, ...args] = readFileSync('/proc/' + pid + '/cmdline', 'utf8').split('\0')
          if (!programs.includes(file) || args.pop() !== '') continue
          const command = args.join(' ')
          if (commands.has(command) && args.length === command.split(' ').length) {
            workers.set(pid, {id:Number(pid), command})
          }
        }
      } catch (e) {
        if (!['ENOENT','ESRCH'].includes(e.code)) throw e
      }
    }
    return [...workers.values()]
  }
  // macOS and kernels without /proc/.../children. Only read command lines for
  // direct children of this one server.
  const ps = args => execFileSync('ps', args, {stdio:'pipe', encoding:'utf8', timeout:3000})
  const lines = ps(['-ax','-o','pid=,ppid=']).split('\n')
  return lines.flatMap(line => {
    const [pid, parent] = line.trim().split(/\s+/)
    if (Number(parent) !== server.pid) return []
    try {
      const line = ps(['-ww','-p',pid,'-o','command=']).trim()
      const command = [...commands].find(args => programs.some(file => line === file + ' ' + args))
      return command ? [{id:Number(pid), command}] : []
    } catch (e) {
      if (e.status === 1 && !running(Number(pid))) return []
      throw e
    }
  })
}

function children(server, command = flag) {
  return inspectWorkers(server).filter(w => w.command === command).map(w => w.id)
}

function signalWorker(server, pid, signal, command = flag) {
  checkHost(server)
  assert.ok(commands.has(command))
  assert.ok(Number.isSafeInteger(pid) && pid > 1 && pid !== server.pid)
  if (windows) {
    assert.equal(signal, 'SIGKILL')
    windowsChildren(server, pid, command)
  } else {
    assert.ok(children(server, command).includes(pid), 'Worker changed')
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

async function businessWorkers(server, expected = modules) {
  let active
  await until(() => {
    const workers = inspectWorkers(server).filter(w => w.command.startsWith(businessFlag))
    active = Object.fromEntries(workers.map(w => [w.command.slice(businessFlag.length), w.id]))
    return workers.length === expected.length && expected.every(id => active[id] > 1)
  }, '业务进程列表错误，期望 ' + expected.join(', '))
  assert.equal(new Set(Object.values(active)).size, expected.length)
  return active
}

// Stop a real write after it reaches PostgreSQL but before an ACK can reach
// the host. Sequences survive a transaction rollback, so a second attempt
// is visible regardless of the original statement's final commit status.
async function interruptedWrite(server, pid, pool, request, admin, change) {
  assert.equal((await pool.query('SELECT current_database() AS name')).rows[0].name, 'plugin_suite')
  await pool.query(`
    CREATE SEQUENCE worker_write_count;
    CREATE FUNCTION await_worker_stop() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      PERFORM nextval('worker_write_count');
      PERFORM pg_advisory_xact_lock(6123801, 701);
      RETURN NEW;
    END; $$;
    CREATE TRIGGER worker_write BEFORE UPDATE OF status ON comments
      FOR EACH ROW WHEN (NEW.id = 701) EXECUTE FUNCTION await_worker_stop();
  `)
  const lock = await pool.connect()
  try {
    await lock.query('BEGIN')
    await lock.query('SELECT pg_advisory_xact_lock(6123801, 701)')
    const result = admin('/api/admin/comments/701', 503, 'PATCH', {status:'approved'})
      .then(() => null, error => error)
    await until(async () => (await lock.query('SELECT is_called FROM worker_write_count')).rows[0].is_called,
      '评论写入未抵达数据库')
    signalWorker(server, pid, 'SIGKILL', businessFlag + 'comments')
    assert.ifError(await result)
    await request('/readyz')
  } finally {
    await lock.query('ROLLBACK')
    lock.release()
  }
  await change('comments', 'restart')
  await admin('/api/admin/comments')
  await pool.query('DROP TRIGGER worker_write ON comments; DROP FUNCTION await_worker_stop()')
  assert.equal((await pool.query('SELECT last_value::int FROM worker_write_count')).rows[0].last_value, 1)
  await pool.query('DROP SEQUENCE worker_write_count')
}

// Only run at the end of this isolated host; testPackages starts a new one.
// Redis is absent, so the parent must retain the local submission windows.
async function submissionLimits(pool, admin, change) {
  await admin('/api/comments', 400, 'POST', {})
  await admin('/api/links', 400, 'POST', {})
  // Well-formed requests for a missing article consume quota without mutating rows.
  const comment = {postId:2147483647, content:'提交限额'}
  for (let i = 0; i < 3; i++) await admin('/api/comments', 404, 'POST', comment)
  const link = {name:'Quota check', description:'提交限额', contactEmail:'worker-limit@example.invalid'}
  const apply = (i, status) => admin('/api/links', status, 'POST', {...link, url:'https://quota-' + i + '.example.invalid'})
  await apply(1, 200)
  await apply(2, 200)
  await change('comments', 'restart')
  await change('links', 'restart')
  await admin('/api/comments', 429, 'POST', comment)
  await apply(3, 429)
  const removed = await pool.query('DELETE FROM friend_links WHERE contact_email=$1', [link.contactEmail])
  assert.equal(removed.rowCount, 2)
}

export async function testBusinessWorkers({base, getHost, pool, request, admin, change}) {
  const server = getHost()
  const check = failed => checkModules(request, admin, Object.fromEntries(modules.map(id => [id, id !== failed])))
  const panel = async () => {
    const page = await admin('/admin/plugins')
    return [...page.matchAll(/<article\b[^>]*data-plugin-id="([^"]+)"[^>]*>[\s\S]*?<\/article>/g)]
      .filter(([card]) => card.includes('data-worker="quarantined"'))
  }
  let current = await businessWorkers(server)
  await check()
  // Cached public fragments must not reuse another visitor's CSRF or nonce.
  for (const [path, id] of [['/posts/suite-post','comment-form'], ['/links','apply-link']]) {
    const tokens = await Promise.all(Array.from({length:4}, async () => {
      const res = await fetch(base + path, {signal:AbortSignal.timeout(5000)})
      const page = await res.text()
      const form = page.split('id="' + id + '"')[1]?.split('</form>')[0]
      const token = form?.match(/name="_csrf" value="([^"]+)"/)?.[1]
      assert.ok(token && token === res.headers.get('x-csrf-token'))
      const nonce = page.match(/nonce="([^"]+)"/)?.[1]
      assert.ok(nonce && res.headers.get('content-security-policy')?.includes("'nonce-" + nonce + "'"))
      return {token, nonce}
    }))
    assert.equal(new Set(tokens.map(t => t.token)).size, tokens.length)
    assert.equal(new Set(tokens.map(t => t.nonce)).size, tokens.length)
  }
  // Public and authenticated calls share a pipe. Vary page and identity to
  // catch any request/reply mix-up, even if the calls finish out of order.
  await Promise.all(Array.from({length:24}, async (_, i) => {
    if (i % 4 === 0) {
      const mine = await admin('/api/me/comments')
      assert.equal(mine.total, 12)
      assert.ok(mine.items.some(item => item.content === 'SuitePendingComment'))
    } else {
      const page = i % 11 + 1
      const response = await request('/api/posts/suite-post/comments?limit=1&page=' + page)
      assert.equal(response.page, page)
      assert.deepEqual(response.items.map(item => item.id), [700 + page])
    }
  }))
  for (const id of modules) {
    // Prime both embedded and dedicated content before killing an idle worker.
    await Promise.all(['/','/posts/suite-post','/api/posts/suite-post','/about','/links','/gallery'].map(path => request(path)))
    signalWorker(server, current[id], 'SIGKILL', businessFlag + id)
    await until(async () => {
      const faults = await panel()
      if (!faults.length) return false
      assert.deepEqual(faults.map(([, name]) => name), [id])
      assert.match(faults[0][0], /data-action="restart"/)
      return true
    }, id + ' 异常退出后未自动隔离')
    await request('/readyz')
    // This also checks menus, cached aggregates, personal pages, dashboard,
    // encoded resource aliases, authenticated writes and healthy siblings.
    await check(id)
    const peers = modules.filter(name => name !== id)
    const survivors = await businessWorkers(server, peers)
    for (const peer of peers) assert.equal(survivors[peer], current[peer], peer)
    assert.equal(getHost(), server)
    await change(id, 'restart')
    const restored = await businessWorkers(server)
    assert.notEqual(restored[id], current[id], id)
    for (const peer of peers) assert.equal(restored[peer], current[peer], peer)
    assert.deepEqual(await panel(), [])
    await check()
    current = restored
  }
  await interruptedWrite(server, current.comments, pool, request, admin, change)
  current = await businessWorkers(server)
  for (const id of modules) await change(id, 'disable')
  await businessWorkers(server, [])
  await until(() => !Object.values(current).some(running), '停用后仍有业务插件进程运行')
  for (const id of modules) await change(id, 'enable')
  await businessWorkers(server)
  await check()
  await submissionLimits(pool, admin, change)
  assert.equal(getHost(), server)
}

const packageState = (html, id) => html.split('data-package-id="' + id + '"')[1]?.match(/data-state="([^"]+)"/)?.[1]

export async function testNativeDependency({getHost, request, admin, submit, child}) {
  const server = getHost()
  const active = await businessWorkers(server)
  const panel = () => request(adminPath, 200, {headers:admin.headers})
  assert.ok(visible(await request('/'), child))
  assert.ok(visible(await request(article), guest))
  signalWorker(server, active.comments, 'SIGKILL', businessFlag + 'comments')
  await until(async () => packageState(await panel(), child) === 'quarantined', '原生依赖退出后 ZIP 插件未隔离')
  assert.ok(!visible(await request('/'), child))
  assert.ok(visible(await request(article), guest))
  await submit({action:'restart', id:'comments'}, 303, admin, '/admin/plugins')
  assert.equal(packageState(await panel(), child), 'enabled')
  assert.ok(visible(await request('/'), child))
  assert.equal(getHost(), server)
}

export async function testWorkers({pool, getHost, request, admin, inspect, submit, restart, recovered}) {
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
      assert.equal(packageState(html, sibling), 'enabled')
      return packageState(html, guest) === 'quarantined' && packageState(html, dependent) === 'quarantined'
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
  const business = await businessWorkers(server)
  checkHost(server)
  const exited = once(server, 'exit')
  assert.ok(server.kill('SIGKILL'))
  await exited
  await until(() => ![...resumed, ...Object.values(business)].some(running), '临时服务退出后仍有插件进程运行')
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

  await restart({CMS_RECOVERY_BASE_MS:'400',CMS_RECOVERY_COOLDOWN_MS:'2500',CMS_RECOVERY_STABLE_MS:'60000'})
  const monitored = getHost()
  const metrics = async id => (await request('/api/admin/plugins/monitor', 200, {headers:admin.headers})).find(s=>s.id===id)
  assert.match(await request('/admin/plugins/monitor', 200, {headers:admin.headers}), /运行监控/)
  await install(source.bytes)
  assert.ok(visible(await request(article), guest))
  const wasm = await metrics(guest)
  assert.ok(wasm.calls > 0 && wasm.peak_us > 0)
  if (windows || process.platform === 'linux') assert.ok(wasm.rss_bytes > 0 && Number.isFinite(wasm.cpu_pct))
  signalWorker(monitored, wasm.pid, 'SIGKILL')
  await until(async () => (await metrics(guest)).restarts === 1, '第三方插件未自动恢复', 10000)
  await recovered()
  assert.ok(visible(await request(article), guest))
  await change(guest, 'uninstall')
  const subscription = sample('site-digest')
  const subscriber = subscription.manifest.id
  await submit({...await inspect(subscription.bytes, 'install'), grant_event_posts:'1'})
  const job = await pool.query(`INSERT INTO plugin_event_outbox(plugin_id,epoch,payload,available_at)
    SELECT plugin_id,epoch,'{"topic":"posts.changed"}',now()+interval '1 hour'
    FROM plugin_event_subscriptions WHERE plugin_id=$1 RETURNING id,epoch`,[subscriber])
  signalWorker(monitored,(await metrics(subscriber)).pid,'SIGKILL')
  await until(async () => (await metrics(subscriber)).restarts === 1,'订阅者未恢复',10000)
  await recovered()
  const moved = await pool.query('SELECT id,epoch FROM plugin_event_outbox WHERE plugin_id=$1',[subscriber])
  assert.equal(moved.rows[0].id,job.rows[0].id)
  assert.notEqual(moved.rows[0].epoch,job.rows[0].epoch)
  await change(subscriber,'uninstall')
  const unaffected = (await metrics('links')).pid
  for (let i=1;i<=4;i++){
    const victim = (await metrics('gallery')).pid
    signalWorker(monitored, victim, 'SIGKILL', businessFlag + 'gallery')
    if(i===4) await until(async () => (await metrics('gallery')).state === 'open','连续崩溃后应熔断')
    await request('/readyz')
    await until(async () => {
      const fresh = await metrics('gallery')
      return fresh.restarts === i && fresh.pid && fresh.pid !== victim && fresh.last_fault && fresh.attempts === i
    }, '相册未按退避策略恢复',10000)
  }
  assert.equal((await metrics('links')).pid,unaffected)
  assert.equal(getHost(),monitored)
}

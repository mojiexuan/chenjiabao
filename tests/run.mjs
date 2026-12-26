// Only the freshly initialized PostgreSQL cluster below is used, never the project's .env.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { mkdtemp, copyFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { testAccount } from './rust-account.mjs'
import { testContent } from './content.mjs'
import { modules, testPlugins, testDisabledBrowser } from './plugins.mjs'
import { testThemes, testThemeBrowser } from './themes.mjs'
import { testThemePacks, testThemePackBrowser } from './theme-packs.mjs'
import { testPluginCenter, testPluginCenterBrowser } from './plugin-center.mjs'
import { testPackages, testPackagesBrowser } from './packages.mjs'

const ui = createRequire(new URL('../ui/package.json', import.meta.url))
const { Pool } = ui('pg')
const channel = process.env.TEST_BROWSER
const host = '127.0.0.1'
const bin = process.env.TEST_PG_BIN
assert.ok(bin, '请设置 TEST_PG_BIN 指向 PostgreSQL bin 目录')
const suffix = process.platform === 'win32' ? '.exe' : ''
const file = resolve(process.argv[2] || 'target/debug/chenjiabao' + suffix)
async function freePort() {
  const server = createServer().listen(0, host)
  await once(server, 'listening')
  const port = server.address().port
  await new Promise(resolve => server.close(resolve))
  return port
}

const cwd = await mkdtemp(join(tmpdir(), 'mjx-integration-'))
const exe = join(cwd, 'blog' + suffix)
const args = { cwd, windowsHide: true, timeout: 60000 }
const disabled = 'article.copy-code,article.related'
function checkRegistry() {
  const list = env => execFileSync(exe, ['--list-plugins'], {
    ...args, encoding:'utf8', stdio:['ignore','pipe','pipe'],
    env:{ SystemRoot:process.env.SystemRoot, PATH:process.env.PATH,...env },
  })
  const defaults = list({})
  const builtins = ['cache','search.postgres','content','site','account','admin','syndication','article.copy-code','article.related',...modules]
  assert.equal(defaults.split(/\r?\n/).filter(line=>line.startsWith('enabled\t')).length,builtins.length)
  for (const name of builtins) {
    assert.ok(defaults.includes('enabled\t'+name+'\t'),name)
  }
  assert.match(defaults,/search=search\.postgres/)
  const limited = list({CMS_DISABLED_PLUGINS:[disabled,...modules].join(',')})
  for (const name of [...disabled.split(','),...modules]) assert.ok(limited.includes('disabled\t'+name+'\t'))
  for (const invalid of [{CMS_DISABLED_PLUGINS:'account'},{CMS_DISABLED_PLUGINS:'typo'},{CMS_SEARCH_PROVIDER:'missing'}]) {
    assert.throws(()=>list(invalid), e=>e.status===1)
  }
  const themes = execFileSync(exe, ['--list-themes'], {
    ...args, encoding:'utf8', env:{ SystemRoot:process.env.SystemRoot, PATH:process.env.PATH },
  })
  assert.match(themes,/^paper\t[^\t\r\n]+\t/m)
  assert.match(themes,/^jade\t青瓷\t/m)
}
async function startServer(settings) {
  const server = spawn(exe,[],{cwd,env:settings,windowsHide:true,stdio:'inherit'})
  try {
    for(let i=0;i<100;i++){
      if(server.exitCode!=null) throw Error('程序未能启动')
      if(await fetch('http://'+host+':'+settings.PORT+'/healthz').then(r=>r.ok).catch(()=>false))return server
      await sleep(100)
    }
    throw Error('程序启动超时')
  } catch (error) {
    await stop(server)
    throw error
  }
}
async function launch(settings) {
  child = await startServer(settings)
}
async function stop(server = child) {
  if(server && server.exitCode==null && server.signalCode==null){
    const done=once(server,'exit')
    server.kill()
    await done
  }
}
const ctl = (...flags) => execFileSync(join(bin, 'pg_ctl'), ['-D', 'data', '-w', ...flags], {
  ...args, stdio: 'ignore',
})
let started = false
let child, pool
try {
  await copyFile(file,exe)
  checkRegistry()
  const password = randomBytes(24).toString('hex')
  await writeFile(join(cwd,'password'),password,{mode:0o600})
  execFileSync(join(bin, 'initdb'), [
    '-D','data','--locale=C','--encoding=UTF8','--username','test_user',
    '--auth=scram-sha-256','--pwfile=password','--no-sync',
  ], args)
  const port = await freePort()
  ctl('start','-l','postgres.log','-o','-h '+host+' -p '+port+' -c unix_socket_directories=')
  started = true
  pool = new Pool({host,port,password,user:'test_user',database:'postgres'})
  const settings = {
    SystemRoot:process.env.SystemRoot, PATH:process.env.PATH,
    HOST:host,PORT:String(await freePort()),NODE_ENV:channel?'development':'production',
    DB_HOST:host,DB_PORT:String(port),DB_USER:'test_user',DB_NAME:'postgres',DB_PASSWORD:password,
    NUXT_SESSION_PASSWORD:randomBytes(32).toString('hex'),
    NUXT_PUBLIC_SITE_URL:'https://blog.example.invalid',ADMIN_EMAIL:'admin@example.invalid',
  }
  const base = 'http://'+host+':'+settings.PORT
  for (let i=0;i<2;i++) execFileSync(exe,['--migrate'],{...args,env:settings})
  const migrations = await pool.query('SELECT hash FROM drizzle.__drizzle_migrations')
  assert.ok(migrations.rowCount>=9)
  assert.equal(new Set(migrations.rows.map(r=>r.hash)).size,migrations.rowCount)
  assert.throws(()=>execFileSync(exe,[],{...args,env:{...settings,NUXT_SESSION_PASSWORD:''},stdio:'ignore'}), e=>e.status===1)
  assert.throws(()=>execFileSync(exe,[],{
    ...args,env:{...settings,CMS_THEME:'unknown-theme'},stdio:'ignore',timeout:5000,
  }), e=>e.status===1)
  await launch(settings)
  const request = async (path, status=200, options={}) => {
    const res = await fetch(base+path,{redirect:'manual',signal:AbortSignal.timeout(15000),...options})
    const type = res.headers.get('content-type')||''
    const text = await res.text()
    assert.equal(res.status,status,[options.method||'GET',path,res.status,text.slice(0,150)].join(' '))
    if(type.startsWith('text/html')){
      if (path.startsWith('/fragments/')) {
        if (res.ok) assert.doesNotMatch(text,/<!doctype html>/i)
      }
      else assert.match(text,/<!doctype html>/i)
      assert.doesNotMatch(text,/__NUXT|\/_nuxt\//)
      assert.ok(res.headers.get('cache-control')?.includes('no-store'))
    }
    return type.startsWith('application/json') && path!='/feed.json'?JSON.parse(text):text
  }
  await request('/readyz')
  const css = await fetch(base+'/assets/main.css',{headers:{'accept-encoding':'br'}})
  assert.equal(css.headers.get('content-encoding'),'br')
  assert.ok((await css.text()).includes('--bg'))
  await request('/assets/main.css',304,{headers:{'if-none-match':css.headers.get('etag')}})
  await request('/admin',303)
  await request('/api/admin/users',401)
  await request('/no-such-page',404)
  await request('/assets/absent.js',404)
  console.log('通过独立启动、重复迁移、资源压缩和访问限制测试')
  if (channel) {
    const { testAdminBrowser } = await import('./browser-admin.mjs')
    const { testSite } = await import('./browser-site.mjs')
    const browser = await ui('playwright-core').chromium.launch({channel})
    try {
      await pool.query("INSERT INTO users(email,role,name) VALUES ($1,'super_admin','测试管理员')",[settings.ADMIN_EMAIL])
      await testAdminBrowser(browser,base,pool)
      console.log('通过后台浏览器测试')
      await sleep(5100)
      await testSite(browser,base,pool)
      console.log('通过前台浏览器测试')
      await testThemeBrowser(browser,base,pool)
      await testThemePackBrowser(browser,base,pool)
      console.log('通过原生表单切换主题、移动端与深浅色浏览器测试')
      await testPluginCenterBrowser(browser,base,pool)
      console.log('通过插件中心无脚本表单、操作日志、移动端与深浅色浏览器测试')
      await testPackagesBrowser(browser,base,pool)
      console.log('通过第三方插件 ZIP 无脚本上传、升级、授权、组件、后台页面与卸载浏览器测试')
      await stop()
      await launch({...settings,CMS_DISABLED_PLUGINS:modules.join(',')})
      await testDisabledBrowser(browser,base,pool)
      console.log('通过四项业务插件停用后的浏览器测试')
    } finally {
      await browser.close()
    }
  } else {
    const token=await testAccount(base,settings,pool)
    console.log('通过验证码、Cookie、CSRF、设备管理、评论和友链测试')
    const admin=(path,method='GET',body,status=200)=>request(path,status,{
      method,headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body),
    })
    await testContent(request,admin,settings)
    await pool.query("INSERT INTO media(url,key,filename,mime_type,size) VALUES('https://cdn.example.invalid/fixture.png','tests/admin-fixture.png','admin-fixture.png','image/png',12)")
    const { testAdmin } = await import('./admin.mjs')
    await testAdmin(admin,request)
    console.log('通过后台数据管理测试')
    await pool.query(`INSERT INTO posts(slug,title,content,status,published_at) VALUES
      ('test-extensions','扩展测试',E'~~~\nhello\n~~~','published',now()),
      ('test-related','相关文章','内容','published',now())`)
    const html = await request('/posts/test-extensions')
    assert.match(html,/class="code-copy"/)
    assert.match(html,/接着读/)
    const original = await request('/api/posts/test-extensions')
    assert.doesNotMatch(original.html,/code-copy/)
    await stop()
    await launch({...settings,CMS_DISABLED_PLUGINS:disabled})
    const without = await request('/posts/test-extensions')
    assert.doesNotMatch(without,/class="code-copy"|接着读/)
    assert.match(without,/hello/)
    const raw = await request('/api/posts/test-extensions')
    assert.equal(raw.html,original.html)
    assert.deepEqual(raw.related,original.related)
    await request('/api/admin/posts',401)
    await request('/admin',303)
    console.log('通过注册表校验、扩展启停、权限和原始文章隔离测试')

    await testThemes(base,pool,request,async overrides => {
      await stop()
      await launch({...settings,...overrides})
    })
    console.log('通过主题切换、权限、持久化、回退与插件兼容测试')
    const restartThemes = async () => { await stop(); await launch(settings) }
    await restartThemes()
    const mirrorPort = String(await freePort())
    const mirror = await startServer({...settings, PORT:mirrorPort})
    try {
      await testThemePacks(base,pool,request,'http://'+host+':'+mirrorPort,restartThemes)
      console.log('通过 ZIP 主题包安装、跨实例切换、损坏回退和卸载测试')
    } finally {
      await stop(mirror)
    }

    // 用全新的数据库隔离插件夹具。各次重启共用此库，验证停用不会删除或修改内容。
    await stop()
    await pool.query('CREATE DATABASE plugin_suite')
    const pluginSettings = {...settings, DB_NAME:'plugin_suite'}
    execFileSync(exe,['--migrate'],{...args,env:pluginSettings})
    const pluginPool = new Pool({host,port,password,user:'test_user',database:pluginSettings.DB_NAME})
    try {
      const restart = async overrides => {
        await stop()
        await launch({...pluginSettings, ...overrides})
        return () => execFileSync(exe, ['--list-active-plugins'], {
          ...args, encoding:'utf8', stdio:['ignore','pipe','pipe'], env:{...pluginSettings,...overrides},
        })
      }
      await testPlugins(pluginPool,request,ids => restart({CMS_DISABLED_PLUGINS:ids.join(',')}))
      console.log('通过评论、影像、友链和工具箱逐个停用、组合停用与恢复测试')
      const withReplica = async check => {
        const PORT = String(await freePort())
        const replica = await startServer({...pluginSettings,PORT})
        try {
          await check('http://'+host+':'+PORT)
        } finally {
          await stop(replica)
        }
      }
      await testPluginCenter(base,pluginPool,request,restart,withReplica,() => child)
      console.log('通过四个业务进程的故障隔离与在线恢复、插件中心权限、启停、配置、依赖、持久化、并发与多实例同步测试')
      await testPackages(base,pluginPool,request,restart,withReplica,() => child)
      console.log('通过 ZIP 安装与升级回滚、跨进程同步、授权、数据隔离、组件、后台页面、事件订阅、独立进程故障隔离和恢复测试')
    } finally {
      await pluginPool.end()
    }
  }
  await pool.end()
  pool=null
  ctl('stop','-m','fast')
  started=false
  await request('/healthz')
  await request('/readyz',500)
  await sleep(5100)
  const err=await request('/',500)
  assert.ok(!err.includes(password))
  assert.match(err,/页面加载失败/)
  console.log('通过数据库离线时的健康检查和错误页测试')
} finally {
  await stop()
  await pool?.end()
  if(started)ctl('stop','-m','fast')
  await rm(cwd,{recursive:true,force:true,maxRetries:5})
}

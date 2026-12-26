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
const ctl = (...flags) => execFileSync(join(bin, 'pg_ctl'), ['-D', 'data', '-w', ...flags], {
  ...args, stdio: 'ignore',
})
let started = false
let child, pool
try {
  await copyFile(file,exe)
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
  child = spawn(exe,[],{cwd,env:settings,windowsHide:true,stdio:'inherit'})
  for(let i=0;i<100;i++){
    if(child.exitCode!=null) throw Error('程序未能启动')
    if(await fetch(base+'/healthz').then(r=>r.ok).catch(()=>false))break
    await sleep(100)
  }
  const request = async (path, status=200, options={}) => {
    const res = await fetch(base+path,{redirect:'manual',signal:AbortSignal.timeout(15000),...options})
    const type = res.headers.get('content-type')||''
    const text = await res.text()
    assert.equal(res.status,status,[options.method||'GET',path,res.status,text.slice(0,150)].join(' '))
    if(type.startsWith('text/html')){
      assert.match(text,/<!doctype html>/i)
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
  if(child&&child.exitCode==null){
    const done=once(child,'exit')
    child.kill()
    await done
  }
  await pool?.end()
  if(started)ctl('stop','-m','fast')
  await rm(cwd,{recursive:true,force:true,maxRetries:5})
}

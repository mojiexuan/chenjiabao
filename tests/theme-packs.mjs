// Only the disposable cluster and executable from run.mjs are used.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { formSession, session } from './session.mjs'
import { zipFiles } from '../examples/plugins/zip.mjs'

const path = '/admin/themes'
const packages = path + '/packages'
const file = name => readFileSync(new URL('../examples/themes/' + name, import.meta.url))
const input = file('theme.json')
const manifest = JSON.parse(input)
const {id,light,dark} = manifest
const example = file('indigo.zip')
const zip = patch => zipFiles([['theme.json', Buffer.from(JSON.stringify({...manifest, ...patch}))]], true)
const scoped = html => html.match(/<html\b[^>]*>/)[0]
const fingerprint = html => scoped(html).match(/data-theme-fingerprint="([a-f0-9]{64})"/)?.[1]

export async function testThemePacks(base, pool, request, mirror, restart) {
  assert.deepEqual(example, zipFiles([['theme.json', input]]))
  const owner = await session(pool)
  const reader = await session(pool,'user')
  const auth = await formSession(base, owner)
  const visitor = await formSession(base, reader)
  const page = () => request(packages, 200, {headers:auth.headers})
  const digest = async () => (await page()).match(/name="digest" value="([a-f0-9]{64})"/)[1]
  const upload = (bytes, status, user=auth, name='example.zip') => {
    const body = new FormData()
    body.append('_csrf', user.csrf)
    body.append('package', new Blob([bytes]), name)
    return request(packages+'/upload',status,{method:'POST',headers:user.headers,body})
  }
  const change = (url, fields, status=303, user=auth) => request(url,status,{
    method:'POST',headers:user.headers,body:new URLSearchParams({_csrf:user.csrf,...fields}),
  })
  const activate = (theme,digest,status=303) => change(path,{theme,digest},status)
  const remove = (digest,status=303) => change(packages,{id,digest,confirm:'1'},status)
  const remote = async () => (await fetch(mirror+'/')).text()
  const key = 'themePack.'+id
  try {
    await request(packages, 303)
    await request(packages, 403, {headers:visitor.headers})
    await upload(example,403,visitor)
    await upload(example,403,{...auth,csrf:''})
    await upload(example,400,auth,'example.json')
    await upload(input,400)
    await upload(Buffer.alloc(96*1024+1),400)
    await upload(zipFiles([['theme.json',Buffer.alloc(8193)]],true),400)
    await upload(zipFiles([['../theme.json',input]]),400)
    await upload(zipFiles([['theme.json',input],['style.css',Buffer.from('x')]]),400)
    const badCrc = Buffer.from(example)
    badCrc[50] ^= 1
    await upload(badCrc,400)
    for (const patch of [
      {id:'paper'}, {id:'custom.abc/def'}, {version:'old'}, {base:'unknown'},
      {name:'<script>alert(1)</script>'}, {css:'*{display:none}'},
      {light:{...light,accent:'#fff;display:none'}}, {dark:{...dark,background:'#ffffff'}},
      {light:{...light,foreground:light.background}},
    ]) await upload(zip(patch),400)
    assert.doesNotMatch(await page(), /data-installed-theme/)
    await upload(example,303,auth,'INDIGO.ZIP')
    await upload(example,409)
    const old = await digest()
    const initial = await remote()
    assert.equal(fingerprint(initial), undefined)
    assert.equal(fingerprint(await request('/')), undefined)
    await activate(id,'wrong',409)
    await activate(id,old)
    for (const url of ['/','/login','/posts/test-extensions','/gallery','/links']) {
      const html = await request(url)
      assert.equal(fingerprint(html),old)
      assert.ok(html.includes('--accent:'+light.accent) && html.includes('--accent:'+dark.accent))
    }
    assert.equal(fingerprint(await page()),undefined)
    assert.equal(fingerprint(await request('/admin',200,{headers:auth.headers})), undefined)
    assert.ok(!Object.keys(await request('/api/settings')).some(k => k.startsWith('themePack.')))
    await remove(old,409)
    const deadline = Date.now()+10000
    while (Date.now() < deadline && fingerprint(await remote()) !== old) await sleep(200)
    assert.equal(fingerprint(await remote()),old)
    await restart()
    assert.equal(fingerprint(await request('/')),old)
    await activate('paper','')
    await change(packages,{id,digest:old},400)
    await change(packages,{id,digest:old,confirm:'1'},403,visitor)
    await remove(old)
    assert.equal(fingerprint(await request('/')),undefined)
    await upload(zip({base:'jade',light:{...light,accent:'#283884'}}),303)
    const fresh = await digest()
    assert.notEqual(fresh,old)
    await remove(old,409)
    await activate(id,old,409)
    await activate(id,fresh)
    const replaced = await request('/')
    assert.equal(fingerprint(replaced),fresh)
    assert.match(scoped(replaced), /data-site-theme="jade"/)
    assert.match(replaced, /--accent:#283884/)
    // Corrupted storage cannot inject CSS or turn the admin screen into a dead end.
    await pool.query('UPDATE site_settings SET value=$1 WHERE key=$2', ['</style><script>test</script>',key])
    await restart()
    assert.equal(fingerprint(await request('/')),undefined)
    assert.match(await page(),/校验失败/)
    await activate('paper','')
    await remove(await digest())
  } finally {
    await pool.query("DELETE FROM site_settings WHERE key='siteTheme' OR key=$1",[key])
    await owner.remove()
    await reader.remove()
  }
}

export async function testThemePackBrowser(browser, base, pool) {
  const owner = await session(pool)
  const plain = await browser.newContext({baseURL:base,javaScriptEnabled:false})
  const visitor = await browser.newContext({baseURL:base})
  try {
    await plain.addCookies([{name:'mjx_session',value:owner.token,url:base}])
    const admin = await plain.newPage()
    const site = await visitor.newPage()
    admin.setDefaultTimeout(10000)
    await admin.goto(path)
    await admin.locator('a[href="'+packages+'"]').click()
    await admin.locator('input[type="file"]').setInputFiles({name:'indigo.zip',mimeType:'application/zip',buffer:example})
    await admin.getByRole('button',{name:'安装',exact:true}).click()
    const row = admin.locator('[data-installed-theme="'+id+'"]')
    await row.waitFor()
    for (const width of [390,820,1440]) {
      await admin.setViewportSize({width,height:900})
      assert.ok(await admin.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    }
    await row.getByRole('button',{name:'启用'}).click()
    await admin.locator('[data-theme-id="'+id+'"][aria-current=true]').waitFor()
    for (const [scheme,palette] of [['light',light],['dark',dark]]) {
      await site.emulateMedia({colorScheme:scheme})
      await site.goto('/')
      assert.equal(await site.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()),palette.accent)
    }
    await admin.locator('[data-theme-id=paper] button').click()
    await admin.goto(packages)
    await row.locator('[name=confirm]').check()
    await row.getByRole('button',{name:'卸载',exact:true}).click()
    await row.waitFor({state:'detached'})
  } finally {
    await visitor.close()
    await plain.close()
    await owner.remove()
    await pool.query("DELETE FROM site_settings WHERE key='siteTheme' OR key=$1",['themePack.'+id])
  }
}

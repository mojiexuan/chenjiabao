// 只在 tests/run.mjs 初始化的临时集群执行。借用既有文章、相册和账号，不修改正文。
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { modules } from './plugins.mjs'

const path = '/admin/themes'
const article = '/posts/test-extensions'
const extensions = ['article.copy-code', 'article.related']
const stored = async pool => (await pool.query("SELECT value FROM site_settings WHERE key='siteTheme'")).rows[0]?.value
const clear = pool => pool.query("DELETE FROM site_settings WHERE key='siteTheme'")

async function session(pool, role = 'super_admin') {
  const token = randomBytes(32).toString('base64url')
  const hash = createHash('sha256').update(token).digest('hex')
  const result = await pool.query(
    "INSERT INTO sessions(user_id,token_hash,expires_at) SELECT id,$1,now()+interval '10 minutes' FROM users WHERE role=$2 ORDER BY id LIMIT 1",
    [hash, role],
  )
  assert.equal(result.rowCount, 1)
  return { token, remove: () => pool.query('DELETE FROM sessions WHERE token_hash=$1', [hash]) }
}

// 直接检查 HTTP 文档，避免浏览器脚本改变服务端结果。
function theme(html, expected) {
  const root = html.match(/<html\b[^>]*>/i)?.[0]
  assert.ok(root)
  const files = [...html.matchAll(/<link\b[^>]*href="(\/assets\/theme-[^"]+\.css[^"]*)"/g)].map(m => m[1])
  if (expected === 'paper') {
    assert.doesNotMatch(root, /\bdata-site-theme=/)
    assert.deepEqual(files, [])
    assert.ok(!html.includes('class="jade-shell"'))
  } else {
    assert.match(root, /\bdata-site-theme="jade"/)
    assert.equal(files.length, 1)
    assert.match(files[0], /^\/assets\/theme-jade\.css\?v=.+/)
  }
  return files[0]
}

function management(html, current) {
  theme(html, 'paper')
  const selected = [...html.matchAll(/<article\b[^>]*aria-current="true"[^>]*>/g)]
  assert.equal(selected.length, 1)
  assert.ok(selected[0][0].includes('data-theme-id="' + current + '"'))
  assert.ok(html.includes('action="' + path + '"'))
  assert.ok(html.includes('name="theme" value="' + (current === 'jade' ? 'paper' : 'jade') + '"'))
}

async function visitor(base, user) {
  const initial = 'mjx_session=' + user.token
  const response = await fetch(base + '/api/auth/session', { headers: { cookie: initial } })
  assert.equal(response.status, 200)
  await response.text()
  const seed = response.headers.getSetCookie().find(v => v.includes('mjx_csrf='))
  const csrf = response.headers.get('x-csrf-token')
  assert.ok(seed && csrf)
  const headers = { cookie: initial + '; ' + seed.split(';')[0] }
  const submit = async (value, status, token = csrf) => {
    const r = await fetch(base + path, {
      headers, redirect:'manual', method:'POST', body:new URLSearchParams({ _csrf:token,theme:value }),
    })
    assert.equal(r.status, status)
    const location = r.headers.get('location')
    await r.text()
    return location
  }
  return { headers, submit }
}

async function checkSite(request, admin, expected) {
  const home = await request('/')
  const stylesheet = theme(home, expected)
  const jade = expected === 'jade'
  for (const name of ['jade-shell','jade-hero']) assert.equal(home.includes(name), jade, name)
  for (const url of ['/login','/posts','/gallery','/links','/about']) {
    const html = await request(url)
    theme(html, expected)
    const id = { '/gallery':'gallery', '/links':'links', '/about':'toolbox' }[url]
    if (id) assert.equal(html.includes('data-plugin="' + id + '"'), jade, url)
  }
  const post = await request(article)
  theme(post, expected)
  assert.equal(post.includes('class="jade-article"'), jade)
  assert.match(post, /hello/)
  for (const id of ['comments', ...extensions]) assert.equal(post.includes('data-plugin="' + id + '"'), jade, id)
  assert.doesNotMatch((await request('/api' + article)).html, /data-plugin=|code-copy/)
  theme(await admin('/me'), expected)
  theme(await admin('/admin'), 'paper')
  const adminError = await admin('/admin/no-such-page', 404)
  theme(adminError, 'paper')
  assert.doesNotMatch(adminError, /jade-shell|jade-footer/)
  management(await admin(path), expected)
  assert.ok(!Object.hasOwn(await request('/api/settings'), 'siteTheme'))
  return stylesheet
}

export async function testThemes(base, pool, request, restart) {
  assert.equal(await stored(pool), undefined)
  const owner = await session(pool)
  const reader = await session(pool, 'user')
  const fixture = await pool.query("INSERT INTO tool_categories(name) VALUES ('主题测试工具组') RETURNING id")
  const group = fixture.rows[0].id
  try {
    await pool.query("INSERT INTO tools(category_id,name) VALUES ($1,'主题测试工具')", [group])
    await restart({})
    const login = await fetch(base + path, { redirect:'manual' })
    assert.equal(login.status, 303)
    const back = new URL(login.headers.get('location'), base)
    assert.equal(back.pathname, '/login')
    assert.equal(back.searchParams.get('from'), path)
    const { headers, submit } = await visitor(base, owner)
    const admin = (url, status) => request(url, status, { headers })
    const signedIn = await fetch(back, { headers, redirect:'manual' })
    assert.equal(signedIn.status, 303)
    assert.equal(signedIn.headers.get('location'), path)
    const normal = await visitor(base, reader)
    await request(path, 403, { headers:normal.headers })
    await normal.submit('jade', 403)
    await submit('jade', 403, '')
    await submit('nonexistent', 400)
    assert.equal(await stored(pool), undefined)
    await checkSite(request, admin, 'paper')
    assert.ok((await admin('/fragments/search?q=' + encodeURIComponent('主题'))).includes('href="' + path + '"'))

    // 首次切换不重启，立即访问刚预热过的页面，随后检查跨进程持久化。
    assert.equal(await submit('jade', 303), path)
    assert.equal(await stored(pool), 'jade')
    const css = await checkSite(request, admin, 'jade')
    const sheet = await fetch(base + css, { headers:{ 'accept-encoding':'br' } })
    assert.equal(sheet.status, 200)
    assert.match(sheet.headers.get('content-type'), /^text\/css/)
    assert.equal(sheet.headers.get('content-encoding'), 'br')
    assert.match(sheet.headers.get('cache-control'), /immutable/)
    assert.match(await sheet.text(), /--accent/)
    await request(css, 304, { headers:{ 'if-none-match':sheet.headers.get('etag') } })
    await submit('../paper', 400)
    assert.equal(await stored(pool), 'jade')
    theme(await request('/'), 'jade')
    await restart({ CMS_THEME:'paper', CMS_DISABLED_PLUGINS:[...modules,...extensions].join(',') })
    const bare = await request(article)
    theme(bare, 'jade')
    assert.match(bare, /hello/)
    assert.doesNotMatch(bare, /data-plugin=|code-copy|接着读/)
    assert.doesNotMatch(await request('/about'), /主题测试工具/)
    await request('/links', 404)
    await request('/gallery', 404)
    management(await admin(path), 'jade')
    assert.equal(await submit('paper', 303), path)
    theme(await request('/'), 'paper')
    assert.equal(await stored(pool), 'paper')

    await restart({ CMS_THEME:'jade' })
    management(await admin(path), 'paper')
    theme(await request('/'), 'paper')
    await pool.query("UPDATE site_settings SET value='removed-theme' WHERE key='siteTheme'")
    await restart({ CMS_THEME:'jade' })
    theme(await request('/'), 'jade')
    await restart({})
    theme(await request('/'), 'paper')
    await clear(pool)
    await restart({ CMS_THEME:'jade' })
    await checkSite(request, admin, 'jade')
    await owner.remove()
    const expired = new URL(await submit('paper', 303), base)
    assert.equal(expired.pathname, '/login')
    assert.equal(expired.searchParams.get('from'), path)
    assert.equal(await stored(pool), undefined)
  } finally {
    await clear(pool)
    await owner.remove()
    await reader.remove()
    await pool.query('DELETE FROM tool_categories WHERE id=$1', [group])
  }
}

async function palette(page, colorScheme) {
  await page.emulateMedia({ colorScheme })
  assert.equal((await page.goto('/')).status(), 200)
  const colors = await page.evaluate(() => {
    const root = document.documentElement
    const style = getComputedStyle(root)
    return {
      dark: root.classList.contains('dark'),
      accent: style.getPropertyValue('--accent').trim(),
      bg: style.getPropertyValue('--bg').trim(),
      overflow: root.scrollWidth - innerWidth,
    }
  })
  assert.equal(colors.dark, colorScheme === 'dark')
  assert.ok(colors.bg && colors.accent && colors.overflow <= 2)
  return colors
}

export async function testThemeBrowser(browser, base, pool) {
  assert.equal(await stored(pool), undefined)
  const owner = await session(pool)
  const desktop = { width:1440, height:960 }
  const mobile = { width:390, height:844 }
  const cookie = { name:'mjx_session', value:owner.token, url:base, httpOnly:true, sameSite:'Lax' }
  const plain = await browser.newContext({ baseURL:base, viewport:desktop, javaScriptEnabled:false })
  const visitor = await browser.newContext({ baseURL:base, viewport:desktop, colorScheme:'light' })
  const errors = []
  try {
    const page = await visitor.newPage()
    const editor = await plain.newPage()
    for (const tab of [editor,page]) {
      tab.setDefaultTimeout(12000)
      tab.on('pageerror', error => errors.push(error.message))
    }
    await plain.addCookies([cookie])
    const activate = async id => {
      const [response] = await Promise.all([
        editor.waitForResponse(r => r.url() === base + path && r.request().method() === 'POST'),
        editor.locator('article[data-theme-id="' + id + '"] button[type=submit]').click(),
      ])
      assert.equal(response.status(), 303)
      await editor.locator('article[data-theme-id="' + id + '"][aria-current=true]').waitFor()
      assert.equal(await editor.locator('link[href*="/assets/theme-"]').count(), 0)
      assert.equal(await stored(pool), id)
    }
    const paper = await palette(page, 'light')
    await editor.goto(path)
    await activate('jade')
    const light = await palette(page, 'light')
    assert.notEqual(light.accent, paper.accent)
    assert.notEqual(light.bg, paper.bg)
    await page.setViewportSize(mobile)
    const dark = await palette(page, 'dark')
    assert.notEqual(dark.bg, light.bg)
    assert.notEqual(dark.accent, light.accent)
    await page.goto('/posts/browser-article')
    const styled = await page.locator('[data-plugin="comments"] #comment-form').evaluate(form =>
      Number.parseFloat(getComputedStyle(form).paddingLeft) > 0)
    assert.ok(styled, '评论插件未应用青瓷主题样式')
    await page.goto(path)
    assert.equal(new URL(page.url()).pathname, '/login')
    assert.equal(new URL(page.url()).searchParams.get('from'), path)
    assert.equal(await page.locator('html[data-site-theme=jade] form[data-login]').count(), 1)
    await visitor.addCookies([cookie])
    await page.reload()
    await page.waitForURL('**' + path)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.setViewportSize(desktop)
    await page.goto('/admin')
    await page.keyboard.press('Control+k')
    const result = page.waitForResponse(r => {
      const url = new URL(r.url())
      return url.pathname === '/fragments/search' && url.searchParams.get('q') === '主题'
    })
    await page.locator('#command input').fill('主题')
    assert.equal((await result).status(), 200)
    await page.locator('#cmdk-list [href="/admin/themes"]').click()
    await page.waitForURL('**' + path)

    await editor.setViewportSize(mobile)
    const post = await editor.goto('/posts/browser-article')
    theme(await post.text(), 'jade')
    assert.match(await editor.locator('#post-content').textContent(), /示例文字/)
    assert.ok(await editor.locator('#comment-form').isVisible())
    await editor.goto(path)
    await activate('paper')
    await page.setViewportSize(desktop)
    const restored = await palette(page, 'light')
    assert.equal(restored.bg, paper.bg)
    assert.equal(restored.accent, paper.accent)
    assert.deepEqual(errors, [])
  } finally {
    await visitor.close()
    await plain.close()
    await owner.remove()
    await clear(pool)
  }
}

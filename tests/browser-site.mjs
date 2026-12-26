import assert from 'node:assert/strict'

// Only used with the disposable database created by the browser test runner.
async function fixtures(pool) {
  const insert = async (sql, params) => (await pool.query(sql + ' RETURNING id', params)).rows[0].id
  const category = await insert("INSERT INTO categories(name,slug,description) VALUES('编程','中文分类','实践与思考')")
  const post = await insert(
    "INSERT INTO posts(title,slug,content,excerpt,category_id,featured,status,published_at,reading_time,cover_image) " +
    "VALUES('读书与编程','browser-article',$1,'前台测试摘要',$2,true,'published',now(),2,'/favicon.ico')",
    ['## 安装\n\n示例文字\n\n## 安装\n\n~~~rust\nfn main() {}\n~~~\n\n### foo_bar\n\n> 你好', category],
  )
  await pool.query(
    "INSERT INTO posts(title,slug,content,excerpt,category_id,status,published_at,reading_time) " +
    "SELECT '文章 '||n,'browser-'||n,'示例正文','摘要',$1,'published',now()-n*interval '1 day',2 FROM generate_series(1,11) n",
    [category],
  )
  const tag = await insert("INSERT INTO tags(name,slug) VALUES('Rust 浏览器测试','browser-rust')")
  await pool.query('INSERT INTO posts_to_tags(post_id,tag_id) VALUES($1,$2)', [post, tag])
  await pool.query("INSERT INTO post_covers(post_id,url) VALUES($1,'/assets/logo.png')", [post])
  await pool.query(
    "INSERT INTO comments(post_id,author_name,author_email,content,status) " +
    "SELECT $1,'用户'||n,'email@example.invalid','一条评论'||n,'approved' FROM generate_series(1,12) n",
    [post],
  )
  const album = await insert("INSERT INTO albums(title,slug) VALUES('旅行相册','browser-travel')")
  await pool.query(
    "INSERT INTO photos(album_id,url,width,height,caption,location) " +
    "VALUES($1,'/assets/logo.png',80,80,'照片 1','A'),($1,'/favicon.ico',32,32,'照片 2','B')",
    [album],
  )
  await pool.query(
    "INSERT INTO videos(slug,title,provider,video_url,thumbnail) " +
    "VALUES('browser-video','示例视频','youtube','12345678901','/assets/logo.png')",
  )
  await pool.query(
    "INSERT INTO projects(name,url,description,featured) VALUES('演示项目','https://example.invalid','日常文章与随笔',true)",
  )
  await pool.query(
    "INSERT INTO site_settings(key,value) VALUES ('authorName','测试作者'),('commentsEnabled','1')," +
    "('commentsRequireApproval','0'),('linkApplyEnabled','1') ON CONFLICT (key) DO UPDATE SET value=excluded.value",
  )
}

async function navigation(page) {
  const $ = selector => page.locator(selector)
  assert.equal(await $('#command').isVisible(), false)
  await page.keyboard.press('Control+k')
  await $('#command input').fill('读书与编程')
  await $('#cmdk-list [href="/posts/browser-article"]').waitFor()
  await page.keyboard.press('Enter')
  await page.waitForURL('**/posts/browser-article')
  await $('#post-content h2').first().waitFor()
  assert.equal(await $('#post-content h2').count(), 2)
  assert.equal(await $('#post aside [data-toc]').count(), 3)
  await $('[data-cover-index="1"]').click()
  await $('[data-cover-index="1"][aria-current=true]').waitFor()
  await $('.code-copy').click()
  await page.waitForFunction(async () => (await navigator.clipboard.readText()).includes('fn main()'))
  await $('[data-copy="markdown"]').click()
  await page.waitForFunction(async () => (await navigator.clipboard.readText()).includes('# 读书与编程'))
  await $('#post aside [data-toc]').last().click()
  await $('#post-context').waitFor()
  await page.waitForFunction(() => location.hash === '#foo_bar')
}

async function comments(page, pool) {
  const $ = selector => page.locator(selector)
  await $('#threads').scrollIntoViewIfNeeded()
  await $('#threads > li[id]').last().scrollIntoViewIfNeeded()
  await page.waitForFunction(() => document.querySelectorAll('#threads > li[id]').length === 12)
  const target = $('#threads > li[id] [data-reply]').first()
  const parent = Number(await target.getAttribute('data-reply'))
  await target.click()
  await $('#comment-form [name=authorName]').fill('访客')
  await $('#comment-form [name=authorEmail]').fill('visitor@example.invalid')
  await $('#comment-form [name=content]').fill('新的评论与回复')
  const pending = page.waitForResponse(r => r.url().endsWith('/api/comments'))
  await $('#comment-form [type=submit]').click()
  assert.equal((await pending).status(), 200)
  await page.getByText('新的评论与回复', { exact: true }).first().waitFor()
  const { rows } = await pool.query("SELECT parent_id FROM comments WHERE content='新的评论与回复'")
  assert.equal(rows[0].parent_id, parent)
}

async function filters(page, goto) {
  const $ = selector => page.locator(selector)
  await goto('/posts')
  await $('#search').fill('读书与编程')
  await page.waitForURL(url => url.searchParams.get('q') === '读书与编程')
  assert.equal(await $('#post-catalog article').count(), 1)
  await $('[data-clear-search]').click()
  await page.waitForURL(url => !url.search)
  assert.equal(await $('#post-catalog article').count(), 10)
  await $('[data-theme-toggle]').click()
  assert.equal(await $('html.dark').count(), 1)
  await goto('/categories/' + encodeURIComponent('中文分类'))
  assert.equal(await $('html.dark').count(), 1)
  await $('[data-theme-toggle]').click()
  assert.equal(await $('#post-catalog article').count(), 10)
  await $('#post-catalog [rel=next]').click()
  assert.equal(await $('#post-catalog article').count(), 2)
  await goto('/tags/browser-rust')
  assert.equal(await $('#post-catalog article').count(), 1)
}

async function mobile(page, goto) {
  await page.setViewportSize({ width: 375, height: 812 })
  const $ = selector => page.locator(selector)
  await goto('/')
  await $('#mobile-nav summary').click()
  await $('#mobile-nav nav a[href="/posts"]').click()
  await page.waitForURL('**/posts')
  await goto('/posts/browser-article')
  await $('[data-open="post-toc"]').click()
  await $('#post-toc [data-toc]').last().click()
  assert.equal(await $('#post-toc').isVisible(), false)
  await page.waitForFunction(() => location.hash === '#foo_bar')
  for (const url of ['/tags/browser-rust','/about','/projects','/gallery']) await goto(url)
}

async function media(page, goto) {
  const $ = selector => page.locator(selector)
  await goto('/gallery/browser-travel')
  await $('[data-photo]').first().click()
  await $('#lightbox[open]').waitFor()
  await page.keyboard.press('ArrowRight')
  assert.match(await $('#lightbox figcaption').textContent(), /2 \/ 2/)
  await page.keyboard.press('Escape')
  await $('#lightbox').waitFor({ state: 'hidden' })
  await goto('/videos')
  assert.equal(await $('iframe').getAttribute('src'), null)
  await $('[data-play]').click()
  await $('iframe').waitFor()
  assert.match(await $('iframe').getAttribute('src'), /youtube-nocookie.com\/embed\/12345678901/)
}

async function linkApplication(page, goto, pool) {
  const $ = selector => page.locator(selector)
  await goto('/links')
  assert.equal(await $('#apply-link').isVisible(), false)
  await $('#apply-open').click()
  await $('#apply-link').waitFor()
  await $('#apply-cancel').click()
  await $('#apply-link').waitFor({ state: 'hidden' })
  await $('#apply-open').click()
  const url = 'https://links.example.invalid'
  const values = { name: '友链', url, contactEmail: 'links@example.invalid', description: '测试申请' }
  for (const [name, value] of Object.entries(values)) {
    await $('#apply-link [name=' + name + ']').fill(value)
  }
  const pending = page.waitForResponse(r => r.url().endsWith('/api/links'))
  await $('#apply-link [type=submit]').click()
  assert.equal((await pending).status(), 200)
  await $('#apply-link').waitFor({ state: 'hidden' })
  const links = await pool.query("SELECT id FROM friend_links WHERE status='pending' AND url LIKE $1", [url + '%'])
  assert.equal(links.rowCount, 1)
}

export async function testSite(browser, base, pool) {
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(base).hostname))
  await fixtures(pool)
  const errors = []
  const page = await browser.newPage({
    baseURL: base, permissions: ['clipboard-read', 'clipboard-write'], colorScheme: 'light',
    viewport: { width: 1440, height: 960 },
  })
  try {
    // Keep third-party playback offline. The test verifies that the iframe is activated only after a click.
    await page.route('https://www.youtube-nocookie.com/**', r => r.fulfill({ contentType: 'text/html', body: 'player' }))
    page.on('pageerror', e => errors.push(e.message))
    page.on('response', r => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()) })
    page.setDefaultTimeout(10000)
    const goto = async path => {
      const response = await page.goto(path)
      assert.equal(response.status(), 200, path)
      assert.ok(await page.locator('#main h1').first().isVisible(), path)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      assert.ok(overflow <= 2, path + ' 横向溢出 ' + overflow + 'px')
    }
    await goto('/')
    await navigation(page)
    await comments(page, pool)
    await filters(page, goto)
    await mobile(page, goto)
    await media(page, goto)
    await linkApplication(page, goto, pool)
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }
  const plain = await browser.newPage({ baseURL: base, javaScriptEnabled: false })
  try {
    for (const path of ['/','/posts','/posts/browser-article','/gallery','/links','/projects','/videos','/about']) {
      assert.equal((await plain.goto(path)).status(), 200, path)
      assert.ok(await plain.locator('#main h1').first().isVisible(), path)
    }
    await plain.goto('/posts/browser-article')
    assert.match(await plain.locator('#post-content').textContent(), /示例文字/)
    assert.ok(await plain.locator('#comment-form').isVisible())
  } finally {
    await plain.close()
  }
}

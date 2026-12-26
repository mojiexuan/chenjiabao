// 重启同一二进制，验证公开页面、管理界面和数据接口遵循同一份插件配置。
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'

export const modules = ['comments', 'gallery', 'links', 'toolbox']
const sections = { comments: 'comments', gallery: 'albums', links: 'links', toolbox: 'toolbox' }
const expected = active => active ? 200 : 404
const shown = (text, value, active) => assert.equal(text.includes(value), active, value)
const field = (object, name, active) => assert.equal(Object.hasOwn(object, name), active, name)

// Runs after the normal UI tests in their disposable database. Ensure shared
// interactions keep working even with no optional business routes mounted.
export async function testDisabledBrowser(browser, base, pool) {
  const token = randomBytes(32).toString('base64url')
  const hash = createHash('sha256').update(token).digest('hex')
  const session = await pool.query(
    "INSERT INTO sessions(user_id,token_hash,expires_at) SELECT id,$1,now()+interval '10 minutes' FROM users WHERE email='admin@example.invalid' AND role='super_admin'",
    [hash],
  )
  assert.equal(session.rowCount, 1)
  const ctx = await browser.newContext({ baseURL:base, viewport:{width:390,height:844}, colorScheme:'dark' })
  const page = await ctx.newPage()
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('response', res => { if (res.status() >= 400) errors.push(res.url()) })
  const $ = query => page.locator(query)
  const go = async path => {
    assert.equal((await page.goto(path)).status(), 200, path)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, path)
  }
  try {
    await go('/')
    await $('#mobile-nav summary').click()
    assert.equal(await $('a[href="/links"],a[href="/gallery"]').count(), 0)
    await $('#mobile-nav nav a[href="/videos"]').click()
    await page.waitForURL('**/videos')
    await go('/posts/browser-article?commentsPage=2')
    assert.equal(await $('#comments,#comment-form').count(), 0)
    assert.equal(await $('#post-content').isVisible(), true)
    await go('/about')
    await ctx.addCookies([{name:'mjx_session',value:token,url:base,httpOnly:true,sameSite:'Lax'}])
    await go('/me')
    assert.equal(await $('a[href*="tab=comments"]').count(), 0)
    await go('/admin')
    await $('[data-open-drawer]').click()
    for (const path of Object.values(sections)) assert.equal(await $('a[href="/admin/' + path + '"]').count(), 0)
    await page.setViewportSize({width:1440,height:900})
    await go('/admin/settings')
    assert.equal(await $('[name=commentsEnabled],[name=commentsRequireApproval],[name=linkApplyEnabled],[name=notifyEmail]').count(), 0)
    const name = $('[name=siteName]')
    const original = await name.inputValue()
    await name.fill('未保存')
    await $('[data-reset-settings]').click()
    assert.equal(await name.inputValue(), original)
    assert.equal(await $('button[form=settings]').isDisabled(), true)
    await name.fill('新站点名称')
    const [res] = await Promise.all([
      page.waitForResponse(r => r.url() === base + '/api/admin/settings' && r.request().method() === 'PUT'),
      $('button[form=settings]').click(),
    ])
    assert.equal(res.status(), 200)
    await $('button[form=settings]:disabled').waitFor()
    await go('/admin/settings')
    assert.equal(await name.inputValue(), '新站点名称')
    assert.deepEqual(errors, [])
  } finally {
    await ctx.close()
    await pool.query('DELETE FROM sessions WHERE token_hash=$1',[hash])
  }
}

async function seed(pool) {
  assert.equal((await pool.query('SELECT current_database() AS name')).rows[0].name, 'plugin_suite')
  const token = randomBytes(32).toString('base64url')
  await pool.query(`
    INSERT INTO users(id,email,name,role) VALUES (701,'admin@example.invalid','管理员','super_admin');
    INSERT INTO site_settings(key,value) VALUES
      ('siteName','SuiteSite'),('commentsEnabled','1'),('commentsRequireApproval','1'),('linkApplyEnabled','1');
    INSERT INTO posts(id,slug,title,content,status,published_at)
      VALUES (701,'suite-post','SuiteProbe 文章','SuiteBody','published',now());
    INSERT INTO comments(id,post_id,user_id,author_name,author_email,content,status,created_at)
      SELECT 700+i,701,701,'读者','guest@example.invalid','SuiteComment-'||lpad(i::text,2,'0'),
        'approved',now()-i*interval '1 minute' FROM generate_series(1,11) i;
    INSERT INTO comments(id,post_id,user_id,author_name,author_email,content,status)
      VALUES (712,701,701,'访客','guest@example.invalid','SuitePendingComment','pending');
    INSERT INTO albums(id,slug,title) VALUES (701,'suite-album','SuiteProbe 影集');
    INSERT INTO photos(id,album_id,url,width,height,caption)
      VALUES (701,701,'https://example.invalid/image.jpg',100,100,'SuitePhoto');
    INSERT INTO videos(id,slug,title,provider,video_url)
      VALUES (701,'suite-video','SuiteProbe 视频','self','https://example.invalid/video.mp4');
    INSERT INTO media(id,url,key,filename,mime_type,size)
      VALUES (701,'https://example.invalid/shared.jpg','tests/shared.jpg','shared.jpg','image/jpeg',100);
    INSERT INTO friend_links(id,name,url,status) VALUES
      (701,'SuiteLink','https://example.invalid/approved','approved'),
      (702,'SuitePendingLink','https://example.invalid/pending','pending');
    INSERT INTO tool_categories(id,name) VALUES (701,'SuiteTools');
    INSERT INTO tools(id,category_id,name) VALUES (701,701,'SuiteEditor');
    INSERT INTO timeline_entries(title,occurred_at) VALUES ('SuiteTimeline',now());
  `)
  await pool.query(
    "INSERT INTO sessions(user_id,token_hash,expires_at) VALUES (701,$1,now()+interval '1 hour')",
    [createHash('sha256').update(token).digest('hex')],
  )
  return token
}

// 比对整行，包括审核状态、图片属性、父子关系与更新时间。文章的正常阅读计数不在此列。
async function snapshot(pool) {
  const tables = ['comments','albums','photos','friend_links','tool_categories','tools','media','videos','site_settings']
  const query = tables.map(name =>
    'SELECT jsonb_agg(t ORDER BY ' + (name === 'site_settings' ? 'key' : 'id') + ') FROM ' + name + ' t')
  return (await pool.query('SELECT jsonb_build_array((' + query.join('),(') + ')) AS snapshot')).rows[0].snapshot
}

async function publicSite(request, on) {
  const home = await request('/')
  const stats = (await request('/api/home')).stats
  const sitemap = await request('/sitemap.xml')
  const llms = await request('/llms.txt')
  for (const path of ['gallery','links','videos']) {
    const active = path === 'videos' || on[path]
    shown(home, 'href="/' + path + '"', active)
    shown(sitemap, '/' + path + '</loc>', active)
    shown(llms, '/' + path + ')', active)
  }
  shown(sitemap, '/gallery/suite-album</loc>', on.gallery)
  field(stats, 'photos', on.gallery)
  if (on.gallery) assert.equal(stats.photos, 1)
  assert.equal(stats.videos, 1)
  await request('/videos')
  assert.equal((await request('/api/videos'))[0].slug, 'suite-video')
  await request('/gallery', expected(on.gallery))
  await request('/gallery/suite-album', expected(on.gallery))
  const gallery = await request('/api/gallery', expected(on.gallery))
  const album = await request('/api/gallery/suite-album', expected(on.gallery))
  if (on.gallery) {
    assert.equal(gallery.albums[0].photoCount, 1)
    assert.equal(album.photos[0].caption, 'SuitePhoto')
  }
  const search = await request('/api/search?q=SuiteProbe')
  assert.equal(search.posts[0].slug, 'suite-post')
  assert.equal(search.videos[0].slug, 'suite-video')
  assert.deepEqual(search.albums.map(a => a.slug), on.gallery ? ['suite-album'] : [])
  const results = await request('/fragments/search?q=SuiteProbe')
  shown(results, '/gallery/suite-album', on.gallery)
  shown(results, '/posts/suite-post', true)
  const links = await request('/api/links', expected(on.links))
  const page = await request('/links', expected(on.links))
  if (on.links) {
    assert.deepEqual(links.map(item => item.name), ['SuiteLink'])
    shown(page, 'SuiteLink', true)
    shown(page, 'action="/api/links"', true)
  }
  const about = await request('/about')
  shown(about, 'SuiteTimeline', true)
  shown(about, 'SuiteEditor', on.toolbox)
  const tools = await request('/api/toolbox', expected(on.toolbox))
  if (on.toolbox) assert.equal(tools[0].tools[0].name, 'SuiteEditor')
}

async function comments(request, admin, active) {
  const post = '/posts/suite-post'
  const first = await request(post)
  const next = await request(post + '?commentsPage=2')
  for (const page of [first, next]) {
    shown(page, 'SuiteBody', true)
    shown(page, 'action="/api/comments"', active)
    shown(page, 'SuitePendingComment', false)
  }
  shown(first, 'SuiteComment-01', active)
  shown(first, 'SuiteComment-11', false)
  shown(next, 'SuiteComment-11', active)
  const data = await request('/api' + post)
  field(data, 'comments', active)
  const second = await request('/api' + post + '/comments?page=2', expected(active))
  const fragment = await request('/fragments/comments/suite-post?page=2', expected(active))
  shown(await admin('/me'), '/me?tab=comments', active)
  const personal = await admin('/me?tab=comments', expected(active))
  const history = await admin('/api/me/comments', expected(active))
  if (active) {
    assert.equal(data.comments.total, 11)
    assert.deepEqual(second.items.map(v => v.content), ['SuiteComment-11'])
    shown(fragment, 'SuiteComment-11', true)
    shown(personal, 'SuitePendingComment', true)
    assert.equal(history.total, 12)
  }
}

async function management(request, admin, on) {
  const shell = await admin('/admin')
  const shortcuts = await admin('/fragments/search')
  for (const [id, section] of Object.entries(sections)) {
    const path = '/admin/' + section
    shown(shell, 'href="' + path, on[id])
    shown(shortcuts, 'href="' + path, on[id])
    await admin(path, expected(on[id]))
    await admin('/api' + path, expected(on[id]))
    await request('/api' + path, 401)
  }
  await admin('/admin/albums/701', expected(on.gallery))
  await admin('/api/admin/albums/701', expected(on.gallery))
  await admin('/api/admin/%63omments', expected(on.comments))
  for (const name of ['videos','media','posts','users']) await admin('/admin/' + name)
  assert.equal((await admin('/api/admin/media')).items[0].filename, 'shared.jpg')
  assert.equal((await admin('/api/admin/videos'))[0].slug, 'suite-video')
  const user = (await admin('/api/admin/users')).items[0]
  field(user, 'commentCount', on.comments)
  if (on.comments) assert.equal(user.commentCount, 12)
  const dashboard = await admin('/api/admin/dashboard')
  field(dashboard, 'comments', on.comments)
  field(dashboard.trends, 'comments', on.comments)
  field(dashboard.trends, 'weeklyComments', on.comments)
  field(dashboard, 'links', on.links)
  for (const key of ['albums','photos']) field(dashboard, key, on.gallery)
  if (on.comments) assert.equal(dashboard.comments.pending, 1)
  if (on.links) assert.equal(dashboard.links.pending, 1)
  assert.equal(dashboard.videos, 1)
  assert.equal(dashboard.media, 1)

  const settings = await request('/api/settings')
  const internal = await admin('/api/admin/settings')
  const form = await admin('/admin/settings')
  const notify = on.links || on.comments
  field(settings, 'notifyEmail', false)
  field(internal, 'notifyEmail', notify)
  shown(form, 'name="notifyEmail"', notify)
  if (!notify) await admin('/api/admin/settings', 404, 'PUT', { notifyEmail:'test@example.invalid' })
  for (const key of ['commentsEnabled','commentsRequireApproval','linkApplyEnabled']) {
    const active = key === 'linkApplyEnabled' ? on.links : on.comments
    field(settings, key, active)
    field(internal, key, active)
    shown(form, 'name="' + key + '"', active)
    if (active) assert.equal(settings[key], true)
    else await admin('/api/admin/settings', 404, 'PUT', { siteName: '禁止部分写入', [key]: false })
  }
  assert.equal((await request('/api/settings')).siteName, 'SuiteSite')
}

// 使用具备权限的真实会话和合法负载。停用模块不能仅依赖隐藏入口或校验失败。
async function writes(admin, on) {
  const url = 'https://example.invalid/test'
  const blocked = {
    comments: [
      ['POST','comments',{ postId:701,content:'不得新增' }],
      ['POST','admin/comments/reply',{ postId:701,parentId:701,content:'不得回复' }],
      ['POST','admin/bulk/comments',{ ids:[701,702],action:'spam' }],
      ['PATCH','admin/comments/701',{ status:'spam' }],
      ['PATCH','admin/%63omments/701',{ status:'spam' }],
      ['DELETE','admin/comments/701'],
    ],
    gallery: [
      ['POST','admin/albums',{ slug:'blocked-album',title:'禁止创建' }],
      ['PUT','admin/albums/701',{ slug:'suite-album',title:'禁止更改' }],
      ['POST','admin/albums/701/photos',{ items:[{ url,width:12,height:12 }] }],
      ['PATCH','admin/photos/701',{ caption:'禁止改动' }],
      ['DELETE','admin/photos/701'],
      ['DELETE','admin/albums/701'],
    ],
    links: [
      ['POST','links',{ name:'友链',url,description:'禁止申请',contactEmail:'test@example.invalid' }],
      ['POST','admin/links',{ name:'禁止新增',url }],
      ['PATCH','admin/links/701',{ status:'rejected' }],
      ['DELETE','admin/links/701'],
    ],
    toolbox: ['tools','tool-categories'].flatMap(path => [
      ['POST','admin/' + path,{ name:'禁止新增',categoryId:701 }],
      ['PUT','admin/' + path + '/701',{ name:'禁止改名',categoryId:701 }],
      ['DELETE','admin/' + path + '/701'],
    ]),
  }
  for (const name of modules) {
    if (on[name]) continue
    for (const [method, path, body] of blocked[name]) await admin('/api/' + path, 404, method, body)
  }
  await admin('/api/admin/videos/701', 200, 'PATCH', { visible:true })
  if (on.comments) await admin('/api/admin/comments/701', 200, 'PATCH', { status:'approved' })
  if (on.links) await admin('/api/admin/links/701', 200, 'PATCH', { status:'approved' })
  if (on.gallery) await admin('/api/admin/photos/701', 200, 'PATCH', { caption:'SuitePhoto' })
  if (on.toolbox) {
    const temp = await admin('/api/admin/tools', 200, 'POST', { name:'临时测试工具',categoryId:701 })
    await admin('/api/admin/tools/' + temp.id, 200, 'DELETE')
  }
}

// 站点设置只禁止投稿。已发布内容应保持可访问，管理员也不能绕过关闭的投稿入口。
async function readOnly(request, admin) {
  const toggle = enabled => admin('/api/admin/settings', 200, 'PUT', {
    commentsEnabled:enabled, linkApplyEnabled:enabled,
  })
  await toggle(false)
  try {
    const post = await request('/posts/suite-post')
    shown(post, 'SuiteComment-01', true)
    shown(post, 'action="/api/comments"', false)
    const links = await request('/links')
    shown(links, 'SuiteLink', true)
    shown(links, 'action="/api/links"', false)
    await admin('/api/comments', 403, 'POST', { postId:701, content:'评论已关闭' })
    await admin('/api/links', 403, 'POST', {
      name:'友链', url:'https://example.invalid/test', description:'申请已关闭', contactEmail:'test@example.invalid',
    })
  } finally {
    await toggle(true)
  }
}

// 同一组公开页面、聚合查询和写入断言也用于验证后台在线变更。
export async function checkModules(request, admin, on) {
  await publicSite(request, on)
  await comments(request, admin, on.comments)
  await management(request, admin, on)
  await writes(admin, on)
}

export async function testPlugins(pool, request, restart) {
  const token = await seed(pool)
  const baseline = await snapshot(pool)
  const admin = (path, status = 200, method = 'GET', body) => request(path, status, {
    method, headers: { authorization:'Bearer ' + token, 'content-type':'application/json' },
    body: JSON.stringify(body),
  })
  // Exercise every combination on one unchanged database, then restore the defaults.
  const combinations = Array.from({ length: 1 << modules.length }, (_, mask) =>
    modules.filter((_, i) => mask & (1 << i)))
  for (const disabled of [...combinations, []]) {
    const on = Object.fromEntries(modules.map(id => [id, !disabled.includes(id)]))
    await restart(disabled)
    try {
      await checkModules(request, admin, on)
      if (!disabled.length) await readOnly(request, admin)
      assert.deepEqual(await snapshot(pool), baseline, '停用或重启后不应改动已有内容和设置')
    } catch (error) {
      throw new Error('CMS_DISABLED_PLUGINS=' + disabled.join(','), { cause:error })
    }
  }
}

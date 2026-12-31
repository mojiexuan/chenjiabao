import assert from 'node:assert/strict'
import {createHash, randomBytes} from 'node:crypto'

// Called only from the isolated browser test harness. The test does not need OTP or OSS.
export async function testAdminBrowser(browser,base,pool) {
  const token = randomBytes(32).toString('base64url')
  const digest = createHash('sha256').update(token).digest('hex')
  const key = 'pw-' + randomBytes(6).toString('hex')
  const img = base + '/assets/logo.png'
  const errors = [], requestErrors = []
  const ctx = await browser.newContext({baseURL:base, viewport:{width:1440,height:960}})
  try {
    const login = await pool.query("INSERT INTO sessions(user_id,token_hash,expires_at) SELECT id,$1,now()+interval '10 minutes' FROM users WHERE email='admin@example.invalid' AND role='super_admin'",[digest])
    assert.equal(login.rowCount,1)
    const seedPost = (await pool.query("INSERT INTO posts(title,slug,content) VALUES('测试文章',$1,'测试正文') RETURNING id",[key+'-sample'])).rows[0].id
    const seedAlbum = (await pool.query("INSERT INTO albums(title,slug) VALUES('测试相册',$1) RETURNING id",[key+'-sample'])).rows[0].id
    await ctx.addCookies([{name:'mjx_session', value:token, url:base, httpOnly:true,sameSite:'Lax'}])
    const page = await ctx.newPage()
    page.setDefaultTimeout(12000)
    page.on('pageerror',e=>errors.push(e.message))
    page.on('response',r=>{ if(r.status()>=400&&r.url().startsWith(base))requestErrors.push([r.status(),new URL(r.url()).pathname]) })
    const $ = selector => page.locator(selector)
    const go = async path => {
      const resp = await page.goto('/admin'+path, {waitUntil:'domcontentloaded'})
      assert.equal(resp.status(),200,path)
      assert.match(await resp.text(),/id="admin-shell"/)
      await $('#admin-shell main').waitFor()
    }
    const wait = async (action, reload=true, method='POST') => {
      const response = page.waitForResponse(resp => resp.url().startsWith(base+'/api/admin/') && resp.request().method()===method && !resp.url().endsWith('preview'))
      const doc = reload && page.waitForEvent('domcontentloaded')
      const [r]=await Promise.all([response,action(),doc])
      assert.equal(r.status(),200,new URL(r.url()).pathname + ' returned ' + r.status())
      const kind=new URL(r.url()).pathname.split('/').slice(3).join('/')
      const map={categories:['categories','slug'],albums:['albums','slug'],posts:['posts','slug'],videos:['videos','slug'],projects:['projects','name'],timeline:['timeline_entries','title'],links:['friend_links','name'],socials:['social_links','platform'],'tool-categories':['tool_categories','name'],tools:['tools','name']}
      if(method==='POST' && map[kind]){
        const [table,col]=map[kind]
        return (await pool.query('SELECT id FROM '+table+' WHERE '+col+'=$1',[key])).rows[0]
      }
    }
    const click = (selector, reload=true, method) => wait(()=>$(selector).click(),reload,method)
    const submit = method => click('main button[type=submit]:visible',true,method)
    const del = async id => {
      const sel = '[data-delete="'+id+'"]'
      await $(sel).click()
      assert.ok(await $(sel).getAttribute('data-armed') !== null)
      await click(sel,true,'DELETE')
    }
    const fill = (name,value) => $('main [name="'+name+'"]:visible').fill(value)
    const widths=[1440,390]
    const sidebar = $('#admin-sidebar')
    const navigation = {
      '/plugins':'插件管理', '/plugins/packages':'第三方插件',
      '/plugins/monitor':'运行监控', '/themes':'主题管理'
    }
    const routes=['','/posts','/posts/new','/posts/'+seedPost,'/albums','/albums/'+seedAlbum,'/comments','/media','/users','/videos','/categories','/tags','/projects','/socials','/toolbox','/timeline','/links',...Object.keys(navigation),'/settings']
    for(const width of widths) {
      await page.setViewportSize({width,height:900})
      for(const path of routes) {
        if (navigation[path]) {
          if (await sidebar.isHidden()) await $('[data-open-drawer]').click()
          await sidebar.getByRole('link',{name:navigation[path],exact:true}).click()
          await page.waitForURL('**/admin'+path)
          assert.equal(await sidebar.locator('a[aria-current=page]').getAttribute('href'),'/admin'+path)
          assert.equal(await $('nav[aria-label="面包屑"] [aria-current=page]').innerText(),navigation[path])
        } else await go(path)
        if(path.startsWith('/posts/'))await $('.cm-content').waitFor()
        const actual = await page.evaluate(()=>document.documentElement.scrollWidth)
        assert.ok(actual<=width, '页面横向溢出 '+path+' '+width+'px')
      }
    }
    await $('[data-open-drawer]').click()
    assert.ok(await sidebar.isVisible())
    await page.keyboard.press('Escape')
    assert.ok(await sidebar.isHidden())
    await page.setViewportSize({width:1440,height:960})
    await $('[data-collapse]').click()
    assert.ok(await sidebar.getAttribute('data-compact') !== null)
    await $('[data-collapse]').click()
    await $('[data-keyword-input]').fill(key)
    await $('[data-add-keyword]').click()
    await $('[data-keyword]').filter({hasText:key}).click()
    await $('input[name=commentsEnabled]').uncheck()
    assert.ok(await $('input[name=commentsRequireApproval]').isDisabled())
    await $('[data-reset-settings]').click()
    assert.ok(await $('button[form=settings]').isDisabled())
    await go('/categories')
    await $('[data-reveal=edit]:visible').click()
    await fill('name',key)
    await fill('slug',key)
    const cat = await submit()
    await go('/posts/new')
    await $('.cm-content').waitFor()
    await fill('title',key)
    await click('[data-slug]',false)
    await page.waitForFunction(k=>document.querySelector('input[name=slug]').value===k,key)
    await $('.cm-content').click()
    await page.keyboard.insertText('## 测试标题\n\n验证文章')
    await $('[data-cmd=bold]').click()
    await $('[data-cmd=eye]').click()
    await $('[data-preview] h2').waitFor()
    await $('[data-preview] strong').waitFor()
    await $('[data-cmd=eye]').click()
    await fill('tagNames',key)
    await $('select[name=categoryId]').selectOption(String(cat.id))
    await $('[data-cover-url]').fill(img+'?first')
    await $('[data-add-cover]').click()
    await $('[data-cover-url]').fill(img+'?second')
    await $('[data-add-cover]').click()
    await $('[data-move=first]:visible').click()
    const post = await submit()
    assert.match(page.url(),new RegExp('/posts/'+post.id+'$'))
    await $('.cm-content').waitFor()
    assert.equal(await $('[data-cover] [data-url]').first().textContent(),img+'?second')
    await fill('excerpt','测试摘要')
    await click('main button[type=submit]',false,'PUT')
    const saved=(await pool.query('SELECT excerpt FROM posts WHERE id=$1',[post.id])).rows[0]
    assert.equal(saved.excerpt,'测试摘要')
    await go('/posts?search='+key)
    await click('[data-toggle=featured][data-id="'+post.id+'"]')
    await $('[data-select="'+post.id+'"]').check()
    await click('[data-bulk=feature]')
    await go('/posts')
    const search=$('main [name=search]')
    await search.fill(key)
    await page.waitForURL('**search='+key)
    await $('[data-toggle=featured][data-id="'+post.id+'"]').waitFor()
    const uid=(await pool.query("INSERT INTO users(name,email) VALUES ($1,$2) RETURNING id",[key,key+'@example.invalid'])).rows[0].id
    const cid=(await pool.query("INSERT INTO comments(post_id,user_id,author_name,author_email,content) VALUES($1,$2,$3,$4,$5) RETURNING id",[post.id,uid,key,key+'@example.invalid',key])).rows[0].id
    await go('/comments')
    await click('[data-record="comments/'+cid+'"][data-status=approved]',true,'PATCH')
    await go('/comments?status=approved')
    await $('[data-reveal=reply-'+cid+']').click()
    await $('#reply-'+cid+' textarea').fill('回复'+key)
    await click('#reply-'+cid+' button[type=submit]')
    await $('main').getByText('回复'+key,{exact:true}).waitFor()
    await $('[data-select="'+cid+'"]').check()
    await click('[data-bulk=spam]')
    await go('/users')
    await $('[data-reveal=user-'+uid+']:visible').click()
    await $('#user-'+uid+' input').fill(key+' changed')
    await click('#user-'+uid+' button[type=submit]',true,'PATCH')
    await del('users/'+uid)
    await go('/albums')
    await $('[data-reveal=edit]:visible').click()
    await fill('title',key)
    await fill('slug',key)
    const album = await submit()
    const pid=(await pool.query("INSERT INTO photos(album_id,url,width,height) VALUES($1,$2,40,30) RETURNING id",[album.id,img])).rows[0].id
    await go('/albums/'+album.id)
    await fill('caption',key)
    await wait(()=>$('input[name=caption]').blur(),false,'PATCH')
    await go('/albums/'+album.id)
    assert.equal(await $('input[name=caption]').inputValue(),key)
    await del('photos/'+pid)
    await go('/albums')
    await del('albums/'+album.id)
    for(const [kind,fields] of [
      ['projects',{name:key,url:base}],
      ['socials',{platform:key,label:key,url:base}],
      ['timeline',{title:key}],
      ['videos',{title:key,slug:key,videoUrl:'https://www.bilibili.com/video/BV1xx411c7mD/'}],
      ['links',{name:key,url:base+'/'+key}]
    ]) {
      await go('/'+kind)
      await $('[data-reveal=edit]:visible').click()
      for(const [name,value] of Object.entries(fields))await fill(name,value)
      const item = await submit()
      if(kind==='links')await click('[data-record="links/'+item.id+'"]',true,'PATCH')
      else {
        if(kind==='videos') await click('[data-visibility][data-id="'+item.id+'"]',true,'PATCH')
        await go('/'+kind+'?edit='+item.id)
        await submit('PUT')
      }
      await del(kind+'/'+item.id)
    }
    await go('/toolbox?category=new')
    await fill('name',key)
    const tc = await submit()
    await go('/toolbox?tool=new&in='+tc.id)
    await fill('name',key)
    const tool = await submit()
    await del('tools/'+tool.id)
    await del('tool-categories/'+tc.id)
    await go('/posts?search='+key)
    await del('posts/'+post.id)
    await go('/categories')
    await del('categories/'+cat.id)
    await go('/tags')
    const tag = (await pool.query('SELECT id FROM tags WHERE name=$1',[key])).rows[0]
    await del('tags/'+tag.id)
    assert.deepEqual(errors,[])
    assert.deepEqual(requestErrors,[])

  } finally {
    await ctx.close()
    await pool.query('DELETE FROM sessions WHERE token_hash=$1',[digest])
    for (const [table,col] of [
      ['posts','slug'],['tags','name'],['categories','slug'],['albums','slug'],['videos','slug'],
      ['users','email'],['projects','name'],['timeline_entries','title'],['friend_links','name'],
      ['social_links','platform'],['tool_categories','name']
    ]) {
      const ids = col === 'email' ? [key+'@example.invalid'] : [key,key+'-sample']
      await pool.query('DELETE FROM '+table+' WHERE '+col+'=ANY($1)',[ids])
    }
  }
}

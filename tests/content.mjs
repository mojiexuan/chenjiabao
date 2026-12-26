import assert from 'node:assert/strict'

export async function testContent(request,admin,settings) {
  await request('/about')
  await request('/robots.txt')
  const pages = ['me','admin','admin/posts/new',...[
    'posts','categories','comments','links','media','projects','settings','socials','tags',
    'timeline','toolbox','users','videos','albums',
  ].map(p=>'admin/'+p)]
  for(const p of pages) assert.match(await admin('/'+p),/<main[ >]/,p)
  console.log('空站返回 200，不存在的内容返回 404，参数错误保留 400')
  {
    for (const path of ['/', '/posts', '/gallery', '/links', '/projects', '/videos']) {
      await request(path)
    }
    for (const path of ['/posts/missing', '/gallery/missing', '/tags/missing', '/categories/missing']) {
      await request(path, 404)
    }
    await request('/posts?page=-1', 400)
    assert.equal((await request('/api/home')).stats.posts, 0)
  }


  console.log('后台和个人中心可以读取经过服务层的列表')
  {
    for (const name of [
      'albums', 'categories', 'comments', 'links', 'media', 'posts',
      'projects', 'socials', 'tags', 'users', 'videos',
    ]) {
      await admin(`/api/admin/${name}`)
    }
    await admin('/api/me')
    await admin('/api/me/comments')
    const { id } = await admin('/api/admin/albums', 'POST', { title: '相册', slug: 'album' })
    await admin(`/api/admin/albums/${id}`)
    await request('/gallery/album')
    await admin('/admin/albums/'+id)
  }

  console.log('草稿、定时发布、立即发布和撤回在详情、评论、导出及订阅中一致')
  {
    const category = await admin('/api/admin/categories', 'POST', { name: '技术', slug: 'dev' })
    const post = {
      title: '回归测试', slug: 'example', categoryId: category.id,
      tagNames: 'Vue,Nuxt,Vue', content: '## foo_bar\n\n## foo_bar',
      extraCovers: [{ url: 'https://blog.example.invalid/cover.jpg' }],
    }
    const { id } = await admin('/api/admin/posts', 'POST', { ...post, status: 'draft' })
    const editPath = `/api/admin/posts/${id}`
    const adminPost = await admin(editPath)
    assert.equal(adminPost.tags.length, 2)
    assert.equal(adminPost.extraCovers.length, 1)
    await admin(`/api/admin/categories/${category.id}`, 'DELETE', undefined, 409)

    async function checkHidden() {
      for (const suffix of ['', '/comments', '/export']) {
        await request('/api/posts/example' + suffix, 404)
      }
      assert.equal((await request('/api/posts')).total, 0)
      assert.doesNotMatch(await request('/rss.xml'), /\/posts\/example/)
    }
    await checkHidden()
    const published = { ...post, status: 'published' }
    await admin(editPath, 'PUT', { ...published, publishedAt: '2099-01-01T00:00:00Z' })
    await checkHidden()
    await admin(editPath, 'PUT', { ...published, publishedAt: '2025-01-01T00:00:00Z' })
    const detail = await request('/api/posts/example')
    assert.deepEqual(detail.toc.map(item => item.id), ['foo_bar', 'foo_bar-1'])
    assert.equal(detail.post.content, undefined)
    assert.equal((await request('/api/home')).showcase[0].slug, 'example')
    assert.match(await request('/posts/example'), /foo_bar-1/)
    await admin('/admin/posts/'+id)
    assert.ok((await admin('/api/admin/preview','POST',{content:post.content})).html.includes('foo_bar-1'))
    await request('/og/posts/example.png')
    await request('/og/default.png')
    assert.equal((await request('/api/search?q=回归')).posts[0].slug, 'example')
    assert.match(await request('/fragments/search?q=回归'),/\/posts\/example/)
    await request('/api/taxonomy')
    await request('/categories/dev')
    await request('/tags/vue')
    await request('/api/posts/example/comments')
    assert.ok((await request('/api/posts/example/export')).markdown.includes(post.content))
    for (const path of ['/sitemap.xml', '/rss.xml', '/feed.json', '/llms.txt']) {
      assert.ok((await request(path)).includes(settings.NUXT_PUBLIC_SITE_URL + '/posts/example'), path)
    }
    await admin(editPath + '/toggle', 'POST', { field: 'status' })
    await checkHidden()
  }

}

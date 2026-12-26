import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { devNull } from 'node:os'
import test from 'node:test'

import { withDatabase } from './postgres.mjs'
import { startApp } from './runtime.mjs'

const bin = process.env.TEST_PG_BIN
const skip = bin ? false : '设置 TEST_PG_BIN 指向 PostgreSQL bin 目录即可运行临时库测试'

async function login(request, settings) {
  const email = settings.ADMIN_EMAIL
  const code = '424242'
  execFileSync(process.execPath, ['--import', 'tsx', 'scripts/inject-test-code.ts', email, code], {
    windowsHide: true,
    env: { ...settings, DOTENV_CONFIG_PATH: devNull, SystemRoot: process.env.SystemRoot },
  })
  const { token } = await request('/api/auth/verify-code', 200, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, code }),
  })
  return (path, method = 'GET', body, status = 200) => request(path, status, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

test('临时 PostgreSQL 迁移及生产服务回归', { skip }, async t => {
  await withDatabase(bin, async settings => {
    // 此场景只通过进程环境配置，不创建 .env。
    const request = await startApp(t, settings, false)
    await t.test('空站返回 200，不存在的内容返回 404，参数错误保留 400', async () => {
      for (const path of ['/', '/posts', '/gallery', '/links', '/projects', '/videos']) {
        await request(path)
      }
      for (const path of ['/posts/missing', '/gallery/missing', '/tags/missing', '/categories/missing']) {
        await request(path, 404)
      }
      await request('/posts?page=-1', 400)
      assert.equal((await request('/api/home')).stats.posts, 0)
    })

    const admin = await login(request, settings)
    await t.test('后台和个人中心可以读取经过服务层的列表', async () => {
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
    })

    await t.test('草稿、定时发布、立即发布和撤回在详情、评论、导出及订阅中一致', async () => {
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
      await request('/posts/example')
      await request('/categories/dev')
      await request('/tags/vue')
      await request('/api/posts/example/comments')
      assert.ok((await request('/api/posts/example/export')).markdown.includes(post.content))
      for (const path of ['/sitemap.xml', '/rss.xml', '/feed.json', '/llms.txt']) {
        assert.ok((await request(path)).includes(settings.NUXT_PUBLIC_SITE_URL + '/posts/example'), path)
      }
      await admin(editPath + '/toggle', 'POST', { field: 'status' })
      await checkHidden()
    })
  })
})

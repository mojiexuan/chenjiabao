import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const find = (list, id) => list.find(item => item.id === id)

export async function testAdmin(admin, request) {
  const key = 'admin-' + randomUUID()
  const url = 'https://' + key + '.example.invalid'
  const api = (path, ...args) => admin('/api/admin/' + path, ...args)
  const create = async (kind, body) => {
    const result = await api(kind, 'POST', body)
    assert.equal(result.ok, true, kind)
    assert.ok(Number.isInteger(result.id) && result.id > 0, kind)
    return result.id
  }
  const save = async (path, body) => assert.equal((await api(path, 'PUT', body)).ok, true, path)
  const patch = async (path, body) => assert.equal((await api(path, 'PATCH', body)).ok, true, path)
  const remove = async path => assert.equal((await api(path, 'DELETE')).ok, true, path)

  // 同一条记录要在管理界面可读，公开界面仅显示通过审核、公开发布的内容。
  const publication = async (kind, id, visible) => {
    const row = find(await request('/api/' + kind), id)
    assert.equal(!!row, visible, kind + ' 对外可见状态')
    return row
  }
  const directory = async () => {
    const project = { name: key, url, year: 2026, repoUrl: url + '/repo', techStack: 'Rust，SQL、Rust', visible: false }
    const p = await create('projects', project)
    assert.equal(find(await api('projects'), p).techStack, 'Rust, SQL')
    await publication('projects', p, false)
    await save('projects/' + p, { ...project, visible: true, featured: true })
    assert.equal((await publication('projects', p, true)).featured, true)
    await api('projects/' + p, 'PUT', { ...project, year: 2101 }, 400)
    await remove('projects/' + p)
    await publication('projects', p, false)

    const video = { slug: key, title: key, videoUrl: url + '/clip.mp4', provider: 'self', duration: 10 }
    await api('videos', 'POST', { ...video, provider: 'other' }, 400)
    const v = await create('videos', video)
    await api('videos', 'POST', video, 409)
    assert.equal((await publication('videos', v, true)).duration, 10)
    await patch('videos/' + v, { visible: false })
    await publication('videos', v, false)
    await save('videos/' + v, { ...video, duration: 12, visible: true })
    assert.equal((await publication('videos', v, true)).duration, 12)
    await remove('videos/' + v)
    await publication('videos', v, false)

    const link = await create('links', { name: key, url })
    await publication('links', link, true)
    await api('links/' + link, 'PATCH', { status: 'invalid' }, 400)
    for (const status of ['pending', 'rejected', 'approved']) {
      await patch('links/' + link, { status })
      assert.equal(find(await api('links'), link).status, status)
      await publication('links', link, status === 'approved')
    }
    await remove('links/' + link)
    await api('links/' + link, 'PATCH', { status: 'pending' }, 404)

    const social = { label: key, platform: 'email', icon: 'lucide:mail', url: 'mailto:mail@example.invalid' }
    const s = await create('socials', social)
    assert.equal((await publication('socials', s, true)).url, social.url)
    await save('socials/' + s, { ...social, visible: false })
    await publication('socials', s, false)
    await remove('socials/' + s)
  }

  const extras = async () => {
    const event = { title: key, occurredAt: '2025-02-03T12:30:00+08:00' }
    const e = await create('timeline', event)
    await save('timeline/' + e, { ...event, description: '更新后的记录' })
    const row = await publication('timeline', e, true)
    assert.equal(Date.parse(row.occurredAt), Date.parse(event.occurredAt))
    assert.equal(row.description, '更新后的记录')
    await remove('timeline/' + e)
    await publication('timeline', e, false)

    const categoryId = await create('tool-categories', { name: key })
    await api('tool-categories', 'POST', { name: key }, 409)
    const tool = await create('tools', { name: '测试工具', categoryId })
    await save('tool-categories/' + categoryId, { name: key + '-edited', order: 3 })
    await save('tools/' + tool, { name: '编辑后的工具', categoryId, order: 4 })
    assert.equal(find((await api('toolbox')).tools, tool).order, 4)
    const group = await publication('toolbox', categoryId, true)
    assert.equal(group.name, key + '-edited')
    assert.equal(find(group.tools, tool).name, '编辑后的工具')
    await remove('tools/' + tool)
    await publication('toolbox', categoryId, false)
    await remove('tool-categories/' + categoryId)
  }

  const gallery = async () => {
    const media = await api('media?limit=200')
    const fixture = media.items.find(item => item.key === 'tests/admin-fixture.png')
    assert.ok(fixture, '缺少隔离测试的媒体记录')
    assert.equal(fixture.mimeType, 'image/png')
    await api('media?limit=201', 'GET', undefined, 400)
    await remove('media/' + fixture.id)
    assert.equal((await api('media')).total, media.total - 1)
    await api('media/' + fixture.id, 'DELETE', undefined, 404)

    const album = { slug: key, title: key }
    const a = await create('albums', album)
    const path = 'albums/' + a
    const preview = '/api/gallery/' + key
    const first = { url: url + '/a.jpg', width: 100, height: 150, caption: '首张', location: '成都' }
    const second = { url: url + '/b.jpg', width: 300, height: 200 }
    await api(path + '/photos', 'POST', { items: [first, { ...second, width: 0 }] }, 400)
    assert.equal((await api(path)).photos.length, 0)
    assert.equal((await api(path + '/photos', 'POST', { items: [first, second] })).added, 2)
    assert.equal(find((await request('/api/gallery')).albums, a).photoCount, 2)
    assert.deepEqual((await request(preview)).photos.map(p => p.url), [first.url, second.url])
    const photo = 'photos/' + (await api(path)).photos[0].id
    await patch(photo, { caption: '新说明' })
    const updated = (await request(preview)).photos[0]
    assert.equal(updated.caption, '新说明')
    assert.equal(updated.location, first.location)
    await remove(photo)
    await api(photo, 'PATCH', { location: '' }, 404)
    assert.equal((await api(path)).photos.length, 1)
    await save(path, { ...album, coverImage: second.url, visible: false })
    await request(preview, 404)
    assert.equal(find((await request('/api/gallery')).albums, a), undefined)
    await remove(path)
    await api(path, 'GET', undefined, 404)
  }

  const users = async () => {
    await request('/api/admin/users', 401)
    const admins = await api('users?search=admin%40example.invalid')
    const current = admins.items.find(item => item.email === 'admin@example.invalid')
    assert.equal(current.role, 'super_admin')
    await api('users/' + current.id, 'DELETE', undefined, 400)
    const page = await api('users?search=reader-&limit=1')
    const reader = page.items.find(item => /^reader-.*@example\.invalid$/.test(item.email))
    assert.equal(reader.role, 'user')
    const path = 'users/' + reader.id
    await api(path, 'PATCH', { name: ' ' }, 400)
    await patch(path, { name: key, role: 'super_admin' })
    const changed = find((await api('users?search=' + key)).items, reader.id)
    assert.equal(changed.name, key)
    assert.equal(changed.role, 'user')
    await patch(path, { name: reader.name })
  }

  const bulk = async (kind, action, ids) => {
    const result = await api('bulk/' + kind, 'POST', { action, ids })
    assert.equal(result.affected, ids.length)
  }
  const discussion = async postId => {
    const email = key + '@example.invalid'
    const path = '/api/posts/' + key + '/comments'
    const submit = body => ({
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-auth-mode': 'bearer' },
      body: JSON.stringify(body),
    })
    const comment = { postId, authorName: '测试访客', authorEmail: email, content: '留言 ' + key }
    await request('/api/comments', 400, submit({ ...comment, nickname: 'robot' }))
    await request('/api/comments', 200, submit(comment))
    assert.equal((await request(path)).items.length, 0)
    const queue = await api('comments?status=pending&search=' + encodeURIComponent(email))
    assert.equal(queue.total, 1)
    const root = queue.items[0]
    assert.equal(root.authorEmail, email)
    assert.equal(root.content, comment.content)
    await patch('comments/' + root.id, { status: 'approved' })
    const reply = { postId, parentId: root.id, content: '作者回复 ' + key }
    await api('comments/reply', 'POST', reply)
    const publicThread = await request(path)
    assert.equal(publicThread.totalRoots, 1)
    assert.equal(publicThread.items.length, 2)
    assert.ok(!JSON.stringify(publicThread).includes(email))
    const child = publicThread.items.find(item => item.parentId === root.id)
    assert.equal(child.isAuthor, true)
    assert.equal(child.content, reply.content)
    const ids = [root.id, child.id]
    for (const action of ['spam', 'pending', 'approve', 'delete']) {
      await bulk('comments', action, ids)
      assert.equal((await request(path)).items.length, action === 'approve' ? 2 : 0)
    }
    await api('comments/' + root.id, 'PATCH', { status: 'approved' }, 404)
    const repeated = await api('bulk/comments', 'POST', { action: 'delete', ids })
    assert.equal(repeated.affected, 0)
  }

  const posts = async () => {
    const category = { name: key, slug: key, color: '#998877' }
    const c = await create('categories', category)
    await save('categories/' + c, { ...category, color: '#334455' })
    assert.equal(find((await request('/api/taxonomy')).categories, c).color, '#334455')
    const tag = await create('tags', { name: key })
    await api('tags', 'POST', { name: key }, 409)
    const tagNames = key + '-tag'
    await save('tags/' + tag, { name: tagNames })
    const draft = { title: key, slug: key, content: '正文', status: 'draft', categoryId: c, tagNames }
    const first = await create('posts', draft)
    const second = await create('posts', { ...draft, slug: key + '-two' })
    const ids = [first, second]
    await api('bulk/posts', 'POST', { action: 'delete', ids: [] }, 400)
    await api('bulk/posts', 'POST', { action: 'unknown', ids }, 400)
    await bulk('posts', 'publish', ids)
    const duplicate = await api('bulk/posts', 'POST', { action: 'feature', ids: [first, first] })
    assert.equal(duplicate.affected, 1)
    await bulk('posts', 'feature', ids)
    const list = await api('posts?status=published&search=' + key)
    assert.equal(list.total, 2)
    assert.ok(list.items.every(item => item.featured))
    const taxonomy = await request('/api/taxonomy')
    assert.equal(taxonomy.tags.find(item => item.name === tagNames).postCount, 2)
    await discussion(first)
    await bulk('posts', 'unfeature', ids)
    await bulk('posts', 'draft', ids)
    await request('/api/posts/' + key, 404)
    assert.equal((await api('posts/' + first)).featured, false)
    await bulk('posts', 'delete', ids)
    assert.equal((await api('posts?search=' + key)).total, 0)
    await remove('tags/' + tag)
    await remove('categories/' + c)
    await api('tags/' + tag, 'DELETE', undefined, 404)
    await api('categories/' + c, 'DELETE', undefined, 404)
  }

  await directory()
  await extras()
  await gallery()
  await users()
  const before = await api('settings')
  const keys = ['siteName', 'notifyEmail', 'analyticsScript', 'commentsEnabled', 'commentsRequireApproval', 'linkApplyEnabled']
  const restore = Object.fromEntries(keys.map(k => [k, before[k]]))
  try {
    await api('settings', 'PUT', { siteUrl: 'javascript:void(0)' }, 400)
    await save('settings', {
      siteName: key, notifyEmail: '', analyticsScript: '<!-- test -->',
      commentsEnabled: true, commentsRequireApproval: true, linkApplyEnabled: false,
    })
    const publicSettings = await request('/api/settings')
    assert.equal(publicSettings.siteName, key)
    assert.equal(publicSettings.linkApplyEnabled, false)
    assert.ok(!('analyticsScript' in publicSettings || 'notifyEmail' in publicSettings))
    assert.equal((await api('settings')).analyticsScript, '<!-- test -->')
    await posts()
  } finally {
    await save('settings', restore)
  }
  assert.equal((await request('/api/settings')).siteName, before.siteName)
}

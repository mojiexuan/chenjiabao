import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:net'
import test from 'node:test'

import { config, host, startApp } from './runtime.mjs'

test('生产配置缺失时仍会拒绝启动', async t => {
  await assert.rejects(startApp(t, {
    ...config,
    DB_PASSWORD: randomBytes(16).toString('hex'),
    NUXT_SESSION_PASSWORD: randomBytes(32).toString('hex'),
    ADMIN_EMAIL: '',
  }), /ADMIN_EMAIL/)
})

test('只用 .env 启动，数据库断开时页面返回 500，不能伪装成 404 或空列表', async t => {
  // 立即断开所有连接，避免依赖某个固定端口恰好没有运行 PostgreSQL。
  const offline = createServer(socket => socket.destroy()).listen(0, host)
  await once(offline, 'listening')
  t.after(() => offline.close())
  const request = await startApp(t, {
    ...config,
    DB_PORT: offline.address().port,
    DB_PASSWORD: randomBytes(16).toString('hex'),
    NUXT_SESSION_PASSWORD: randomBytes(32).toString('hex'),
  })
  await request('/api/home', 500)
  for (const path of [
    '/', '/posts', '/posts/example', '/gallery', '/gallery/example',
    '/tags/example', '/categories/example', '/projects', '/videos', '/links',
  ]) {
    const html = await request(path, 500)
    assert.match(html, /页面加载失败/)
    assert.doesNotMatch(html, /ECONNRESET|ECONNREFUSED|Connection terminated/)
  }
})

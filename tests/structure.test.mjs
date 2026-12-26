import assert from 'node:assert/strict'
import test from 'node:test'
import { checkServerImports } from '../scripts/server-boundaries.mjs'

test('API 和站点路由不能跳过服务层访问数据', () => {
  for (const file of ['server/api/posts/index.get.ts', 'server/routes/rss.xml.get.ts']) {
    for (const source of [
      "import { getPosts } from '~~/server/modules/posts/posts.repository'",
      "export { getPosts } from '@@/server/modules/posts/posts.admin.repository.ts'",
      "const data = import('#server/modules/posts/posts.repository')",
      "import { db } from '~~/server/db'",
      "import { sql } from 'drizzle-orm'",
    ]) {
      assert.equal(checkServerImports(file, source).length, 1, source)
    }
    const source = "import { getPosts } from '~~/server/modules/posts/posts.service'"
    assert.deepEqual(checkServerImports(file, source), [])
  }
})

test('允许同域仓储和跨域服务，拦截跨域仓储', () => {
  const service = 'server/modules/home/home.service.ts'
  const source = `
    // import { getPosts } from '../posts/posts.repository'
    import { getHome } from './home.repository'
    import { getPosts } from '../posts/posts.service'
  `
  assert.deepEqual(checkServerImports(service, source), [])
  const crossDomain = "import { getPosts } from '../posts/posts.repository'"
  assert.equal(checkServerImports(service, crossDomain).length, 1)
  const controller = 'server/modules/home/home.controller.ts'
  assert.equal(checkServerImports(controller, source).length, 1)
})

import { drizzle } from 'drizzle-orm/node-postgres'
import pg from 'pg'

import { databaseUrl, isProduction } from '../utils/env'
import * as schema from './schema'

// pg 是 CJS 包，ESM 下只能默认导入再取属性
const globalForDb = globalThis as unknown as { pool?: pg.Pool }

function createPool() {
  return new pg.Pool({ connectionString: databaseUrl(), max: 10 })
}

// 开发环境热更新会重复执行模块，复用连接池避免连接数爆掉
const pool = globalForDb.pool ?? createPool()
if (!isProduction()) globalForDb.pool = pool

export const db = drizzle(pool, { schema })
export { schema }

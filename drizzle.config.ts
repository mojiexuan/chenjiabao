import 'dotenv/config'

import { defineConfig } from 'drizzle-kit'

import { databaseUrl } from './server/utils/env'

export default defineConfig({
  schema: './server/db/schema/index.ts',
  out: './server/db/migrations',
  dialect: 'postgresql',
  dbCredentials: {
    // 走统一入口：缺值时报「哪个变量、怎么补」，而不是 undefined 连接失败
    url: databaseUrl(),
  },
  verbose: true,
  strict: true,
})

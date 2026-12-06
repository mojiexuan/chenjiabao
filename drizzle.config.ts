import 'dotenv/config'

import { defineConfig } from 'drizzle-kit'

import { databaseUrl } from './server/utils/env'

export default defineConfig({
  schema: './server/db/schema/index.ts',
  out: './server/db/migrations',
  dialect: 'postgresql',
  dbCredentials: {
    url: databaseUrl(),
  },
  verbose: true,
  strict: true,
})

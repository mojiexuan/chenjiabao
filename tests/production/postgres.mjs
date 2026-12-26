import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import pg from 'pg'

import { config, freePort, host } from './runtime.mjs'

/** 始终初始化私有临时数据目录，绝不复用宿主机的 PostgreSQL 或 .env。 */
export async function withDatabase(bin, verify) {
  const cwd = await mkdtemp(join(tmpdir(), 'mjx-postgres-'))
  const password = randomBytes(20).toString('hex')
  const port = await freePort()
  const args = { cwd, windowsHide: true, timeout: 60_000 }
  // Windows 下后台 postgres 会继承管道，pg_ctl 就绪后父进程仍会一直等 EOF。
  const pgCtl = (...flags) => execFileSync(join(bin, 'pg_ctl'), ['-D', 'data', '-w', ...flags], {
    ...args, stdio: 'ignore',
  })
  let started = false
  try {
    await writeFile(join(cwd, 'password'), password, { mode: 0o600 })
    execFileSync(join(bin, 'initdb'), [
      '-D', 'data', '--locale=C', '--encoding=UTF8', '--username', config.DB_USER,
      '--auth=scram-sha-256', '--pwfile=password', '--no-sync',
    ], args)
    pgCtl('start', '-l', 'postgres.log', '-o', `-h ${host} -p ${port} -c unix_socket_directories=`)
    started = true
    const pool = new pg.Pool({
      host, port, password, user: config.DB_USER, database: config.DB_NAME,
    })
    try {
      await migrate(drizzle(pool), { migrationsFolder: 'server/db/migrations' })
      await verify({
        ...config,
        DB_PORT: String(port),
        DB_PASSWORD: password,
        NUXT_SESSION_PASSWORD: randomBytes(32).toString('hex'),
      })
    } finally {
      await pool.end()
    }
  } finally {
    if (started) pgCtl('stop', '-m', 'fast')
    await rm(cwd, { recursive: true, force: true, maxRetries: 3 })
  }
}

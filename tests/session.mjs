// Synthetic sessions exist only in tests/run.mjs's disposable PostgreSQL cluster.
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'

export async function session(pool, role = 'super_admin') {
  const token = randomBytes(32).toString('base64url')
  const hash = createHash('sha256').update(token).digest('hex')
  const result = await pool.query(
    "INSERT INTO sessions(user_id,token_hash,expires_at) SELECT id,$1,now()+interval '10 minutes' FROM users WHERE role=$2 ORDER BY id LIMIT 1",
    [hash, role],
  )
  assert.equal(result.rowCount, 1)
  return { token, remove: () => pool.query('DELETE FROM sessions WHERE token_hash=$1', [hash]) }
}

export async function formSession(base, user) {
  const initial = 'mjx_session=' + user.token
  const response = await fetch(base + '/api/auth/session', { headers: { cookie: initial } })
  assert.equal(response.status, 200)
  await response.text()
  const seed = response.headers.getSetCookie().find(v => v.includes('mjx_csrf='))
  const csrf = response.headers.get('x-csrf-token')
  assert.ok(seed && csrf)
  return { headers: { cookie: initial + '; ' + seed.split(';')[0] }, csrf }
}

// 仅供 tests/run.mjs 启动的本机隔离服务使用。所有测试邮箱均属于保留域名 .invalid。
import assert from 'node:assert/strict'
import { createHash, createHmac, randomInt, randomUUID } from 'node:crypto'

const cookiePair = (r, name) => {
  const header = r.headers.getSetCookie().find(v => v.startsWith(name + '='))
  assert.ok(header, '缺少 Cookie ' + name)
  assert.match(header, /;\s*HttpOnly/i)
  assert.match(header, /;\s*SameSite=Lax/i)
  return header.split(';')[0]
}
const csrf = r => {
  const token = r.headers.get('x-csrf-token')
  assert.match(token, /^[a-f0-9]{64}$/)
  return token
}
const form = (cookie, token, fields) => ({
  method: 'POST',
  headers: { cookie },
  body: new URLSearchParams({ ...fields, _csrf: token }),
})
const json = (headers, body, method = 'POST') => ({
  method,
  headers: { ...headers, 'content-type': 'application/json' },
  body: JSON.stringify(body),
})

export async function testAccount(base, settings, pool) {
  const admin = 'admin@example.invalid'
  assert.equal(settings.ADMIN_EMAIL, admin)
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(base).hostname))
  assert.ok(!settings.SMTP_HOST, '账号测试需要禁用 SMTP')
  const production = settings.NODE_ENV !== 'development'
  const stamp = randomUUID()
  const reader = 'reader-' + stamp.slice(0, 8) + '@example.invalid'
  const digest = s => createHmac('sha256', settings.NUXT_SESSION_PASSWORD).update(s).digest('hex')
  const request = async (path, expected = 200, options = {}) => {
    const r = await fetch(base + path, { redirect: 'manual', signal: AbortSignal.timeout(15000), ...options })
    assert.equal(r.status, expected, path + ' 预期 ' + expected + '，收到 ' + r.status)
    return r
  }

  // 用测试密钥生成可预期的数据库夹具，测试既不依赖服务端日志，也无须在产品内添加调试接口。
  const fixture = async (email, sent = false) => {
    const code = String(randomInt(0, 1000000)).padStart(6, '0')
    const hash = digest(email + ':' + code)
    if (sent) {
      const r = await pool.query(
        'UPDATE email_codes SET code_hash=$1 WHERE email=$2 AND consumed_at IS NULL AND expires_at>now()',
        [hash, email],
      )
      assert.equal(r.rowCount, 1)
    } else {
      await pool.query('UPDATE email_codes SET consumed_at=now() WHERE email=$1 AND consumed_at IS NULL', [email])
      await pool.query(
        "INSERT INTO email_codes (email,code_hash,expires_at) VALUES ($1,$2,now()+interval '10 minutes')",
        [email, hash],
      )
    }
    return code
  }

  await request('/api/me', 401)
  const signIn = await request('/login?from=%2Fme')
  const seed = cookiePair(signIn, production ? '__Host-mjx_csrf' : 'mjx_csrf')
  const guestToken = csrf(signIn)
  const loginHtml = await signIn.text()
  assert.match(loginHtml, /登录 \/ 注册/)
  assert.ok(loginHtml.includes(guestToken))
  await request('/login', 403, form(seed, '', { action: 'send', email: reader }))
  if (!production) {
    const send = form(seed, guestToken, { action: 'send', email: reader, from: '/me' })
    const page = await request('/login', 200, send)
    assert.match(await page.text(), /输入验证码/)
    await request('/login', 429, send)
  }

  const code = await fixture(reader, !production)
  const fields = { action: 'verify', email: reader, from: '/me', code }
  const wrong = code === '000000' ? '000001' : '000000'
  const error = await request('/login', 401, form(seed, guestToken, { ...fields, code: wrong }))
  assert.match(await error.text(), /验证码不对/)
  const logged = await request('/login', 303, form(seed, guestToken, fields))
  assert.equal(logged.headers.get('location'), '/me')
  const session = cookiePair(logged, 'mjx_session')
  if (production) assert.match(logged.headers.get('set-cookie'), /;\s*Secure/i)
  assert.match(session, /^mjx_session=[\w-]{43}$/)
  await request('/login', 401, form(seed, guestToken, fields))
  const cookie = seed + '; ' + session
  const browser = { headers: { cookie } }
  const profile = await request('/me', 200, browser)
  const token = csrf(profile)
  assert.notEqual(token, guestToken)
  const html = await profile.text()
  assert.ok(html.includes(reader))
  assert.match(html, /普通用户/)
  assert.ok(!html.includes(session.split('=')[1]))
  await request('/admin', 403, browser)
  const user = { cookie, 'x-csrf-token': token }
  const data = { name: '测试读者', bio: '个人简介 <img> & 文字', avatar: '' }
  await request('/api/me', 403, json({ cookie }, data, 'PUT'))
  await request('/api/me', 400, json(user, { ...data, avatar: 'javascript:void(0)' }, 'PUT'))
  await request('/me', 303, form(cookie, token, data))
  const saved = await (await request('/api/me', 200, browser)).json()
  assert.equal(saved.name, data.name)
  assert.equal(saved.bio, data.bio)
  assert.ok(!(await (await request('/me', 200, browser)).text()).includes(data.bio))

  // 同一个验证码只能由一个并发请求成功消费。浏览器响应中不会出现会话明文。
  const secondCode = await fixture(reader)
  const verifyPath = '/api/auth/verify-code'
  const loginAgain = () => fetch(base + verifyPath, json(
    { cookie: seed, 'x-csrf-token': guestToken }, { email: reader, code: secondCode },
  ))
  const responses = await Promise.all([loginAgain(), loginAgain()])
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 401])
  const second = responses.find(r => r.ok)
  assert.equal((await second.json()).token, undefined)
  const device = cookiePair(second, 'mjx_session')
  const devices = await (await request('/api/me/sessions', 200, browser)).json()
  assert.equal(devices.sessions.length, 2)
  const other = devices.sessions.find(d => !d.current)
  const sessions = await (await request('/me?tab=devices', 200, browser)).text()
  assert.match(sessions, /当前设备/)
  const path = '/api/me/sessions/' + other.id
  assert.ok(sessions.includes(path))
  await request(path, 303, form(cookie, token, {}))
  await request('/api/me', 401, { headers: { cookie: device } })

  const script = { 'x-auth-mode': 'bearer' }
  const blockedCode = await fixture(reader)
  const blocked = json(script, { email: reader, code: blockedCode })
  await pool.query('UPDATE email_codes SET attempts=5 WHERE email=$1 AND consumed_at IS NULL', [reader])
  const tooMany = await request(verifyPath, 401, blocked)
  assert.match((await tooMany.json()).message, /次数过多/)
  await pool.query(
    "UPDATE email_codes SET attempts=0,expires_at=now()-interval '1 second' WHERE email=$1 AND consumed_at IS NULL",
    [reader],
  )
  const expired = await request(verifyPath, 401, blocked)
  assert.match((await expired.json()).message, /已过期/)

  const adminCode = await fixture(admin)
  const adminResult = await request(verifyPath, 200, json(script, { email: admin, code: adminCode }))
  const result = await adminResult.json()
  assert.equal(result.user.role, 'super_admin')
  assert.match(result.token, /^[\w-]{43}$/)
  const hashed = createHash('sha256').update(result.token).digest('hex')
  const row = await pool.query('SELECT id FROM sessions WHERE token_hash=$1', [hashed])
  assert.equal(row.rowCount, 1)
  await request('/api/me/sessions/' + row.rows[0].id, 404, { method: 'DELETE', headers: user })
  const auth = { authorization: 'Bearer ' + result.token }
  await request('/api/me', 200, { headers: auth })
  if (!settings.ALIBABA_CLOUD_OSS_ENDPOINT) {
    const body = new FormData()
    body.set('file', new Blob(['未配置存储'], { type: 'image/png' }), 'test.png')
    await request('/api/me/avatar', 503, { method: 'POST', headers: user, body })
    await request('/api/admin/upload', 403, { method: 'POST', headers: user, body })
    await request('/api/admin/upload', 503, { method: 'POST', headers: auth, body })
  }

  const url = 'https://' + stamp + '.example.invalid'
  const post = await pool.query(
    "INSERT INTO posts(slug,title,content,status,published_at) VALUES ($1,'测试文章','正文','published',now()) RETURNING id",
    [stamp],
  )
  const postId = post.rows[0].id
  try {
    await request('/api/comments', 200, json(user, { postId, content: '测试公开评论' }))
    const history = await (await request('/me?tab=comments', 200, browser)).text()
    assert.match(history, /测试公开评论/)
    const comments = await pool.query('SELECT * FROM comments WHERE post_id=$1', [postId])
    assert.equal(comments.rowCount, 1)
    assert.equal(comments.rows[0].author_name, data.name)
    assert.equal(comments.rows[0].author_email_hash, digest(reader))
    assert.match(comments.rows[0].author_email, /^enc:v1:/)
    assert.equal(comments.rows[0].status, 'pending')
    const article = async () => (await request('/api/posts/'+stamp)).json()
    assert.equal((await article()).comments.total,0)
    await request('/api/comments', 200, json(auth, { postId, content: '作者评论' }))
    assert.equal((await article()).comments.total,1,'写入事件应立即让热缓存失效')
    const own = await pool.query('SELECT status FROM comments WHERE post_id=$1 AND is_author', [postId])
    assert.equal(own.rows[0].status, 'approved')
    await request('/api/links', 303, form(seed, guestToken, {
      name: '示例站点', url, description: '示例站点介绍', contactEmail: reader,
    }))
    const link = await pool.query('SELECT status FROM friend_links WHERE url=$1', [url])
    assert.equal(link.rows[0].status, 'pending')
  } finally {
    await pool.query('DELETE FROM friend_links WHERE url=$1', [url])
    await pool.query('DELETE FROM posts WHERE id=$1', [postId])
  }
  const out = await request('/api/auth/logout', 200, json(user, {}))
  assert.match(out.headers.get('set-cookie'), /Max-Age=0/)
  await request('/api/me', 401, browser)
  return result.token
}

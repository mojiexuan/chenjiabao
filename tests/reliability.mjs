// Isolated plugin_suite created by run.mjs. Faults here are intentionally
// introduced through SQL constraints, without test-only production switches.
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'

export async function testOutbox({pool, request, owner, restart, withReplica, submit, permission, created, parent}) {
  const query = async (sql, params) => (await pool.query(sql, params)).rows
  assert.equal((await query('SELECT current_database() AS name'))[0].name, 'plugin_suite')
  const send = (path, body, status = 200, method = 'POST') => request('/api/' + path, status, {
    method, headers:{authorization:'Bearer ' + owner.token, 'content-type':'application/json'},
    body:JSON.stringify(body),
  })
  const pending = () => query('SELECT payload, attempts, available_at IS NULL AS paused FROM plugin_event_outbox ORDER BY id')
  const ledger = async () => (await query('SELECT value::json AS data FROM site_settings WHERE key=$1', ['pluginEvents.' + permission.id]))[0].data
  const wait = async check => {
    const deadline = Date.now() + 7000
    do {
      if (await check()) return
      await sleep(50)
    } while (Date.now() < deadline)
    assert.fail('Timed out waiting for outbox')
  }
  assert.deepEqual(await pending(), [])
  const post = {title:'outbox', slug:'outbox', content:'private', status:'draft'}
  const reply = {postId:created.id, parentId:parent.id, content:'rollback-reply'}
  const link = {name:'rollback', url:'https://example.invalid/rollback', description:'rollback', contactEmail:'owner@example.invalid'}
  await query('ALTER TABLE plugin_event_outbox ADD CONSTRAINT reject_job CHECK (false) NOT VALID')
  try {
    await send('admin/posts', post, 500)
    await send('admin/comments/reply', reply, 500)
    await send('links', link, 500)
    assert.deepEqual(await query("SELECT id FROM posts WHERE slug='outbox' UNION ALL SELECT id FROM comments WHERE content='rollback-reply' UNION ALL SELECT id FROM friend_links WHERE name='rollback'"), [])
  } finally {
    await query('ALTER TABLE plugin_event_outbox DROP CONSTRAINT reject_job')
  }

  // A receipt failure after the guest returned must roll back the ack.
  // Pause one job deliberately so both replicas see the same backlog.
  await query("ALTER TABLE site_settings ADD CONSTRAINT reject_ack CHECK (key NOT LIKE 'pluginEvents.%') NOT VALID")
  let saved
  try {
    saved = await send('admin/posts', post)
    await wait(async () => (await pending())[0]?.attempts > 0)
    await query("UPDATE plugin_event_outbox SET available_at=now()+interval '1 hour'")
    await send('admin/comments/reply', {...reply, content:'private-new-reply'})
    await send('admin/bulk/posts', {ids:[saved.id], action:'feature'})
    await send('admin/bulk/posts', {ids:[2147483647], action:'feature'})
    const [inserted] = await query("SELECT id FROM comments WHERE content='private-new-reply'")
    assert.deepEqual((await pending()).map(row => row.payload), [
      {topic:'posts.changed', id:saved.id},
      {topic:'comments.created', postId:created.id, id:inserted.id, approved:true},
      {topic:'posts.changed'},
    ])
    assert.deepEqual((await ledger()).entries, [])
  } finally {
    await query('ALTER TABLE site_settings DROP CONSTRAINT reject_ack')
  }
  // A ledger missing the array must not turn the whole JSON column into
  // SQL NULL and acknowledge a job without actually persisting a receipt.
  const intact = await ledger()
  await query("UPDATE site_settings SET value=(value::jsonb-'entries')::text WHERE key=$1",['pluginEvents.'+permission.id])
  await query('UPDATE plugin_event_outbox SET available_at=now() WHERE id=(SELECT min(id) FROM plugin_event_outbox)')
  await wait(async () => (await pending())[0]?.attempts >= 2)
  await query("UPDATE plugin_event_outbox SET available_at=now()+interval '1 hour'")
  assert.equal((await pending()).length,3)
  assert.equal((await ledger()).epoch,intact.epoch)
  await query('UPDATE site_settings SET value=$1 WHERE key=$2',[JSON.stringify(intact),'pluginEvents.'+permission.id])
  await restart({})
  await withReplica(async () => {
    assert.equal((await pending()).length, 3)
    await query('UPDATE plugin_event_outbox SET available_at=now()')
    await send('admin/posts/' + saved.id, {...post, title:'updated'}, 200, 'PUT')
    await send('admin/posts/' + saved.id, undefined, 200, 'DELETE')
    await wait(async () => !(await pending()).length)
    assert.deepEqual((await ledger()).entries.map(row => row.topic),
      ['posts.changed', 'posts.changed', 'posts.changed', 'comments.created', 'posts.changed'])

    // Simulate the final retry of a malformed job, then revoke this epoch.
    const {epoch} = await ledger()
    await query("INSERT INTO plugin_event_outbox(plugin_id,epoch,payload,attempts) VALUES ($1,$2,'{}',7)", [permission.id, String(epoch)])
    await wait(async () => (await pending())[0]?.paused)
    assert.equal((await pending())[0].attempts, 8)
    await submit({...permission, grant_event_comments:'1'})
    assert.deepEqual(await pending(), [])
    assert.notEqual((await ledger()).epoch, epoch)
    assert.deepEqual((await ledger()).entries, [])
  })
  console.log('通过业务与事件原子提交、回执重试、重启恢复、双实例去重及授权失效测试')
}

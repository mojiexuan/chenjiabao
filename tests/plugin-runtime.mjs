// Runs only against tests/run.mjs's ephemeral plugin_suite database.
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { noteModule } from '../examples/plugins/build.mjs'
import { sample, variant } from './plugin-zip.mjs'

export async function testPluginRuntime({pool, request, restart, admin, upload, inspect, submit, withReplica}) {
  assert.equal((await pool.query('SELECT current_database() AS name')).rows[0].name, 'plugin_suite')
  const pulse = sample('site-pulse')
  const {id} = pulse.manifest
  const other = 'ext.sibling'
  const route = '/plugins/' + id + '/status'
  const api = '/api' + route
  const article = '/posts/center-post'
  const panel = '/admin/plugins/packages'
  const auth = {headers:admin.headers}
  const full = {grant_admin:'1',grant_storage:'1',grant_tasks:'1',grant_share:'1',grant_routes:'1',grant_components:'1'}
  const view = {grant_storage:'1',grant_routes:'1'}
  const get = async key => (await pool.query(
    'SELECT data::json AS data,next_run,note FROM plugin_runtime WHERE plugin_id=$1', [key],
  )).rows[0]
  const expectCount = async value => {
    const end = Date.now() + 10000
    while (Date.now() < end) {
      if ((await get(id))?.data?.count === value) return
      await sleep(100)
    }
    assert.fail('任务未完成 ' + JSON.stringify(await get(id)))
  }
  for (const patch of [
    {routes:['../admin']}, {routes:['a','a']}, {routes:['%61']}, {routes:[]}, {routes:null},
    {routes:['a','b','c','d','e']}, {intervalSeconds:59}, {intervalSeconds:86401},
    {intervalSeconds:null}, {slot:'none'}, {permissions:[]},
    {wasm:noteModule('{"text":"页面可以，接口不合法"}')},
    {slot:'none', permissions:['tasks.interval'], routes:undefined, wasm:noteModule('{"storage":{}}')},
  ]) await upload(variant(pulse, patch), 400)
  const install = await inspect(pulse.bytes, 'install')
  assert.equal(await get(id), undefined)
  await submit(install)
  await request(api, 404)
  await request(route, 404)
  assert.equal((await get(id)).next_run, null)
  assert.match(await request(article), /data-share=/)
  await submit({...await inspect(variant(pulse, {id:other}), 'install'), ...view})
  await submit({id, action:'permissions', ...full})
  await submit({id:other, action:'permissions', grant_share:'1'}, 400)
  await expectCount('1')
  assert.deepEqual(await request(api + '?secret=private', 200, auth), {count:'1'})
  assert.deepEqual(await request(api.replace(id,other)), {count:'0'})
  assert.deepEqual((await get(other)).data, {})
  // A missing required store is temporary unavailability, not an empty value
  // and not a missing route. The unrelated plugin remains available.
  await pool.query("UPDATE plugin_runtime SET epoch='0' WHERE plugin_id=$1",[other])
  await request(api.replace(id,other),503)
  assert.deepEqual(await request(api),{count:'1'})
  await submit({action:'restart',id:other})
  assert.deepEqual(await request(api.replace(id,other)),{count:'0'})
  await request(api.replace('status','missing'), 404)
  await request(api.replace('status','%73tatus'), 404)
  await request(api, 403, {method:'POST'})
  await request(api, 405, {method:'POST',headers:{'x-auth-mode':'bearer'}})
  assert.match(await request(route), /站点节拍 · 定时任务完成次数/)
  assert.match(await request(panel, 200, auth), /data-last-task.*已完成第 1 次定时任务/)
  assert.match(await request(panel + '/' + id, 200, auth), /data-component="metric"/)
  const replaced = await request(article)
  assert.doesNotMatch(replaced, /data-share=/)
  assert.match(replaced, /data-extension="ext.site-pulse"[^]*?data-component="metric"[^]*?>1<\/dd>/)
  assert.doesNotMatch((await request('/api'+article)).html, /站点节拍/)

  // Both hosts see a due row. A single transaction advances the clock and map.
  await withReplica(async replica => {
    assert.deepEqual(await (await fetch(replica + api)).json(), {count:'1'})
    await pool.query('UPDATE plugin_runtime SET next_run=now() WHERE plugin_id=$1', [id])
    await expectCount('2')
    assert.match(await request(article), /data-component="metric"[^]*?>2<\/dd>/)
    await sleep(3300)
    assert.deepEqual(await request(api), {count:'2'})
    assert.deepEqual(await (await fetch(replica + api)).json(), {count:'2'})
    assert.match(await request(article), /data-component="metric"[^]*?>2<\/dd>/)
    await submit({id, action:'permissions', ...view})
    assert.equal((await get(id)).next_run, null)
    assert.match(await request(article), /data-share=/)
  })
  await restart({})
  assert.deepEqual(await request(api), {count:'2'})
  await submit({id, action:'permissions', grant_routes:'1'})
  assert.deepEqual(await request(api), {count:'0'})
  const next = await inspect(variant(pulse,{version:'1.1.0'}), 'upgrade', ['grant_routes'])
  await submit({...next, ...view})
  assert.deepEqual(await request(api), {count:'2'})
  await submit({id, action:'disable'})
  await request(api, 404)
  await submit({id, action:'enable'})
  assert.deepEqual(await request(api), {count:'2'})
  for (const key of [id,other]) {
    await submit({id:key, action:'uninstall', confirm:'1'})
    assert.equal(await get(key), undefined)
  }
  await request(route, 404)
  console.log('通过插件页面与 JSON 接口授权、定时任务跨实例互斥、存储隔离、分享区恢复与卸载测试')
}

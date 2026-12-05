/**
 * 本地视觉验证：带 token cookie 截图，支持指定视口宽度。
 * /admin/** 是 ssr:false，Chrome CLI 的 --screenshot 带不了 cookie，
 * 只能走 CDP 先 Network.setCookie 再导航。
 *
 * 用法: node scripts/shot.mjs <token|-> <path> <out.png> [width] [height]
 * 前置: chrome --headless=new --remote-debugging-port=9222
 *
 * SHOT_EVAL=<js>  页面就绪后先执行一段脚本再截图（点按钮、填表单、切到某个状态），
 *                 支持 async，执行完再等 SHOT_EVAL_WAIT 毫秒（默认 1500）
 */
const [token, urlPath, out, widthArg, heightArg] = process.argv.slice(2)
const width = Number(widthArg ?? 1440)
const height = Number(heightArg ?? 1400)
const BASE = process.env.BASE ?? 'http://localhost:3100'

const { webSocketDebuggerUrl } = await (
  await fetch('http://127.0.0.1:9222/json/version')
).json()

const ws = new WebSocket(webSocketDebuggerUrl)
await new Promise((r) => (ws.onopen = r))

let id = 0
const waiters = new Map()
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data)
  if (msg.id && waiters.has(msg.id)) {
    waiters.get(msg.id)(msg)
    waiters.delete(msg.id)
  }
}

async function send(method, params = {}, sessionId) {
  const msgId = ++id
  const res = await new Promise((resolve) => {
    waiters.set(msgId, resolve)
    ws.send(JSON.stringify({ id: msgId, method, params, sessionId }))
  })
  if (res.error) console.error(`! ${method}`, JSON.stringify(res.error))
  if (process.env.SHOT_DEBUG) console.log(method, '->', JSON.stringify(res).slice(0, 180))
  return res
}

// 顺序要紧：Page.enable 必须在 Emulation 之前，
// 否则新会话会拿到空白页（实测：先覆盖 metrics 截出来全白）。
const { result: target } = await send('Target.createTarget', { url: 'about:blank' })
const { result: attached } = await send('Target.attachToTarget', {
  targetId: target.targetId,
  flatten: true,
})
const s = attached.sessionId

await send('Page.enable', {}, s)
await send('Network.enable', {}, s)
/*
 * 别在这里调 Network.setCacheDisabled —— 实测会让 Nuxt 的 SPA 彻底不启动
 * （标题和 body 都是空的，也没有任何 console 报错）。
 * 重建之后要看到新界面，改用「重启 Chrome + 新的 user-data-dir」清缓存。
 */

if (token && token !== '-') {
  await send(
    'Network.setCookie',
    { name: 'mjx_token', value: token, domain: 'localhost', path: '/', httpOnly: true },
    s,
  )
}

await send(
  'Emulation.setDeviceMetricsOverride',
  { width, height, deviceScaleFactor: 1, mobile: width < 768 },
  s,
)

// SHOT_DARK=1 截暗色：模拟系统偏好，主题脚本在没有 localStorage 记录时会跟随它
if (process.env.SHOT_DARK) {
  await send(
    'Emulation.setEmulatedMedia',
    { features: [{ name: 'prefers-color-scheme', value: 'dark' }] },
    s,
  )
}

await send('Page.navigate', { url: `${BASE}${urlPath}` }, s)

// 后台是 SPA，导航完成不等于数据到位。禁缓存后所有资源要重下，给足时间
await new Promise((r) => setTimeout(r, Number(process.env.SHOT_WAIT ?? 9000)))

if (process.env.SHOT_EVAL) {
  const r = await send(
    'Runtime.evaluate',
    { expression: `(async () => { ${process.env.SHOT_EVAL} })()`, awaitPromise: true, returnByValue: true },
    s,
  )
  if (r.result?.exceptionDetails) console.error('! SHOT_EVAL', r.result.exceptionDetails.exception?.description)
  await new Promise((r) => setTimeout(r, Number(process.env.SHOT_EVAL_WAIT ?? 1500)))
}

const probe = await send(
  'Runtime.evaluate',
  {
    expression:
      'JSON.stringify({url:location.href,title:document.title,text:document.body.innerText.slice(0,200)})',
    returnByValue: true,
  },
  s,
)
console.log('PROBE', probe.result?.result?.value)

const { result: shot } = await send('Page.captureScreenshot', { format: 'png' }, s)
const { writeFile } = await import('node:fs/promises')
await writeFile(out, Buffer.from(shot.data, 'base64'))
console.log(`saved ${out} (${width}×${height})`)

await send('Target.closeTarget', { targetId: target.targetId })
ws.close()
process.exit(0)

// One closed-loop HTTP/1.1 connection per virtual reader. Each worker keeps
// its agent across steps, avoiding a fresh set of ephemeral ports each time.
import { parentPort, workerData } from 'node:worker_threads'
import { Agent, get } from 'node:http'
import { createHistogram } from 'node:perf_hooks'
import { setTimeout as sleep } from 'node:timers/promises'

const { base, encoding, capacity, paths, counter } = workerData
const agent = new Agent({keepAlive:true, maxSockets:capacity, maxFreeSockets:capacity})
const headers = {'accept-encoding':encoding}

function read(path) {
  return new Promise(resolve => {
    let bytes = 0, active = false, done = false
    const sent = performance.now()
    function finish(error) {
      if (done) return
      done = true
      clearTimeout(timer)
      if (active) Atomics.sub(counter, 1, 1)
      resolve({error, bytes, us:Math.max(1, Math.round((performance.now() - sent) * 1000))})
    }
    const req = get(base + path, {agent, headers}, res => {
      res.on('data', chunk => {bytes += chunk.length})
      res.on('error', e => finish(e.code || 'response'))
      res.on('end', () => {
        if (res.statusCode !== 200) return finish('HTTP_' + res.statusCode)
        if (!res.complete || !bytes || !res.headers['x-csrf-token'] || !res.headers['content-security-policy']) return finish('incomplete')
        if ((res.headers['content-encoding'] || 'identity') !== encoding) return finish('encoding')
        finish()
      })
    })
    // Count outstanding requests only once the socket has connected.
    function connected() {
      if (done) return
      active = true
      const n = Atomics.add(counter, 1, 1) + 1
      let old = Atomics.load(counter, 2)
      while (old < n) {
        const seen = Atomics.compareExchange(counter, 2, old, n)
        if (old === seen) break
        old = seen
      }
    }
    req.on('socket', socket => socket.connecting ? socket.once('connect', connected) : connected())
    req.on('error', e => finish(e.code || 'request'))
    const timer = setTimeout(() => {
      finish('timeout')
      req.destroy()
    }, 15000)
  })
}

parentPort.on('message', async ({start, seconds, readers, offset}) => {
  const histogram = createHistogram()
  const errors = {}
  let bytes = 0
  await sleep(Math.max(0, start - performance.now()))
  await Promise.all(Array.from({length:readers}, async (_, i) => {
    let page = i + offset
    while (performance.now() < start + seconds * 1000 && !Atomics.load(counter, 0)) {
      const result = await read(paths[page++ % paths.length])
      if (result.error) {
        errors[result.error] = (errors[result.error] || 0) + 1
        // Avoid a busy retry loop when client ports or file handles run out.
        await sleep(20)
      } else {
        histogram.record(result.us)
        bytes += result.bytes
      }
    }
  }))
  parentPort.postMessage({histogram, errors, bytes, end:performance.now()})
})
parentPort.postMessage('ready')

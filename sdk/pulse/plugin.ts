import { Fields, Request, metric, text } from './sdk'

// The host supplies a fresh module on every invocation. Store only public data.
export function handle(request: Request): string {
  const count = request.stored('count', '0')
  if (request.kind == 'task') {
    if (!request.allows('storage.private')) return text('未授权存储，跳过计数')
    const next = (U64.parseInt(count) + 1).toString()
    return new Fields().set('count', next).save('已完成第 ' + next + ' 次定时任务')
  }
  if (request.kind == 'api') return new Fields().set('count', count).json()
  if (request.kind == 'event') return ''
  const label = '站点节拍 · 定时任务完成次数'
  return request.allows('ui.components') ? metric(label, count) : text(label + ' ' + count)
}

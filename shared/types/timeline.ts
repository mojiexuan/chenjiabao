/** 关于页时间线节点。occurredAt 由接口序列化为 ISO 字符串。 */
export type TimelineEntry = {
  id: number
  occurredAt: string
  title: string
  description: string
}

/** 文章目录项。服务端从 Markdown 抽，前端目录组件消费。 */
export type TocItem = {
  id: string
  text: string
  level: number
}

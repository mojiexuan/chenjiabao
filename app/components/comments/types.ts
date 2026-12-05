export type CommentFlat = {
  id: number
  parentId: number | null
  authorName: string
  authorWebsite: string | null
  content: string
  isAuthor: boolean
  createdAt: string
  emailHash: string
}

export type CommentNode = CommentFlat & {
  /** 只有第一层有 replies，第二层是叶子 */
  replies: CommentNode[]
  /** 被回复者的昵称。三层及更深的评论拉平到第二层后用它交代上下文 */
  replyToName?: string
}

/**
 * 扁平列表建成**最多两层**的结构。
 *
 * 为什么不无限嵌套：层级一深，每层缩进都在吃可读宽度，手机上第四层只剩十几个字符。
 * 所以第三层及更深的评论全部拉平到第二层，用「回复 @某人」交代它在回复谁 ——
 * 信息没丢，但版式不会失控。
 *
 * 孤儿节点（父级被删）提升为顶层，不然整条回复链会消失。
 */
export function buildCommentTree(flat: CommentFlat[]): CommentNode[] {
  const byId = new Map<number, CommentFlat>()
  flat.forEach((c) => byId.set(c.id, c))

  /** 沿 parentId 上溯找到所属的顶层评论 */
  function rootOf(c: CommentFlat): CommentFlat {
    let cur = c
    // 防御环形引用（理论上不该有，但一条脏数据能把页面挂掉）
    const seen = new Set<number>([cur.id])
    while (cur.parentId) {
      const parent = byId.get(cur.parentId)
      if (!parent || seen.has(parent.id)) break
      seen.add(parent.id)
      cur = parent
    }
    return cur
  }

  const roots = new Map<number, CommentNode>()
  const pending: { node: CommentNode; rootId: number }[] = []

  for (const c of flat) {
    if (!c.parentId || !byId.has(c.parentId)) {
      // 顶层，或父级已被删（孤儿提升为顶层）
      roots.set(c.id, { ...c, replies: [] })
      continue
    }

    const parent = byId.get(c.parentId)!
    const root = rootOf(c)
    pending.push({
      node: {
        ...c,
        replies: [],
        // 直接挂在顶层评论下的不用标「回复谁」，那是显然的
        replyToName: parent.id === root.id ? undefined : parent.authorName,
      },
      rootId: root.id,
    })
  }

  for (const { node, rootId } of pending) {
    const root = roots.get(rootId)
    // 顶层不在本页（分页边界）时，把它当独立顶层显示，别丢
    if (root) root.replies.push(node)
    else roots.set(node.id, node)
  }

  // 回复按时间正序，读起来是对话顺序
  roots.forEach((r) => r.replies.sort((a, b) => a.createdAt.localeCompare(b.createdAt)))

  return [...roots.values()]
}

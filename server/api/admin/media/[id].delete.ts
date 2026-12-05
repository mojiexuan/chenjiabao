export default defineEventHandler(async (event) => {
  requireAdmin(event)

  const id = requireIdParam(event, 'id')

  const row = await getMediaRecord(id)
  if (!row) throw createError({ statusCode: 404, statusMessage: '文件不存在' })

  // 存储删失败也要清掉记录，避免列表里留死链
  try {
    await deleteObject(row.key)
  } catch (err) {
    console.error('[media] 删除对象失败:', err)
  }

  await deleteMediaRecord(id)
  return { ok: true }
})

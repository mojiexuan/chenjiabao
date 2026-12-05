import { deleteComment } from '~~/server/modules/comments/comments.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)

  const id = requireIdParam(event, 'id')

  await deleteComment(id)
  return { ok: true }
})

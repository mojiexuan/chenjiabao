import { deleteMedia } from '~~/server/modules/media/media.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)

  const id = requireIdParam(event, 'id')

  if (!(await deleteMedia(id))) {
    throw createError({ statusCode: 404, statusMessage: '文件不存在' })
  }

  return { ok: true }
})

import { updateProject } from '~~/server/modules/projects/projects.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const id = requireIdParam(event, 'id')
  const input = await validateBody(event, projectInputSchema)
  if (!(await updateProject(id, input))) {
    throw createError({ statusCode: 404, statusMessage: '项目不存在' })
  }
  await invalidateProjectPages()
  return { ok: true }
})

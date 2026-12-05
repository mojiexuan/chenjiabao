import { createProject } from '~~/server/modules/projects/projects.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const input = await validateBody(event, projectInputSchema)
  const id = await createProject(input)
  await invalidateProjectPages()
  return { ok: true, id }
})

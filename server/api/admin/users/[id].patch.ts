import { z } from 'zod'

import { renameUser } from '~~/server/modules/users/users.service'

const schema = z.object({ name: z.string().trim().min(1).max(100) })

export default defineEventHandler(async (event) => {
  requireAdmin(event)

  const id = requireIdParam(event, 'id')

  const { name } = await validateBody(event, schema)

  const updated = await renameUser(id, name)
  if (!updated) {
    throw createError({ statusCode: 404, statusMessage: '用户不存在' })
  }
  return { ok: true, user: updated }
})

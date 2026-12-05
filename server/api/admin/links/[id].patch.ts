import { z } from 'zod'

const schema = z.object({ status: z.enum(['pending', 'approved', 'rejected']) })

export default defineEventHandler(async (event) => {
  requireAdmin(event)

  const id = requireIdParam(event, 'id')

  const { status } = await validateBody(event, schema)
  await setFriendLinkStatus(id, status)
  return { ok: true, status }
})

import { getAdminToolbox } from '~~/server/modules/toolbox/toolbox.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  return getAdminToolbox()
})

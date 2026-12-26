import { listAdminAlbums } from '~~/server/modules/media/media.service'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  return listAdminAlbums()
})

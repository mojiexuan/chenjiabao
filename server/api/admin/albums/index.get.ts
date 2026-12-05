import { getAdminAlbums } from '~~/server/modules/media/media.repository'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  return getAdminAlbums()
})

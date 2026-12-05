export default defineEventHandler(async () => {
  const [albums, photos] = await Promise.all([getAlbums(), getAllPhotos(48)])
  return { albums, photos }
})

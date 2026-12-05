export default defineEventHandler(async () => {
  const [categories, tags] = await Promise.all([getCategoriesWithCount(), getTagsWithCount()])
  return { categories, tags }
})

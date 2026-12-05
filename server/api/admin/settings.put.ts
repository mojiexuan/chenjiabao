export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const patch = await validateBody(event, settingsInputSchema)

  await saveSettings(patch)
  return { ok: true }
})

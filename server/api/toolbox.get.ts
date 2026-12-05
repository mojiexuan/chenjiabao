import { getToolbox } from '~~/server/modules/toolbox/toolbox.service'

export default defineEventHandler(() => {
  return getToolbox()
})

import type { z } from 'zod'

import type { profileInputSchema } from '#shared/schemas/account'

export type AccountProfileInput = z.infer<typeof profileInputSchema>

/** 设备列表的库行：tokenHash 只在 service 里比对，不下发。 */
export type AccountSessionRow = {
  id: number
  tokenHash: string
  userAgent: string | null
  lastSeenAt: Date
  expiresAt: Date
  createdAt: Date
}

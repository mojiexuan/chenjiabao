import type { SessionUser } from '#shared/types/user'

import { http, request } from './client'

export const SESSION_PATH = '/api/auth/session'
export const LOGOUT_PATH = '/api/auth/logout'
export const SEND_CODE_PATH = '/api/auth/send-code'
export const VERIFY_CODE_PATH = '/api/auth/verify-code'

export type SendCodeResult = { ok: true; message: string; expiresInMinutes: number }
export type VerifyCodeResult = {
  ok: true
  created: boolean
  token: string
  expiresAt: string
  user: SessionUser
  message: string
}

export const authApi = {
  session: (headers?: Record<string, string>) =>
    request<{ user: SessionUser | null }>(SESSION_PATH, { headers }),
  logout: () => http.post<{ ok: true }>(LOGOUT_PATH),
  sendCode: (email: string) => http.post<SendCodeResult>(SEND_CODE_PATH, { email }),
  verifyCode: (email: string, code: string) =>
    http.post<VerifyCodeResult>(VERIFY_CODE_PATH, { email, code }),
}

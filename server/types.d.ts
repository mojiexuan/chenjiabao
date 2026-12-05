import type { SessionUser } from './utils/auth-token'

declare module 'h3' {
  interface H3EventContext {
    /** 由 server/middleware/01.auth.ts 在请求入口写入，未登录为 null */
    user: SessionUser | null
  }
}

export {}

import nodemailer, { type Transporter } from 'nodemailer'

import { logError } from './logger'

let transporter: Transporter | null = null
let initialized = false

export function mailReady(): boolean {
  return mailConfig() !== null
}

function getTransporter(): Transporter | null {
  if (initialized) return transporter
  initialized = true
  if (!mailReady()) return null

  const c = mailConfig()!
  transporter = nodemailer.createTransport({
    host: c.host,
    port: c.port,
    // 465 走隐式 TLS，587 走 STARTTLS
    secure: c.port === 465,
    auth: { user: c.user, pass: c.pass },
  })
  return transporter
}

/** 通知类邮件失败不该影响主流程，只记日志 */
export async function sendMail(opts: { to: string; subject: string; html: string }) {
  const t = getTransporter()
  if (!t) return
  try {
    const c = mailConfig()!
    await t.sendMail({ from: c.user, ...opts })
  } catch (err) {
    logError('mail', '发送失败', err)
  }
}

/** 验证码邮件必须确认送达，失败要让用户知道 */
export async function sendMailStrict(opts: { to: string; subject: string; html: string }) {
  const t = getTransporter()
  if (!t) {
    throw createError({ statusCode: 503, statusMessage: '邮件服务未配置，无法发送验证码' })
  }
  try {
    await t.sendMail({ from: mailConfig()!.user, ...opts })
  } catch (err) {
    logError('mail', '验证码发送失败', err)
    throw createError({ statusCode: 502, statusMessage: '验证码发送失败，请稍后重试' })
  }
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** 验证码邮件，配色跟站点设计令牌一致 */
export function codeTemplate(params: { code: string; siteName: string; minutes: number }) {
  return `
<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif;max-width:480px;margin:0 auto;padding:32px 24px;background:#FAF9F5;color:#191919">
  <p style="margin:0 0 24px;font-size:15px;color:#6C6C6C">${escapeHtml(params.siteName)} 登录验证码</p>

  <div style="padding:24px;background:#fff;border:1px solid #E5E2D9;border-radius:12px;text-align:center">
    <div style="font-size:36px;font-weight:600;letter-spacing:10px;color:#D97757;font-family:ui-monospace,SFMono-Regular,Consolas,monospace">
      ${params.code}
    </div>
    <p style="margin:16px 0 0;font-size:13px;color:#9A968C">
      ${params.minutes} 分钟内有效，最多可尝试 5 次
    </p>
  </div>

  <p style="margin:24px 0 0;font-size:13px;line-height:1.7;color:#6C6C6C">
    在登录页输入这个验证码即可。如果你没有请求登录，忽略这封邮件就好，账号不会有任何变化。
  </p>
  <p style="margin:16px 0 0;font-size:12px;color:#9A968C">
    这封邮件由系统自动发送，请不要回复。
  </p>
</div>`
}

export function commentNotifyTemplate(params: {
  postTitle: string
  postUrl: string
  authorName: string
  content: string
}) {
  return `
<div style="font-family:system-ui,sans-serif;max-width:520px;line-height:1.7">
  <p style="color:#6c6c6c;font-size:13px">《${escapeHtml(params.postTitle)}》有新评论</p>
  <p><strong>${escapeHtml(params.authorName)}</strong> 写道：</p>
  <blockquote style="margin:12px 0;padding:12px 16px;background:#f0eee6;border-left:3px solid #d97757;border-radius:6px">
    ${escapeHtml(params.content).replace(/\n/g, '<br>')}
  </blockquote>
  <p><a href="${params.postUrl}" style="color:#d97757">去看看 →</a></p>
</div>`
}

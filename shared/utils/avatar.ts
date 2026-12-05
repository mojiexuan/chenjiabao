/**
 * 生成式头像的六个底色，具体色值在 app/assets/css/main.css 的 :root 里。
 *
 * 组件里只引用变量、不写十六进制色值 —— 主题切换和统一调色都只改一处。
 * 顺序固定：同一个哈希值永远落到同一个颜色，头像才有身份感。
 */
export const AVATAR_TONES = [
  'var(--avatar-1)',
  'var(--avatar-2)',
  'var(--avatar-3)',
  'var(--avatar-4)',
  'var(--avatar-5)',
  'var(--avatar-6)',
] as const

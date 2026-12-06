/** 给一段 HTML 里的每个 <script> 补 nonce，已带 nonce 的不重复加。 */
export function addCspNonce(html: string, nonce: string): string {
  if (!nonce) return html
  return html.replace(/<script(?![^>]*\bnonce=)/gi, `<script nonce="${nonce}"`)
}

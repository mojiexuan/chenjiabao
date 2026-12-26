// 页面由服务端渲染。保留原生表单提交以支持无脚本的登录与资料保存。
function login(form) {
  const submit = form.querySelector('button[type=submit]')
  const code = form.elements.namedItem('code')
  let busy = false
  const ready = () => {
    submit.disabled = busy || (!!code && code.value.length !== 6)
  }
  const pending = flag => {
    busy = flag
    form.querySelector('[data-idle]').className = flag ? 'hidden' : 'contents'
    form.querySelector('[data-busy]').className = flag ? 'contents' : 'hidden'
    ready()
  }
  form.addEventListener('submit', e => {
    if (busy) return e.preventDefault()
    pending(true)
  })
  window.addEventListener('pageshow', () => pending(false))
  if (!code) return

  // 只保留一个真实输入框，兼容粘贴、自动填充和读屏软件。
  const otp = code.closest('.otp')
  const cells = otp.querySelectorAll('.otp-cells > span')
  const render = () => {
    code.value = code.value.replace(/\D/g, '').slice(0, cells.length)
    cells.forEach((cell, i) => {
      const digit = code.value[i] || ''
      if (cell.textContent !== digit) cell.textContent = digit
      cell.classList.toggle('active', i === code.value.length)
    })
    ready()
  }
  const onEdit = () => {
    code.setAttribute('aria-invalid', 'false')
    const alert = form.querySelector('[role="alert"]')
    if (alert) alert.hidden = true
    render()
    if (!busy && code.value.length === cells.length) form.requestSubmit()
  }
  code.addEventListener('input', onEdit)
  code.addEventListener('paste', e => {
    const text = e.clipboardData?.getData('text')
    if (!text) return
    e.preventDefault()
    const digits = text.replace(/\D/g, '')
    if (digits.length >= cells.length) code.value = digits
    else code.setRangeText(digits, code.selectionStart, code.selectionEnd, 'end')
    onEdit()
  })
  code.addEventListener('click', () => code.setSelectionRange(code.value.length, code.value.length))
  otp.setAttribute('data-enhanced', '')
  render()

  const resend = document.querySelector('[data-resend]')
  if (!resend) return
  const seconds = Number(resend.dataset.resend)
  let until = Date.now() + seconds * 1000
  try {
    // 校验失败后服务端返回新表单，恢复之前的倒计时。浏览器不保存邮箱或验证码。
    if (seconds) sessionStorage.setItem('otp-retry', String(until))
    else until = Math.min(Number(sessionStorage.getItem('otp-retry')), Date.now() + 60000)
  } catch { /* 禁用存储时仍由服务端限制重发频率。 */ }
  const update = () => {
    const left = Math.ceil((until - Date.now()) / 1000)
    resend.disabled = left > 0
    resend.textContent = left > 0 ? left + ' 秒后可重发' : '重新发送'
    if (left > 0) window.setTimeout(update, 1000)
  }
  update()
}

function profile(form) {
  const submit = form.querySelector('button[type=submit]')
  const dirty = form.querySelector('[data-dirty]')
  const saving = form.querySelector('[data-save]')
  const saved = form.querySelector('[data-saved]')
  const avatar = form.elements.namedItem('avatar')
  const preview = form.querySelector('[data-avatar]')
  const fallback = form.querySelector('[data-initial]')
  const file = form.querySelector('[data-avatar-file]')
  const remove = form.querySelector('[data-remove]')
  const fields = [avatar, form.elements.namedItem('name'), form.elements.namedItem('bio')]
  const initial = fields.map(f => f.value.trim())
  const update = () => {
    form.querySelector('[data-camera]').hidden = file.disabled
    form.querySelector('[data-uploading]').hidden = !file.disabled
    const changed = fields.some((f, i) => f.value.trim() !== initial[i])
    dirty.hidden = !changed
    if (saved) saved.hidden = changed
    submit.disabled = !changed || file.disabled || !fields[1].value.trim()
  }
  const showAvatar = url => {
    avatar.value = url
    if (url) preview.src = url
    else preview.removeAttribute('src')
    preview.hidden = remove.hidden = !url
    fallback.hidden = !!url
    update()
  }
  preview.addEventListener('error', () => {
    preview.hidden = true
    fallback.hidden = false
  })
  remove.addEventListener('click', () => showAvatar(''))
  file.addEventListener('change', async () => {
    const photo = file.files[0]
    if (!photo) return
    file.value = ''
    if (photo.size > 2 * 1024 * 1024) return window.toast('头像不能超过 2MB', 'error')
    const body = new FormData()
    body.set('file', photo)
    file.disabled = remove.disabled = true
    update()
    try {
      const data = await window.api('/api/me/avatar', { method: 'POST', body })
      showAvatar(data.url)
      window.toast('头像已上传，保存资料后生效')
    } catch (error) {
      window.toast(error.message || '上传失败，请稍后重试', 'error')
    } finally {
      file.disabled = remove.disabled = false
      update()
    }
  })
  form.addEventListener('input', update)
  form.addEventListener('submit', e => {
    if (submit.disabled) return e.preventDefault()
    submit.disabled = true
    saving.textContent = '保存中…'
  })
  window.addEventListener('pageshow', () => {
    saving.textContent = '保存资料'
    update()
  })
  if (saved) history.replaceState(history.state, '', '/me')
  update()
}

const loginForm = document.querySelector('[data-login]')
const profileForm = document.querySelector('[data-profile]')
if (loginForm) login(loginForm)
if (profileForm) profile(profileForm)

import { setupEditor } from './admin-editor.js'

const $ = (selector, root = document) => root.querySelector(selector)
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)]
const shell = $('#admin-shell')
const sidebar = $('#admin-sidebar')
const bulk = $('[data-bulk-bar]')
const all = $('[data-select-all]')
const post = $('#post-form')
const settings = $('#settings')
const api = (path, method, body) => window.api('/api/admin/' + path, { method, body })
const fail = err => window.toast(err.message || '操作失败，请稍后重试', 'error')
const editor = post && setupEditor(post, api, upload, fail)

try {
  sidebar.toggleAttribute('data-compact', localStorage.getItem('admin:collapsed') === '1')
  const notice = sessionStorage.getItem('admin:notice')
  if (notice) {
    sessionStorage.removeItem('admin:notice')
    window.toast(notice)
  }
} catch {}

function showCurrentSection() {
  const link = $('#admin-sidebar nav a[aria-current="page"]')
  if (!link) return
  const group = link.closest('nav > div')
  const target = group.offsetHeight <= link.closest('nav').clientHeight ? group : link
  target.scrollIntoView({ block: 'nearest', container: 'nearest' })
}
showCurrentSection()

function refresh(message, redirect) {
  if (message) {
    try { sessionStorage.setItem('admin:notice', message) } catch {}
  }
  if (redirect) location.assign(redirect)
  else location.reload()
}

function drawer(open) {
  $('[data-close-drawer]').hidden = !open
  sidebar.classList.toggle('hidden', !open)
  $('[data-open-drawer]').setAttribute('aria-expanded', String(open))
  document.body.classList.toggle('adm-drawer-open', open)
  if (open) showCurrentSection()
}

function reveal(id) {
  const panel = document.getElementById(id)
  panel.hidden = !panel.hidden
  if (!panel.hidden) $('input:not([type=hidden]),textarea', panel)?.focus()
}

function dataFor(form) {
  const data = {}
  for (const input of form.elements) {
    if (!input.name || input.tagName === 'BUTTON') continue
    let value = input.value
    if (input.type === 'checkbox') value = input.checked
    if (input.type === 'number' || input.name.endsWith('Id')) value = value === '' ? null : Number(value)
    // The server formats all editor timestamps in China Standard Time.
    if (input.type === 'datetime-local') value = value ? new Date(value + '+08:00').toISOString() : null
    data[input.name] = value
  }
  if (form === post) editor.prepare(data)
  return data
}

async function save(form, submitter) {
  if (form.dataset.busy) return
  if ($('[data-upload]:disabled', form)) throw new Error('请等待上传完成')
  form.dataset.busy = '1'
  if (submitter) submitter.disabled = true
  try {
    if (form.id === 'settings') addKeyword()
    const body = dataFor(form)
    const result = await api(form.dataset.api, form.dataset.method || 'POST', body)
    if (form === post) {
      editor.saved()
      if (result.id) return refresh('已创建', '/admin/posts/' + result.id)
      form.elements.slug.value = result.slug
      editor.syncStatus()
      window.toast('已保存')
    } else if (form === settings) {
      snapshot = JSON.stringify(body)
      settingsState()
      window.toast('已保存')
    } else if (form.hasAttribute('data-autosave')) {
      window.toast('已保存')
    } else {
      refresh('已保存', form.dataset.redirect?.replace('{id}', result.id))
    }
  } finally {
    delete form.dataset.busy
    if (submitter) submitter.disabled = false
    if (form === settings) settingsState()
  }
}

shell.addEventListener('submit', event => {
  if (!event.target.matches('form[data-api]')) return
  event.preventDefault()
  save(event.target, event.submitter).catch(fail)
})

async function upload(file) {
  const data = new FormData()
  data.append('file', file)
  if (file.type.startsWith('image/')) {
    const img = new Image()
    img.src = URL.createObjectURL(file)
    try {
      await img.decode()
      data.append('width', img.naturalWidth)
      data.append('height', img.naturalHeight)
    } finally { URL.revokeObjectURL(img.src) }
  }
  return api('upload', 'POST', data)
}

function picture(input, url) {
  const box = input.closest('[data-picture]')
  const preview = $('img', box)
  preview.parentElement.hidden = !url
  $('label', box).hidden = !!url
  $('input[type=url]', box).value = url
  if (url) preview.src = url
  else preview.removeAttribute('src')
}

async function pick(input) {
  const kind = input.dataset.upload
  const files = [...input.files]
  input.value = ''
  if (!files.length) return
  if (kind.startsWith('albums/') && files.length > 60) throw new Error('每次最多上传 60 张照片')
  if (kind === 'cover' && files.length > editor.room()) throw new Error('最多添加 8 张封面')
  const label = input.closest('label')
  const progress = label && $('[data-progress]', label)
  const title = progress?.textContent
  const items = []
  input.disabled = true
  label?.setAttribute('aria-busy', 'true')
  try {
    for (const file of files) {
      if (progress) progress.textContent = '上传中 ' + (items.length + 1) + '/' + files.length
      const saved = await upload(file)
      items.push(saved)
      if (kind === 'picture') {
        picture(input, saved.url)
        if (settings) settingsState()
      }
      if (kind === 'cover') editor.addCover(saved)
      if (kind === 'markdown') editor.insertImage(saved.url, file.name)
    }
    if (kind.startsWith('albums/')) {
      await api(kind, 'POST', { items })
      refresh('已添加 ' + items.length + ' 张照片')
    } else if (kind === 'media') refresh('上传成功')
  } finally {
    if (progress) progress.textContent = kind === 'cover' && editor.room() < 8 ? '再加一张' : title
    label?.removeAttribute('aria-busy')
    input.disabled = false
  }
}

function videoFields(form) {
  const provider = form.elements.provider.value
  const input = form.elements.videoUrl
  input.placeholder = { bilibili: 'BV1xx411c7mD 或完整链接', youtube: 'https://youtu.be/xxxxxxxxxxx', self: 'https://cdn.example.com/video.mp4' }[provider]
  input.previousElementSibling.textContent = provider === 'self' ? '视频文件地址 *' : '视频链接或 ID *'
}
const video = $('select[name=provider]')
if (video) videoFields(video.form)

let snapshot = settings && JSON.stringify(dataFor(settings))
function settingsState() {
  const dirty = JSON.stringify(dataFor(settings)) !== snapshot
  $('[data-reset-settings]').hidden = !dirty
  $('button[form=settings]').disabled = !dirty || !!settings.dataset.busy
  $('[data-add-keyword]').disabled = !$('[data-keyword-input]').value.trim()
}
if (settings) {
  settings.addEventListener('input', settingsState)
  window.addEventListener('beforeunload', event => {
    if (JSON.stringify(dataFor(settings)) !== snapshot) {
      event.preventDefault()
      event.returnValue = true
    }
  })
}
function resetSettings() {
  const original = JSON.parse(snapshot)
  for (const el of settings.elements) {
    if (!el.name) continue
    if (el.type === 'checkbox') el.checked = original[el.name]
    else el.value = original[el.name]
  }
  if (settings.elements.commentsEnabled) {
    settings.elements.commentsRequireApproval.disabled = !settings.elements.commentsEnabled.checked
  }
  picture(settings.elements.defaultOgImage, original.defaultOgImage)
  $$('[data-keyword]').forEach(item => item.remove())
  $('[data-keyword-input]').value = original.siteKeywords
  addKeyword()
  settings.elements.siteKeywords.value = original.siteKeywords
  settingsState()
}
function addKeyword() {
  const input = $('[data-keyword-input]')
  const list = input.parentElement
  const value = list.querySelector('input[name=siteKeywords]')
  const values = new Set($$('[data-keyword] span', list).map(span => span.textContent))
  for (const word of input.value.split(/[,，]/).map(v => v.trim()).filter(Boolean)) {
    if (values.has(word)) continue
    if (word.length > 40) throw new Error('单个关键词最多 40 个字符')
    if ([...values, word].join(', ').length > 300) throw new Error('关键词总长度最多 300 个字符')
    const chip = $('template', list).content.firstElementChild.cloneNode(true)
    $('span', chip).textContent = word
    values.add(word)
    input.before(chip)
  }
  input.value = ''
  value.value = [...values].join(', ')
  settingsState()
}

const selected = () => $$('[data-select]:checked').map(box => Number(box.dataset.select))
function selectPage(checked) {
  const boxes = $$('[data-select]')
  if (checked !== undefined) boxes.forEach(box => { box.checked = checked })
  const count = selected().length
  all.checked = count === boxes.length
  all.indeterminate = count > 0 && !all.checked
  bulk.hidden = !count
  $('[data-count]', bulk).textContent = count
}

shell.addEventListener('change', event => {
  const target = event.target
  if (target.matches('[data-upload]')) pick(target).catch(fail)
  if (target.matches('[data-picture] input[type=url]') && target.validity.valid) picture(target, target.value.trim())
  if (target === video) videoFields(target.form)
  if (target === all) selectPage(target.checked)
  if (target.matches('[data-select]')) selectPage()
  if (target.name === 'commentsEnabled') target.form.elements.commentsRequireApproval.disabled = !target.checked
  if (target.form?.hasAttribute('data-autosave')) {
    // Only patch the field that changed, so simultaneous caption/location writes cannot overwrite one another.
    api(target.form.dataset.api, 'PATCH', { [target.name]: target.value })
      .then(() => window.toast('已保存')).catch(fail)
  }
})

function confirmDelete(button) {
  if (button.hasAttribute('data-armed')) return true
  const title = button.title || '删除'
  const text = button.lastChild.nodeType === Node.TEXT_NODE ? button.lastChild : null
  const original = text?.textContent
  button.setAttribute('data-armed', '')
  button.setAttribute('aria-label', '再点一次确认删除')
  button.title = '再点一次确认删除'
  if (text) text.textContent = '再点一次确认删除'
  setTimeout(() => {
    button.removeAttribute('data-armed')
    button.title = title
    button.setAttribute('aria-label', title)
    if (text) text.textContent = original
  }, 4000)
  return false
}

async function act(button) {
  const d = button.dataset
  if ('openDrawer' in d) return drawer(true)
  if ('closeDrawer' in d) return drawer(false)
  if ('collapse' in d) {
    const compact = sidebar.toggleAttribute('data-compact')
    try { localStorage.setItem('admin:collapsed', compact ? '1' : '0') } catch {}
    return
  }
  if (d.reveal) return reveal(d.reveal)
  if ('resetSettings' in d) return resetSettings()
  if ('clearPicture' in d) {
    picture(button, '')
    if (settings) settingsState()
    return
  }
  if ('keyword' in d) button.remove()
  if ('addKeyword' in d || 'keyword' in d) return addKeyword()
  if ('copy' in d) {
    try { await navigator.clipboard.writeText(d.copy); window.toast('地址已复制') }
    catch { window.prompt('请手动复制地址', d.copy) }
    return
  }
  if (d.bulk === 'cancel') return selectPage(false)
  if (!(d.bulk || d.delete || d.toggle || d.status || d.visibility)) return
  if ((d.delete || d.bulk === 'delete') && !confirmDelete(button)) return
  button.disabled = true
  try {
    if (d.bulk) await api('bulk/' + bulk.dataset.bulkBar, 'POST', { ids: selected(), action: d.bulk })
    if (d.delete) await api(d.delete, 'DELETE')
    if (d.toggle) await api('posts/' + d.id + '/toggle', 'POST', { field: d.toggle })
    if (d.status) await api(d.record, 'PATCH', { status: d.status })
    if (d.visibility) await api('videos/' + d.id, 'PATCH', { visible: d.visibility === 'true' })
    refresh(d.delete ? '已删除' : '已更新', d.redirect)
  } finally { button.disabled = false }
}

document.addEventListener('click', event => {
  const button = event.target.closest('button,[data-close-drawer]')
  if (button && shell.contains(button)) act(button).catch(fail)
})

document.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    drawer(false)
    const form = event.target.closest('form[id^="tag-"],form[id^="user-"],form[id^="reply-"]')
    if (form) form.hidden = true
  }
  if (event.isComposing) return
  if (event.key === 'Enter' && event.target.matches('[data-keyword-input]')) {
    event.preventDefault()
    try { addKeyword() } catch (err) { fail(err) }
  }
  if ((post || $('#settings')) && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault()
    ;(post || $('#settings')).requestSubmit()
  }
})

const search = $('input[type=search][name=search]', shell)
if (search) {
  let timer
  search.addEventListener('input', event => {
    clearTimeout(timer)
    if (event.isComposing || search.value === search.defaultValue) return
    timer = setTimeout(() => {
      const query = new URLSearchParams(new FormData(search.form))
      try { sessionStorage.setItem('admin:search', location.pathname) } catch {}
      location.replace('?' + query)
    }, 450)
  })
  try {
    if (sessionStorage.getItem('admin:search') === location.pathname) {
      sessionStorage.removeItem('admin:search')
      search.focus()
      search.setSelectionRange(search.value.length, search.value.length)
    }
  } catch {}
}

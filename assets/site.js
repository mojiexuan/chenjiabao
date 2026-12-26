// Public enhancements. HTML, links, fields and list items come from Rust.
const doc = document
const $ = selector => doc.querySelector(selector)
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const overlay = $('#command')
const mobile = $('#mobile-nav')
const user = $('#user-menu')

function showDialog(id) {
  const dialog = doc.getElementById(id)
  if (!dialog?.matches('dialog.site-dialog')) return
  if (mobile) mobile.open = false
  if (user) user.open = false
  dialog.showModal()
  dialog.querySelector('input')?.focus()
}

doc.addEventListener('click', e => {
  if (user?.open && !user.contains(e.target)) user.open = false
  if (mobile?.open && e.target.closest('[data-close-mobile], #mobile-nav a')) mobile.open = false
  const trigger = e.target.closest('[data-open="command"], [data-open="post-toc"]')
  if (trigger) {
    e.preventDefault()
    showDialog(trigger.dataset.open)
  }
  const dialog = e.target.closest('dialog.site-dialog')
  if (!dialog) return
  if (e.target.closest('[data-close], a, [data-switch-theme]') || dialog === e.target) {
    if (e.target.closest('[data-switch-theme]')) window.toggleTheme()
    dialog.close()
  }
})
doc.addEventListener('keydown', e => {
  if (e.isComposing) return
  if (e.key === 'Escape' && !doc.querySelector('dialog[open]')) {
    if (mobile) mobile.open = false
    if (user) user.open = false
  }
  if (!overlay) return
  const slash = e.key === '/' && !e.target.closest('input,textarea,select,[contenteditable]')
  if (slash || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) {
    e.preventDefault()
    if (overlay.open) overlay.close()
    else showDialog('command')
  }
})

async function getMarkup(path, signal) {
  const res = await fetch(path, { signal, headers: { Accept: 'text/html' }, mode: 'same-origin' })
  if (!res.ok || !res.headers.get('content-type')?.includes('text/html')) throw new Error()
  return res.text()
}

function palette() {
  const input = overlay.querySelector('input')
  const list = $('#cmdk-list')
  const initial = list.cloneNode(true)
  let timer, request
  function select(next, scroll) {
    list.querySelector('[aria-selected=true]')?.setAttribute('aria-selected', 'false')
    input.setAttribute('aria-activedescendant', next?.id || '')
    next?.setAttribute('aria-selected', 'true')
    if (scroll) next?.scrollIntoView({ block: 'nearest' })
  }
  function search() {
    clearTimeout(timer)
    request?.abort()
    const q = input.value.trim()
    if (!q) {
      list.replaceChildren(...initial.cloneNode(true).children)
      select(list.querySelector('[role=option]'))
      list.scrollTop = 0
      return
    }
    request = new AbortController()
    const { signal } = request
    timer = setTimeout(async () => {
      try {
        const args = new URLSearchParams({ q, from: location.pathname })
        const result = await getMarkup('/fragments/search?' + args, signal)
        if (signal.aborted) return
        list.innerHTML = result
        list.scrollTop = 0
        select(list.querySelector('[role=option]'))
      } catch {
        if (!signal.aborted) list.textContent = '搜索失败，请稍后再试'
      }
    }, 220)
  }
  overlay.addEventListener('close', () => { input.value = ''; search() })
  input.addEventListener('input', e => { if (!e.isComposing) search() })
  input.addEventListener('compositionend', search)
  input.addEventListener('keydown', e => {
    if (e.isComposing || !['ArrowUp','ArrowDown','Enter'].includes(e.key)) return
    e.preventDefault()
    const options = [...list.querySelectorAll('[role=option]')]
    if (!options.length) return
    const selected = options.findIndex(item => item.ariaSelected === 'true')
    if (e.key === 'Enter') return options[Math.max(0,selected)].click()
    select(options[(selected + (e.key === 'ArrowUp' ? -1 : 1) + options.length) % options.length], true)
  })
  list.addEventListener('pointermove', e => {
    const option = e.target.closest('[role=option]')
    if (option && option.ariaSelected !== 'true') select(option)
  })
}

function navigation() {
  const header = $('#site-header')
  const marker = $('#shortcut')
  if (marker && /Mac|iPhone|iPad/i.test(navigator.platform)) marker.textContent = '⌘ K'
  const scroll = () => header.toggleAttribute('data-scrolled', scrollY > 8)
  scroll()
  addEventListener('scroll', scroll, { passive: true })
  mobile.addEventListener('toggle', () => {
    if (mobile.open) $('[data-close-mobile]').focus()
    else mobile.querySelector('summary').focus({ preventScroll: true })
  })
  mobile.addEventListener('keydown', e => {
    if (e.key !== 'Tab' || !mobile.open) return
    const controls = mobile.querySelectorAll('button,a')
    const first = controls[0], last = controls[controls.length-1]
    if (e.shiftKey && e.target === first) { e.preventDefault(); last.focus() }
    if (!e.shiftKey && e.target === last) { e.preventDefault(); first.focus() }
  })
  matchMedia('(min-width: 64rem)').addEventListener('change', () => { mobile.open = false })
  doc.addEventListener('error', e => {
    if (e.target.matches?.('[data-cover-img]')) e.target.hidden = true
  }, true)
  doc.addEventListener('load', e => {
    if (e.target.matches?.('[data-cover-img]')) e.target.removeAttribute('data-loading')
  }, true)
  for (const img of doc.querySelectorAll('[data-cover-img]')) {
    if (img.complete && !img.naturalWidth) img.hidden = true
    else if (!img.complete) img.setAttribute('data-loading', '')
  }
}

function filters() {
  let timer, pending
  async function search(input) {
    const url = new URL(location.pathname, location.origin)
    if (input.value.trim()) url.searchParams.set('q', input.value.trim())
    pending = new AbortController()
    const { signal } = pending
    try {
      const page = await getMarkup(url,signal)
      if (signal.aborted) return
      const next = new DOMParser().parseFromString(page, 'text/html')
      const catalog = next.querySelector('#post-catalog')
      if (!catalog) return
      const focused = doc.activeElement === input
      const position = input.selectionStart
      $('#post-catalog').replaceWith(catalog)
      $('#main header').replaceWith(next.querySelector('#main header'))
      doc.title = next.title
      history.replaceState(null, '', url)
      if (focused) {
        const field = $('#search')
        field.focus({ preventScroll: true })
        field.setSelectionRange(position,position)
      }
    } catch {
      if (!signal.aborted) window.toast('搜索失败，请稍后再试','error')
    }
  }
  function queue(e) {
    if (!e.target.matches('#post-filter input')) return
    clearTimeout(timer)
    pending?.abort()
    if (!e.isComposing) timer = setTimeout(() => search(e.target), 420)
  }
  doc.addEventListener('input', queue)
  doc.addEventListener('compositionend', queue)
  doc.addEventListener('click', e => {
    if (!e.target.closest('[data-clear-search]')) return
    const input = $('#search')
    input.value = ''
    input.focus()
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

function application(form) {
  $('#apply-open').addEventListener('click', () => requestAnimationFrame(() => form.elements.namedItem('name').focus()))
  form.addEventListener('submit', async e => {
    e.preventDefault()
    const button = form.querySelector('button[type=submit]')
    if (button.disabled) return
    button.disabled = true
    try {
      const body = Object.fromEntries(new FormData(form))
      const res = await window.api('/api/links', { method: 'POST', body })
      window.toast(res.message || '申请已提交')
      form.reset()
      location.hash = 'apply-open'
    } catch (err) { window.toast(err.message,'error') }
    finally { button.disabled = false }
  })
}

if (overlay) palette()
if ($('#site-header')) {
  navigation()
  if (!reduced.matches) import('./site-motion.js')
  if ($('#post-filter')) filters()
  if ($('#apply-link')) application($('#apply-link'))
  if ($('#post-hero')) import('./site-article.js')
  if ($('#lightbox') || $('[data-play]')) import('./site-media.js')
}

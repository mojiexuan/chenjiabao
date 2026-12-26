const doc = document
const $ = selector => doc.querySelector(selector)
const all = selector => [...doc.querySelectorAll(selector)]
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const post = $('#post-content')
const page = $('#post')
const header = $('#site-header')

function readingProgress() {
  const bars = all('[data-read-progress]')
  const labels = all('[data-read-percent]')
  const top = $('[data-top]')
  const crumb = $('#post-crumb')
  const context = $('#post-context')
  $('#site-brand').after(context)
  const nav = all('[data-toc]')
  const headings = all('#post-content h2[id],#post-content h3[id]')
  let last = '', frame = 0, positions = []
  function measure() {
    positions = headings.map(el => el.getBoundingClientRect().top+scrollY)
    schedule()
  }
  function update() {
    frame = 0
    const hasContext = crumb.getBoundingClientRect().bottom <= header.offsetHeight
    const rect = post.getBoundingClientRect()
    const value = Math.min(1, Math.max(0, (innerHeight*.6-rect.top) / Math.max(rect.height,1)))
    const percent = Math.round(value*100)
    let index = 0
    while (index + 1 < positions.length && positions[index+1] < scrollY + innerHeight*.25) index++
    const active = headings[index]?.id
    if (last !== active) {
      for (const link of nav) {
        if (decodeURIComponent(link.hash.slice(1)) === active) link.setAttribute('aria-current','location')
        else link.removeAttribute('aria-current')
      }
      last = active
    }
    top.hidden = scrollY <= 800
    context.hidden = !hasContext
    header.toggleAttribute('data-context',hasContext)
    for (const el of bars) el.style.transform = 'scaleX(' + value + ')'
    for (const el of labels) el.textContent = String(percent).padStart(2,'0') + '%'
    $('#reading-bar').setAttribute('aria-valuenow',percent)
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(update)
  }
  measure()
  addEventListener('scroll',schedule,{ passive: true })
  addEventListener('resize',measure)
  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(measure)
    observer.observe(post)
    observer.observe($('#post-hero'))
  }
  top.addEventListener('click', () => scrollTo({ top: 0, behavior: reduced.matches ? 'instant' : 'smooth' }))
}

function carousel() {
  const covers = all('[data-cover]')
  if (covers.length < 2) return
  const options = all('[data-cover-index]')
  let active = 0
  function show(i) {
    covers[active].style.opacity = '0'
    options[active].setAttribute('aria-current','false')
    active = i
    covers[active].style.opacity = '1'
    options[active].setAttribute('aria-current','true')
  }
  options.forEach((btn,i) => btn.addEventListener('click', () => show(i)))
  setInterval(() => {
    if (!doc.hidden && !reduced.matches && $('#post-hero').getBoundingClientRect().bottom > 0) show((active+1)%covers.length)
  },6000)
}

async function copy(text) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text)
  const target = doc.createElement('textarea')
  target.style.cssText = 'position:fixed;opacity:0'
  target.value = text
  doc.body.append(target)
  target.select()
  try {
    if (!doc.execCommand('copy')) throw new Error()
  } finally { target.remove() }
}

function sharing() {
  const url = $('[data-share]').dataset.share
  const share = $('[data-native-share]')
  if (navigator.share) {
    share.hidden = false
    share.addEventListener('click', () => navigator.share({title: $('#post-hero h1').textContent, url}).catch(() => {}))
  }
  let exported
  page.addEventListener('click', async e => {
    const button = e.target.closest('[data-copy]')
    if (!button || button.disabled) return
    const kind = button.dataset.copy
    button.disabled = true
    try {
      if (kind === 'code' || kind === 'link') {
        await copy(kind === 'code' ? button.closest('pre').querySelector('code').textContent : url)
        button.setAttribute('data-copied', '')
        const original = button.getAttribute('aria-label')
        button.setAttribute('aria-label', '已复制')
        setTimeout(() => {
          button.removeAttribute('data-copied')
          button.setAttribute('aria-label', original)
        }, 1800)
        if (kind === 'link') window.toast('链接已复制')
      } else {
        exported ||= await window.api($('[data-export]').dataset.export)
        await copy(exported[kind])
        window.toast(kind === 'markdown' ? 'Markdown 已复制' : 'LLM 文本已复制')
      }
    } catch { window.toast('复制失败，请稍后重试','error') }
    finally { button.disabled = false }
  })
}

function replies() {
  const form = $('#comment-form')
  if (!form) return
  const content = form.elements.namedItem('content')
  const original = content.placeholder
  let current
  $('#comments').addEventListener('click', e => {
    const trigger = e.target.closest('[data-reply]')
    if (!trigger && !e.target.closest('[data-cancel-reply]')) return
    const next = trigger === current ? null : trigger
    if (current) {
      current.setAttribute('aria-expanded','false')
      current.querySelector('span').textContent = '回复'
    }
    current = next
    const name = next?.dataset.name || ''
    form.elements.namedItem('parentId').value = next?.dataset.reply || ''
    $('[data-reply-bar]').hidden = !next
    $('[data-recipient]').textContent = '@' + name
    content.placeholder = next ? '回复 ' + name + '…' : original
    if (next) {
      next.setAttribute('aria-expanded','true')
      next.querySelector('span').textContent = '收起'
      next.closest('li').querySelector('[data-reply-slot]').append(form)
      content.focus()
    } else $('#comment-box').append(form)
  })
  form.addEventListener('submit', async e => {
    e.preventDefault()
    const button = form.querySelector('button[type=submit]')
    if (button.disabled) return
    button.disabled = true
    try {
      const body = Object.fromEntries(new FormData(form))
      body.postId = Number(body.postId)
      body.parentId = Number(body.parentId) || null
      const res = await window.api('/api/comments',{method:'POST',body})
      form.reset()
      window.toast(res.message || '提交成功')
      await refreshComments()
    } catch (err) { window.toast(err.message,'error') }
    finally { button.disabled = false }
  })
}

// A complete, server-rendered comment section keeps approval, permissions and thread layout authoritative.
let observer
async function refreshComments() {
  try {
    const res = await fetch(location.pathname, { mode: 'same-origin' })
    const comments = new DOMParser().parseFromString(await res.text(),'text/html').querySelector('#comments')
    if (!res.ok || !comments) throw new Error()
    observer?.disconnect()
    $('#comments').replaceWith(comments)
    history.replaceState(null,'',location.pathname + '#comments')
    comments.scrollIntoView({ block: 'start' })
    replies()
    observeNext()
  } catch { location.assign(location.pathname + '?commentsPage=1#comments') }
}

async function more(link) {
  if (link.hasAttribute('aria-busy')) return
  link.setAttribute('aria-busy','true')
  const row = link.closest('[data-next-comments]')
  observer?.unobserve(row)
  try {
    const res = await fetch(link.dataset.fragment, { mode: 'same-origin' })
    if (!res.ok || !res.headers.get('content-type')?.includes('text/html')) throw new Error()
    const batch = doc.createElement('template')
    batch.innerHTML = await res.text()
    if (!link.isConnected) return
    for (const item of batch.content.querySelectorAll('li[id]')) {
      if (doc.getElementById(item.id)) item.remove()
    }
    row.replaceWith(batch.content)
    observeNext()
  } catch {
    window.toast('加载更多评论失败', 'error')
    link.removeAttribute('aria-busy')
  }
}

function observeNext() {
  const row = $('[data-next-comments]')
  if (!row || !('IntersectionObserver' in window)) return
  observer ||= new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (target.isConnected && isIntersecting) more(target.querySelector('a'))
    }
  }, { rootMargin: '0px 0px 300px 0px' })
  observer.observe(row)
}

page.addEventListener('click', e => {
  const link = e.target.closest('[data-next-comments] a')
  if (link) {
    e.preventDefault()
    more(link)
  }
})
readingProgress()
carousel()
sharing()
replies()
observeNext()

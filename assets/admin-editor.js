const $ = (selector, root = document) => root.querySelector(selector)
const commands = {
  bold: ['**', '**', '粗体'], italic: ['*', '*', '斜体'],
  H2: ['## '], H3: ['### '], quote: ['> '], code: ['\x60', '\x60', 'code'],
  'code-xml': ['\n\x60\x60\x60\n', '\n\x60\x60\x60\n'],
  list: ['- '], 'list-ordered': ['1. '], 'list-checks': ['- [ ] '],
  link: ['[', '](https://)', '链接'],
  table: ['\n| 列 1 | 列 2 |\n| --- | --- |\n|   |   |\n'],
  minus: ['\n\n---\n\n']
}

function coverManager(form, fail) {
  const box = $('[data-covers]', form)
  const cards = $('ul', box)
  const input = $('[data-cover-url]', box)
  const room = () => 8 - cards.children.length
  const covers = () => [...cards.children].map(card => ({
    url: $('[data-url]', card).textContent,
    width: Number(card.dataset.width) || null,
    height: Number(card.dataset.height) || null
  }))

  function update() {
    $('[data-count]', box).textContent = cards.children.length
    $('[data-add-controls]', box).hidden = room() <= 0
    $('[data-progress]', box).textContent = cards.children.length ? '再加一张' : '点击上传，可多选'
    Array.from(cards.children).forEach((card, i) => {
      $('[data-banner]', card).textContent = '横幅 ' + String(i).padStart(2, '0')
      $('[data-move=up]', card).disabled = !i
      $('[data-move=down]', card).disabled = i === cards.children.length - 1
    })
  }

  function addCover({ url, width, height }) {
    if (!/^https?:\/\//i.test(url)) throw new Error('请输入有效的图片地址')
    if (covers().some(item => item.url === url)) throw new Error('这张已经加过了')
    if (room() <= 0) throw new Error('最多添加 8 张封面')
    const card = $('template', box).content.firstElementChild.cloneNode(true)
    $('[data-url]', card).textContent = url
    $('img', card).src = url
    card.dataset.width = width || 0
    card.dataset.height = height || 0
    cards.append(card)
    update()
  }

  function addUrl() {
    if (!input.value.trim() || !input.reportValidity()) return
    try {
      addCover({ url: input.value.trim() })
      input.value = ''
    } catch (err) { fail(err) }
  }
  $('[data-add-cover]', box).addEventListener('click', addUrl)
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault()
      addUrl()
    }
  })
  cards.addEventListener('click', event => {
    const button = event.target.closest('button[data-move]')
    if (!button) return
    const card = button.closest('li')
    switch (button.dataset.move) {
      case 'first': cards.prepend(card); break
      case 'up': card.previousElementSibling?.before(card); break
      case 'down': card.nextElementSibling?.after(card); break
      case 'remove': card.remove(); break
    }
    update()
  })
  update()
  return { room, addCover, covers }
}

export function setupEditor(form, api, upload, fail) {
  const { title, slug, content } = form.elements
  const panel = $('[data-markdown]', form)
  const preview = $('[data-preview]', form)
  const slugButton = $('[data-slug]', form)
  const draft = form.dataset.method === 'POST'
  const { room, addCover, covers } = coverManager(form, fail)
  let view, previewTimer, previewRequest, draftTimer, savedText = null
  if (draft && !content.value) {
    try { content.value = localStorage.getItem('draft:post') || '' } catch {}
  }
  import('../ui/editor.js').then(({createEditor}) => {
    view = createEditor(content)
  }).catch(() => window.toast('编辑器加载失败，可以继续用纯文本编辑', 'error'))

  function updateSlug() {
    slugButton.hidden = !title.value.trim() || !!slug.value
  }
  title.addEventListener('input', updateSlug)
  slug.addEventListener('input', updateSlug)
  slugButton.addEventListener('click', async () => {
    const value = title.value
    try {
      const res = await api('slug', 'POST', { title: value })
      if (title.value === value && !slug.value) slug.value = res.slug
      updateSlug()
    } catch (err) { fail(err) }
  })
  updateSlug()

  function insert(prefix, suffix = '', fallback = '') {
    if (view) return view.insert(prefix, suffix, fallback)
    const chosen = content.value.slice(content.selectionStart, content.selectionEnd) || fallback
    content.setRangeText(prefix + chosen + suffix, content.selectionStart, content.selectionEnd, 'end')
    content.focus()
    content.dispatchEvent(new Event('input'))
  }

  function insertImage(url, name) {
    const alt = name.replace(/\.\w+$/, '').replace(/[\[\]\r\n]/g, '')
    insert('![' + alt + '](' + url.replace(/\)/g, '%29') + ')\n')
  }

  async function renderPreview() {
    if (preview.hidden) return
    previewRequest?.abort()
    const controller = new AbortController()
    previewRequest = controller
    preview.setAttribute('aria-busy', 'true')
    try {
      const data = await window.api('/api/admin/preview', {
        method: 'POST', body: {content: content.value}, signal: controller.signal
      })
      // Only the server's sanitized Markdown renderer supplies HTML.
      if (!controller.signal.aborted) preview.innerHTML = data.html
    } catch (err) {
      if (!controller.signal.aborted) preview.textContent = '预览渲染失败'
    } finally {
      if (previewRequest === controller) preview.removeAttribute('aria-busy')
    }
  }

  function storeDraft() {
    if (draft && content.value !== savedText) {
      try { localStorage.setItem('draft:post', content.value) } catch {}
    }
  }

  function count() {
    const count = content.value.match(/[一-龥]|\w+/g)?.length || 0
    $('[data-word-count]', panel).textContent = count.toLocaleString() + ' 字'
  }

  count()
  content.addEventListener('input', () => {
    count()
    clearTimeout(draftTimer)
    clearTimeout(previewTimer)
    if (draft) draftTimer = setTimeout(storeDraft, 2000)
    if (!preview.hidden) previewTimer = setTimeout(renderPreview, 400)
  })
  window.addEventListener('pagehide', storeDraft)
  panel.addEventListener('click', event => {
    const button = event.target.closest('[data-cmd]')
    if (!button) return
    const cmd = button.dataset.cmd
    if (cmd === 'image') $('[data-upload=markdown]', panel).click()
    if (cmd === 'eye') {
      preview.hidden = !preview.hidden
      preview.parentElement.classList.toggle('grid-cols-1', preview.hidden)
      preview.parentElement.classList.toggle('md:grid-cols-2', !preview.hidden)
      button.setAttribute('aria-pressed', String(!preview.hidden))
      if (preview.hidden) previewRequest?.abort()
      else renderPreview()
    }
    if (commands[cmd]) insert(...commands[cmd])
  })
  function handleImages(event) {
    const transfer = event.dataTransfer || event.clipboardData
    const images = [...transfer.files].filter(file => file.type.startsWith('image/'))
    if (!images.length) return
    event.preventDefault()
    event.stopPropagation()
    for (const file of images) {
      upload(file).then(({url}) => insertImage(url, file.name)).catch(fail)
    }
  }
  panel.addEventListener('dragover', event => {
    if (event.dataTransfer.types.includes('Files')) event.preventDefault()
  })
  panel.addEventListener('drop', handleImages, true)
  panel.addEventListener('paste', handleImages, true)

  return {
    room, addCover, insertImage,
    prepare(data) {
      if (!content.value.trim()) throw new Error('正文不能为空')
      const [primary, ...extra] = covers()
      data.coverImage = primary?.url || ''
      data.extraCovers = extra
    },
    saved() {
      if (!draft) return
      savedText = content.value
      clearTimeout(draftTimer)
      try { localStorage.removeItem('draft:post') } catch {}
    },
    syncStatus() {
      updateSlug()
      const link = $('aside a[target=_blank]', form)
      if (link) {
        link.hidden = form.elements.status.value !== 'published'
        link.href = '/posts/' + encodeURIComponent(slug.value)
      }
    }
  }
}

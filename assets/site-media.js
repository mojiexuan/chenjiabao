const dialog = document.getElementById('lightbox')
if (dialog) {
  const photos = [...document.querySelectorAll('[data-photo]')]
  const image = dialog.querySelector('img')
  const [caption, place, number] = dialog.querySelectorAll('figcaption span')
  let active = 0
  function show(index) {
    active = (index + photos.length) % photos.length
    const photo = photos[active]
    image.src = photo.href
    image.alt = photo.querySelector('img')?.alt || '照片'
    caption.textContent = photo.dataset.photo
    place.textContent = photo.dataset.location ? '· ' + photo.dataset.location : ''
    number.textContent = (active+1) + ' / ' + photos.length
    if (!dialog.open) dialog.showModal()
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      image.animate([{opacity: 0, scale: .98},{opacity: 1, scale: 1}], {duration: 350, easing: 'ease-out'})
    }
  }
  photos.forEach((photo,index) => photo.addEventListener('click', e => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return
    e.preventDefault()
    show(index)
  }))
  dialog.addEventListener('click', e => {
    const trigger = e.target.closest('[data-slide]')
    if (trigger) show(active + Number(trigger.dataset.slide))
  })
  dialog.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft') show(active-1)
    if (e.key === 'ArrowRight') show(active+1)
  })
  let start
  dialog.addEventListener('touchstart', e => {
    start = e.touches.length === 1 ? e.touches[0] : null
  }, { passive: true })
  dialog.addEventListener('touchend', e => {
    if (!start) return
    const end = e.changedTouches[0]
    const delta = end.clientX - start.clientX
    if (Math.abs(delta) > Math.max(50, Math.abs(end.clientY - start.clientY))) show(active - Math.sign(delta))
    start = null
  }, { passive: true })
}

for (const link of document.querySelectorAll('[data-play]')) {
  link.addEventListener('click', e => {
    if (e.ctrlKey || e.metaKey) return
    e.preventDefault()
    const player = link.previousElementSibling
    if (!player.dataset.src) return window.toast('视频地址无效','error')
    player.src = player.dataset.src
    player.hidden = false
    link.hidden = true
    if (player.tagName === 'VIDEO') player.play().catch(() => window.toast('请点击播放按钮继续','error'))
    player.focus({ preventScroll: true })
  })
}

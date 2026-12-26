// Animate existing elements only. A slow device or a disabled script leaves all content visible.
const all = selector => document.querySelectorAll(selector)
const ease = 'cubic-bezier(.16,1,.3,1)'
const reduced = matchMedia('(prefers-reduced-motion: reduce)')

function count(node) {
  const end = Number(node.dataset.count)
  const start = performance.now()
  const format = new Intl.NumberFormat('zh-CN')
  function tick(now) {
    const progress = Math.min(1,Math.max(0,(now-start)/1600))
    node.textContent = format.format(Math.round(end*(1-(1-progress)**4)))
    if (progress < 1) requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(entries => {
    let stagger = 0
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue
      observer.unobserve(target)
      if (reduced.matches) continue
      if (target.hasAttribute('data-count')) count(target)
      else if (target.hasAttribute('data-stamp')) {
        target.animate([{ scale: 1.45, opacity: 0 },{ scale: .96, opacity: 1 },{ scale: 1, opacity: 1 }], { duration: 540, easing: ease })
      } else {
        target.animate([{ transform:'translateY(32px)', opacity: 0 },{ transform:'translateY(0)', opacity: 1 }],
          { duration: 850, easing: ease, delay: Math.min(stagger++,4)*85, fill: 'backwards' })
      }
    }
  }, { rootMargin: '0px 0px 24px 0px' })
  for (const element of all('[data-reveal],[data-stamp],[data-count]')) {
    if (element.getBoundingClientRect().top > innerHeight) observer.observe(element)
  }
}

const signature = document.querySelector('[data-signature]')
if (signature) {
  const letters = [...signature.querySelectorAll('[data-glyph]')].map(el => ({ el, ink: el.querySelector('[data-ink]') }))
  let frame, touch
  function wave(x) {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      const bounds = letters.map(({el}) => el.getBoundingClientRect())
      bounds.forEach(({ left, width },i) => {
        const { el, ink } = letters[i]
        const distance = (x-left-width/2)/Math.max(width,1)
        const power = x === null ? 0 : Math.exp(-2*distance*distance)
        el.style.transform = 'translateY(' + (-11*power) + '%) rotate(' + (7*power*distance) + 'deg)'
        ink.style.opacity = power
      })
    })
  }
  signature.addEventListener('pointermove', e => wave(e.clientX))
  signature.addEventListener('pointerleave', () => wave(null))
  signature.addEventListener('pointerdown', e => {
    wave(e.clientX)
    clearTimeout(touch)
    touch = setTimeout(() => wave(null),700)
  })
}

const enso = document.querySelector('.hero-enso')
if (enso) {
  const hero = enso.parentElement
  function parallax() {
    const bounds = hero.getBoundingClientRect()
    if (bounds.bottom <= 0) return
    const value = 14 * Math.max(0, -bounds.top / bounds.height)
    enso.style.transform = 'translateY(' + value + '%) rotate(' + value + 'deg)'
  }
  addEventListener('scroll', parallax, { passive: true })
  parallax()
}

if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
  for (const cta of all('.hero-cta')) {
    cta.addEventListener('pointermove', e => {
      const rect = cta.getBoundingClientRect()
      cta.style.transform = 'translate(' + ((e.clientX-rect.left-rect.width/2)*.2) + 'px,' + ((e.clientY-rect.top-rect.height/2)*.3) + 'px)'
    })
    cta.addEventListener('pointerleave', () => { cta.style.transform = '' })
  }
  const preview = document.getElementById('recent-preview')
  if (preview) {
    const image = preview.querySelector('img')
    const recent = document.getElementById('recent')
    recent.addEventListener('pointermove', e => {
      const rect = recent.getBoundingClientRect()
      preview.style.transform = 'translate('+(e.clientX-rect.left)+'px,'+(e.clientY-rect.top)+'px) rotate(-5deg)'
    })
    for (const row of all('[data-preview]')) {
      if (!row.dataset.preview) continue
      row.addEventListener('pointerenter', () => { image.src = row.dataset.preview; image.style.opacity = 1 })
      row.addEventListener('pointerleave', () => { image.style.opacity = 0 })
    }
  }
}

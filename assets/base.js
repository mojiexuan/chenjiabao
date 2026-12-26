const doc = document
const csrf = doc.querySelector('meta[name="csrf-token"]')
window.api = async (url, options = {}) => {
  const target = new URL(url,location.origin)
  if (target.origin !== location.origin) throw new Error('请求地址无效')
  const headers = new Headers(options.headers)
  headers.set('Accept', 'application/json')
  headers.set('X-CSRF-Token',csrf.content)
  let body = options.body
  if(body && typeof body==='object' && !(body instanceof FormData) && !(body instanceof URLSearchParams)){
    headers.set('Content-Type','application/json')
    body = JSON.stringify(body)
  }
  const res = await fetch(target,{...options,headers,body})
  const token=res.headers.get('x-csrf-token')
  if(token) csrf.content=token
  const data=await res.json().catch(()=>null)
  if(!res.ok){
    const err=new Error(data?.message || data?.statusMessage || '请求失败，请稍后重试')
    err.statusCode=res.status;err.data=data
    throw err
  }
  return data
}
window.toast = (message,type='success') => {
  const box = doc.createElement('div')
  box.textContent=message
  box.className='rounded-full bg-[var(--surface-ink)] px-5 py-3 text-[var(--surface-ink-fg)] shadow-lg text-sm'
  box.setAttribute('role',type==='error'?'alert':'status')
  doc.getElementById('notifications').append(box)
  setTimeout(()=>box.remove(),3200)
}
window.toggleTheme=()=>{
  const dark=doc.documentElement.classList.toggle('dark')
  try {localStorage.setItem('theme',dark?'dark':'light')} catch {}
  window.dispatchEvent(new CustomEvent('themechange',{detail:{dark}}))
}
doc.addEventListener('click',e=>{if(e.target.closest('[data-theme-toggle]'))window.toggleTheme()})
doc.addEventListener('dragstart',e=>{if(e.target.tagName==='IMG'&&!e.target.closest('[draggable="true"]'))e.preventDefault()})

/**
 * 全站禁止图片的默认拖拽。
 *
 * CSS 的 -webkit-user-drag: none（见 main.css）只有 Chromium 和 Safari 认，
 * Firefox 只能靠拦 dragstart。在 document 上捕获阶段统一拦一次，
 * 比给每个 <img> 加 draggable="false" 可靠 —— v-html 渲染的正文图片、
 * 第三方组件里的图都管得到，以后新加的图也不用记着补。
 *
 * 只拦图片：链接、选中的文字、编辑器里的拖放（拖文件进 Markdown 编辑器上传）不受影响。
 */
export default defineNuxtPlugin(() => {
  document.addEventListener(
    'dragstart',
    (e) => {
      if (e.target instanceof HTMLImageElement) e.preventDefault()
    },
    { capture: true },
  )
})

import {EditorView,drawSelection,highlightActiveLine,highlightActiveLineGutter,keymap,lineNumbers,placeholder} from '@codemirror/view'
import {EditorState,Compartment} from '@codemirror/state'
import {defaultKeymap,history,historyKeymap,indentWithTab} from '@codemirror/commands'
import {markdown,markdownLanguage} from '@codemirror/lang-markdown'
import {languages} from '@codemirror/language-data'
import {oneDark} from '@codemirror/theme-one-dark'

export function createEditor(textarea){
  const palette=new Compartment()
  const theme=()=>document.documentElement.classList.contains('dark')?oneDark:[]
  const insert=(prefix,suffix='',fallback='')=>{
    const {from,to}=view.state.selection.main
    const doc=view.state.doc
    const wrapped=suffix && from>=prefix.length && doc.sliceString(from-prefix.length,from)===prefix && doc.sliceString(to,to+suffix.length)===suffix
    const chosen=doc.sliceString(from,to)||fallback
    const anchor=wrapped?from-prefix.length:from+prefix.length
    view.dispatch({changes:wrapped?{from:anchor,to:to+suffix.length,insert:chosen}:{from,to,insert:prefix+chosen+suffix},
      selection:{anchor,head:anchor+chosen.length},scrollIntoView:true})
    view.focus()
  }
  const shortcuts=[['Mod-b','**','**','粗体'],['Mod-i','*','*','斜体'],['Mod-k','[','](https://)','链接'],
    ['Mod-e','`','`','code'],['Mod-Shift-k','\n```\n','\n```\n'],['Mod-Shift-.','> ']]
  const view=new EditorView({
    state:EditorState.create({doc:textarea.value,extensions:[
      lineNumbers(),highlightActiveLine(),highlightActiveLineGutter(),history(),drawSelection(),
      markdown({base:markdownLanguage,codeLanguages:languages}),
      placeholder('用 Markdown 写点什么…图片可以直接拖进来'),
      keymap.of(shortcuts.map(([key,...args])=>({key,run:()=>{insert(...args);return true}}))),
      keymap.of([...defaultKeymap,...historyKeymap,indentWithTab]),EditorView.lineWrapping,
      EditorView.updateListener.of(update=>{
        if(update.docChanged){
          textarea.value=update.state.doc.toString()
          textarea.dispatchEvent(new Event('input',{bubbles:true}))
        }
      }),
      EditorView.theme({'&':{height:'100%',fontSize:'14px'},'.cm-content':{padding:'16px 0'},'.cm-line':{padding:'0 16px'}}),
      palette.of(theme())
    ]})
  })
  textarea.after(view.dom);textarea.hidden=true;textarea.required=false
  const setValue=value=>{
    if(value!==view.state.doc.toString())view.dispatch({changes:{from:0,to:view.state.doc.length,insert:value}})
  }
  textarea.addEventListener('input',()=>setValue(textarea.value))
  window.addEventListener('themechange',()=>view.dispatch({effects:palette.reconfigure(theme())}))
  return {insert,setValue,focus:()=>view.focus(),getValue:()=>view.state.doc.toString()}
}

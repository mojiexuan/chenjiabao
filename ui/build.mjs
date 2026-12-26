import { readFileSync as read, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import { resolve, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { brotliCompressSync, constants, gzipSync, inflateSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { compile, optimize } from '@tailwindcss/node'
import { Scanner } from '@tailwindcss/oxide'
import * as esbuild from 'esbuild'
import { buildThemes } from './themes.mjs'

const ui = fileURLToPath(new URL('.',import.meta.url))
const root = resolve(ui,'..')
const output = resolve(process.env.OUT_DIR || join(root,'assets/dist'))
mkdirSync(output,{recursive:true})
const assets = new Map()
const digest = data => createHash('sha256').update(data).digest('hex').slice(0,16)
function outputFile(name,data) {
  const path=join(output,name)
  if (!existsSync(path)||digest(read(path))!==digest(data)) writeFileSync(path,data)
}
function add(name,data) {
  if (assets.has(name)) return
  const bytes = Buffer.from(data)
  const hash = digest(bytes)
  const compress = /\.(css|js|txt)$/.test(name) && bytes.length>750
  outputFile(name,bytes)
  if (compress) {
    outputFile(name+'.br',brotliCompressSync(bytes,{params:{
      [constants.BROTLI_PARAM_MODE]:constants.BROTLI_MODE_TEXT,
      [constants.BROTLI_PARAM_QUALITY]:process.env.PROFILE === 'release' ? 9 : 6,
    }}))
    outputFile(name+'.gz',gzipSync(bytes,{level:9}))
  }
  assets.set(name,{hash,compress})
}

const modules = join(ui,'node_modules')
const src = join(root,'assets')
const iconSet=JSON.parse(read(join(modules,'@iconify-json/lucide/icons.json')))
const icons=Object.fromEntries(Object.entries(iconSet.icons).map(([k,v])=>[k,v.body]))
for(const [k,v] of Object.entries(iconSet.aliases||{}))icons[k]=icons[v.parent]
outputFile('icons.json',JSON.stringify(icons))
add('favicon.ico',read(join(src,'favicon.ico')))
add('logo.png',read(join(src,'brand/logo.png')))

// 浏览器按字体切片的 unicode-range 取字。只随程序嵌入实际使用的 woff2。
let fonts='',licenses=''
for(const [pkg,sheets] of [
  ['@fontsource-variable/inter-tight',['index']],
  ['@fontsource-variable/newsreader',['index','wght-italic']],
  ['@fontsource-variable/jetbrains-mono',['index']],
  ['@fontsource-variable/noto-serif-sc',['index']],
  ['@fontsource/ma-shan-zheng',['index']],
]){
  const folder=join(modules,pkg)
  licenses+='\n'+pkg+'\n'+read(join(folder,'LICENSE'),'utf8')+'\n'
  for(const sheet of sheets){
    fonts+=read(join(folder,sheet+'.css'),'utf8')
      .replaceAll(" Variable'","'")
      .replace(/,\s*url\(.+?\.woff\)\s*format\('woff'\)/g,'')
      .replace(/url\(\.\/files\/([^)]*?\.woff2)\)/g,(_,file)=>{
        const bytes=read(join(folder,'files',file))
        const name=digest(bytes)+'.woff2'
        add(name,bytes)
        return 'url(/assets/'+name+')'
      })
  }
}
for(const file of ['@iconify-json/lucide/LICENSE','@codemirror/view/LICENSE','qrcode/license']){
  if(existsSync(join(modules,file))) licenses+='\n'+read(join(modules,file),'utf8')+'\n'
}
add('licenses.txt',licenses)
add('fonts.css',optimize(fonts,{minify:true}).code)

// resvg 需要 sfnt 字体，原有 WOFF 表在构建时解包，运行时不再依赖外部字体。
for(const weight of ['Regular','Bold']){
  const w=read(join(src,'fonts','NotoSansSC-'+weight+'.woff'))
  const n=w.readUInt16BE(12), t=Buffer.alloc(w.readUInt32BE(16)), l=Math.floor(Math.log2(n))
  w.copy(t,0,4,8); t.writeUInt16BE(n,4);t.writeUInt16BE(16*(2**l),6)
  t.writeUInt16BE(l,8); t.writeUInt16BE(n*16-16*(2**l),10)
  let pos=12+n*16
  for(let i=0;i<n;i++){
    const a=44+i*20,b=12+i*16, offset=w.readUInt32BE(a+4), size=w.readUInt32BE(a+8), len=w.readUInt32BE(a+12)
    w.copy(t,b,a,a+4);w.copy(t,b+4,a+16,a+20);t.writeUInt32BE(pos,b+8);t.writeUInt32BE(len,b+12)
    const buf=w.subarray(offset,offset+size)
    ;(size===len?buf:inflateSync(buf)).copy(t,pos)
    pos+=(len+3)&~3
  }
  outputFile(weight+'.ttf',t)
}

outputFile('themes.rs', buildThemes(join(root,'themes'), (name,css) => {
  add(name, optimize(css, {minify:true}).code)
}))

const scan=new Scanner({})
const candidates=[{content:read(join(ui,'editor.js'),'utf8'),extension:'js'}]
for(const sub of ['src','assets','templates','themes']){
  const dir=join(root,sub)
  for(const f of readdirSync(dir,{recursive:true})){
    if(!/\.(rs|html|js)$/.test(f)||f.startsWith('dist'))continue
    const content=read(join(dir,f),'utf8').replaceAll('\\"','"').replaceAll('{{','{').replaceAll('}}','}')
    candidates.push({content,extension:'html'})
  }
}
const cssdir=join(src,'css')
const tw=await compile(read(join(cssdir,'main.css'),'utf8'),{
  base:cssdir,onDependency:()=>{},customCssResolver:async id=>id==='tailwindcss'?join(modules,'tailwindcss/index.css'):undefined,
})
const css=tw.build(scan.scanFiles(candidates))
const extra=readdirSync(src).filter(f=>f.endsWith('.css')).sort().map(f=>read(join(src,f),'utf8')).join('\n')
add('main.css',optimize(css+'\n'+extra,{minify:true}).code)
const entries=['base','site','admin','account'].map(f=>join(src,f+'.js'))
if(entries.length){
  const result=await esbuild.build({entryPoints:entries,bundle:true,splitting:true,format:'esm',target:'es2022',
    minify:true,write:false,legalComments:'inline',outdir:output,nodePaths:[modules],chunkNames:'chunk-[hash]',logLevel:'warning'})
  await esbuild.stop()
  for(const f of result.outputFiles)add(f.path.slice(output.length+1),f.contents)
}
let code='pub const VERSION:&str="'+digest(JSON.stringify([...assets]))+'";\n'
code+='fn find(path:&str)->Option<Asset>{Some(match path {\n'
const inc=name=>'include_bytes!(concat!(env!("OUT_DIR"), "/'+name+'"))'
const mime={'.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.ico':'image/x-icon','.png':'image/png','.woff2':'font/woff2','.txt':'text/plain; charset=utf-8'}
for(const [name,{hash,compress}] of assets){
  const data=inc(name)
  code+='"'+name+'"=>Asset{data:'+data+', mime:"'+mime[extname(name)]+'",etag:'+JSON.stringify('W/"'+hash+'"')+','
    +'br:'+(compress?inc(name+'.br'):'&[]')+',gz:'+(compress?inc(name+'.gz'):'&[]')+'},\n'
}
outputFile('assets.rs',code+'_=>return None,})}\n')
console.log('Embedded '+assets.size+' frontend assets')

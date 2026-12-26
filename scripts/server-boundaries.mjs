import { posix } from 'node:path'
import ts from 'typescript'

const domainOf = (path) => /^server\/modules\/([^/]+)\//.exec(path)?.[1]

function resolveImport(path, name) {
  if (name.startsWith('.')) return posix.join(posix.dirname(path), name)
  return posix.normalize(name.replace(/^(?:~~|@@)\//, '').replace(/^#server\//, 'server/'))
}

/** 解析静态导入、转导出和动态 import，避免注释或换行导致误判。 */
export function checkServerImports(path, text) {
  const errors = []
  const handler = /^server\/(?:api|routes)\//.test(path)
  const domain = domainOf(path)
  const { importedFiles } = ts.preProcessFile(text, true, true)
  for (const { fileName } of importedFiles) {
    const target = resolveImport(path, fileName)
    if (/\.repository(?:\.[cm]?[jt]s)?$/.test(target)) {
      if (!domain || domain !== domainOf(target) || path.endsWith('.controller.ts')) {
        errors.push(`${path}: 不能直接引用 ${fileName}，请通过对应业务域的 service 访问`)
      }
    }
    if (handler && /^(?:server\/db|drizzle-orm|pg)(?:\/|$)/.test(target)) {
      errors.push(`${path}: 路由不可直接访问数据库（${fileName}）`)
    }
  }
  return errors
}

import assert from 'node:assert/strict'
import test from 'node:test'

import { renderMarkdown, renderPost } from '../server/utils/markdown.ts'

function headingIds(html) {
  return [...html.matchAll(/<h[23] id="([^"]+)"/g)].map(match => match[1])
}

test('同名标题沿用正文的去重编号，目录之外的标题也参与编号', async () => {
  const content = '# 安装\n\n## 安装\n\n### 安装\n\n#### 安装\n\n## 安装'
  const { html, toc } = await renderPost({ id: 1, updatedAt: new Date(0), content })

  assert.deepEqual(toc, [
    { id: '安装-1', text: '安装', level: 2 },
    { id: '安装-2', text: '安装', level: 3 },
    { id: '安装-4', text: '安装', level: 2 },
  ])
  assert.deepEqual(toc.map(item => item.id), headingIds(html))
})

test('目录提取格式化标题的可见文本，保留下划线并跳过代码块', async () => {
  const content = [
    '## **配置** `foo_bar` ###',
    '',
    '~~~',
    '## 代码示例',
    '~~~',
    '',
    '> ### [API_V2](https://example.com) &amp; 文档',
    '',
    '附录',
    '---',
  ].join('\n')
  const { html, toc } = await renderPost({ id: 2, updatedAt: new Date(0), content })

  assert.deepEqual(toc.map(item => item.text), ['配置 foo_bar', 'API_V2 & 文档', '附录'])
  assert.deepEqual(toc.map(item => item.id), headingIds(html))
  assert.equal(html, await renderMarkdown(content))
})

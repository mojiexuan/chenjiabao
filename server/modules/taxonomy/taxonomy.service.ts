import type { z } from 'zod'

import type { categoryInputSchema } from '#shared/schemas/content'
import { slugify } from '#shared/utils/slugify'

import * as taxonomy from './taxonomy.repository'

export function listCategories() {
  return taxonomy.getCategoriesWithCount()
}

export function listTags() {
  return taxonomy.getTagsWithCount()
}

export async function getTaxonomy() {
  const [categories, tags] = await Promise.all([listCategories(), listTags()])
  return { categories, tags }
}

export function listAdminCategories() {
  return taxonomy.getAdminCategories()
}

export function listAdminTags() {
  return taxonomy.getAdminTags()
}

/** 标签名 → id 列表；不存在的标签顺手创建。一次最多 12 个。 */
export async function resolveTags(input?: string | null): Promise<number[]> {
  const names = [
    ...new Set(
      (input ?? '')
        .split(/[,，]/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ].slice(0, 12)
  if (!names.length) return []

  for (const name of names) {
    if (name.length > 60) {
      throw createError({ statusCode: 400, statusMessage: '单个标签最多 60 个字' })
    }
  }

  const existing = await taxonomy.getTagsByName(names)
  const found = new Map(existing.map((t) => [t.name, t.id]))

  for (const name of names.filter((n) => !found.has(n))) {
    const slug = await uniqueTagSlug(slugify(name))
    found.set(name, await taxonomy.insertOrFindTag(name, slug))
  }

  return names.map((name) => found.get(name)!)
}

async function uniqueTagSlug(base: string): Promise<string> {
  let candidate = base
  for (let i = 2; i < 100; i++) {
    if (!(await taxonomy.getTagBySlug(candidate))) return candidate
    candidate = `${base}-${i}`
  }
  return `${base}-${Date.now()}`
}

/* -------------------------------- 分类写操作 ------------------------------- */

type CategoryInput = z.infer<typeof categoryInputSchema>

function categoryValues(input: CategoryInput, slug: string) {
  return {
    name: input.name,
    slug,
    description: input.description || null,
    color: input.color,
    order: input.order,
  }
}

export function createCategory(input: CategoryInput, slug: string) {
  return taxonomy.insertCategory(categoryValues(input, slug))
}

export function updateCategory(id: number, input: CategoryInput, slug: string) {
  return taxonomy.updateCategory(id, categoryValues(input, slug))
}

/** 有文章占用时不删除，返回占用数量供接口提示。 */
export async function deleteCategory(id: number): Promise<number> {
  const used = await taxonomy.countCategoryPosts(id)
  if (!used) await taxonomy.deleteCategory(id)
  return used
}

/* -------------------------------- 标签写操作 ------------------------------- */

export function createTag(name: string) {
  return taxonomy.insertTag(name, slugify(name))
}

export function updateTag(id: number, name: string) {
  return taxonomy.updateTag(id, name, slugify(name))
}

export function deleteTag(id: number) {
  return taxonomy.deleteTag(id)
}

import type { z } from 'zod'

import type { toolCategoryInputSchema, toolInputSchema } from '#shared/schemas/content'
import type { AdminToolboxData, ToolboxCategory } from '#shared/types/toolbox'

import { isUniqueViolation } from '../../utils/db-errors'
import {
  deleteTool as deleteToolInDb,
  deleteToolCategory as deleteToolCategoryInDb,
  findToolCategory,
  getToolCategories,
  getTools,
  insertTool,
  insertToolCategory,
  updateTool as updateToolInDb,
  updateToolCategory as updateToolCategoryInDb,
} from './toolbox.repository'

type ToolCategoryInput = z.infer<typeof toolCategoryInputSchema>
type ToolInput = z.infer<typeof toolInputSchema>

export async function getToolbox(): Promise<ToolboxCategory[]> {
  const [categories, tools] = await Promise.all([getToolCategories(), getTools()])

  return categories
    .map((category) => ({
      id: category.id,
      name: category.name,
      tools: tools
        .filter((tool) => tool.categoryId === category.id)
        .map((tool) => ({ id: tool.id, name: tool.name })),
    }))
    .filter((category) => category.tools.length > 0)
}

export async function getAdminToolbox(): Promise<AdminToolboxData> {
  const [categories, tools] = await Promise.all([getToolCategories(), getTools()])

  return {
    categories: categories.map((category) => ({
      id: category.id,
      name: category.name,
      order: category.order,
    })),
    tools: tools.map((tool) => ({
      id: tool.id,
      categoryId: tool.categoryId,
      name: tool.name,
      order: tool.order,
    })),
  }
}

export async function createToolCategory(input: ToolCategoryInput) {
  try {
    return await insertToolCategory(input)
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw createError({ statusCode: 409, message: '分类名已存在' })
    }
    throw error
  }
}

export async function updateToolCategory(id: number, input: ToolCategoryInput) {
  try {
    await updateToolCategoryInDb(id, input)
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw createError({ statusCode: 409, message: '分类名已存在' })
    }
    throw error
  }
}

export async function deleteToolCategory(id: number) {
  await deleteToolCategoryInDb(id)
}

export async function createTool(input: ToolInput) {
  await assertCategoryExists(input.categoryId)
  return insertTool(input)
}

export async function updateTool(id: number, input: ToolInput) {
  await assertCategoryExists(input.categoryId)
  await updateToolInDb(id, input)
}

export async function deleteTool(id: number) {
  await deleteToolInDb(id)
}

async function assertCategoryExists(categoryId: number) {
  const category = await findToolCategory(categoryId)
  if (!category) {
    throw createError({ statusCode: 400, message: '分类不存在' })
  }
}

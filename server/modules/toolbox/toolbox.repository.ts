import { eq } from 'drizzle-orm'

import { db } from '../../db'
import { toolCategories, tools } from '../../db/schema'
import type { ToolCategoryValues, ToolValues } from './toolbox.types'

export async function getToolCategories() {
  return db.select().from(toolCategories).orderBy(toolCategories.order, toolCategories.id)
}

export async function getTools() {
  return db.select().from(tools).orderBy(tools.order, tools.id)
}

export async function findToolCategory(id: number) {
  const [row] = await db
    .select({ id: toolCategories.id })
    .from(toolCategories)
    .where(eq(toolCategories.id, id))
    .limit(1)
  return row
}

export async function insertToolCategory(values: ToolCategoryValues) {
  const [row] = await db
    .insert(toolCategories)
    .values(values)
    .returning({ id: toolCategories.id })
  return row!.id
}

export async function updateToolCategory(id: number, values: ToolCategoryValues) {
  await db
    .update(toolCategories)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(toolCategories.id, id))
}

export async function deleteToolCategory(id: number) {
  await db.delete(toolCategories).where(eq(toolCategories.id, id))
}

export async function insertTool(values: ToolValues) {
  const [row] = await db.insert(tools).values(values).returning({ id: tools.id })
  return row!.id
}

export async function updateTool(id: number, values: ToolValues) {
  await db
    .update(tools)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(tools.id, id))
}

export async function deleteTool(id: number) {
  await db.delete(tools).where(eq(tools.id, id))
}

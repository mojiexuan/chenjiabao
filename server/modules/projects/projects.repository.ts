import { and, desc, eq } from 'drizzle-orm'

import type { AdminProjectRow, ProjectListItem } from '#shared/types/project'

import { db } from '../../db'
import { projects } from '../../db/schema'
import type { ProjectWriteValues } from './projects.types'

/** 前台项目页：精选的排前面，其余按后台排序、年份倒序。首页只取精选的前几个 */
export async function getProjects(
  opts: { featuredOnly?: boolean; limit?: number } = {},
): Promise<ProjectListItem[]> {
  const where = opts.featuredOnly
    ? and(eq(projects.visible, true), eq(projects.featured, true))
    : eq(projects.visible, true)
  return db
    .select({
      id: projects.id,
      name: projects.name,
      description: projects.description,
      url: projects.url,
      repoUrl: projects.repoUrl,
      coverImage: projects.coverImage,
      techStack: projects.techStack,
      year: projects.year,
      featured: projects.featured,
    })
    .from(projects)
    .where(where)
    .orderBy(desc(projects.featured), projects.order, desc(projects.year), desc(projects.id))
    .limit(Math.min(100, opts.limit ?? 100))
}

export async function getAdminProjects(): Promise<AdminProjectRow[]> {
  return db
    .select({
      id: projects.id,
      name: projects.name,
      description: projects.description,
      url: projects.url,
      repoUrl: projects.repoUrl,
      coverImage: projects.coverImage,
      techStack: projects.techStack,
      year: projects.year,
      featured: projects.featured,
      visible: projects.visible,
      order: projects.order,
    })
    .from(projects)
    .orderBy(projects.order, desc(projects.year), desc(projects.id))
}

export async function insertProject(values: ProjectWriteValues) {
  const [row] = await db.insert(projects).values(values).returning({ id: projects.id })
  return row!.id
}

/** 返回是否命中，命不中由接口层报 404 */
export async function updateProject(id: number, values: ProjectWriteValues) {
  const rows = await db
    .update(projects)
    .set(values)
    .where(eq(projects.id, id))
    .returning({ id: projects.id })
  return rows.length > 0
}

export async function deleteProject(id: number) {
  const rows = await db.delete(projects).where(eq(projects.id, id)).returning({ id: projects.id })
  return rows.length > 0
}

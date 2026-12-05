import type { ProjectInput } from '#shared/schemas/content'

/**
 * 可直接写库的项目字段。
 * 表单里「没填」是空串，库里「没有」是 null，归一化在 service 完成。
 */
export type ProjectWriteValues = Omit<
  ProjectInput,
  'description' | 'repoUrl' | 'coverImage' | 'techStack' | 'year'
> & {
  description: string | null
  repoUrl: string | null
  coverImage: string | null
  techStack: string | null
  year: number | null
}

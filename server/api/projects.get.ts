import { getProjects } from '~~/server/modules/projects/projects.repository'

export default defineEventHandler(() => getProjects())

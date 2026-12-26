import { listProjects } from '~~/server/modules/projects/projects.service'

export default defineEventHandler(() => listProjects())

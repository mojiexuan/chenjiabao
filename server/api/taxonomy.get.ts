import { getTaxonomy } from '~~/server/modules/taxonomy/taxonomy.service'

export default defineEventHandler(() => getTaxonomy())

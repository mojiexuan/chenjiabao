import { pgTable, text, varchar } from 'drizzle-orm/pg-core'

/** 站点设置：key/value 文本表，布尔值以 '1'/'0' 存。 */
export const siteSettings = pgTable('site_settings', {
  key: varchar('key', { length: 100 }).primaryKey(),
  value: text('value'),
})

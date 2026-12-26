import { and, eq, sql } from 'drizzle-orm'

import { posts } from '../schema/post'

/** 所有公开查询使用数据库时间，定时文章在发布时间到达前不可见。 */
export function livePostFilter() {
  return and(eq(posts.status, 'published'), sql`${posts.publishedAt} <= NOW()`)!
}

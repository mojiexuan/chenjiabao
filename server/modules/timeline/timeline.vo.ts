import type { TimelineEntry } from '#shared/types/timeline'

import type { TimelineEntryRow } from '../../db/schema'

/** 数据库 Date → 接口 ISO 字符串，前端不用处理时区对象。 */
export function toTimelineEntry(row: TimelineEntryRow): TimelineEntry {
  return {
    id: row.id,
    occurredAt: row.occurredAt.toISOString(),
    title: row.title,
    description: row.description,
  }
}

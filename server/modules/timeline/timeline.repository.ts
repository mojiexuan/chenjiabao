import { desc, eq } from 'drizzle-orm'

import { db } from '../../db'
import { timelineEntries } from '../../db/schema'
import type { TimelineValues } from './timeline.types'

export async function getTimelineEntries() {
  return db
    .select()
    .from(timelineEntries)
    .orderBy(desc(timelineEntries.occurredAt), desc(timelineEntries.id))
}

export async function insertTimelineEntry(values: TimelineValues) {
  const [row] = await db
    .insert(timelineEntries)
    .values(values)
    .returning({ id: timelineEntries.id })
  return row!.id
}

export async function updateTimelineEntry(id: number, values: TimelineValues) {
  await db
    .update(timelineEntries)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(timelineEntries.id, id))
}

export async function deleteTimelineEntry(id: number) {
  await db.delete(timelineEntries).where(eq(timelineEntries.id, id))
}

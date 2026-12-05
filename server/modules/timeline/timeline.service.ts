import type { z } from 'zod'

import type { timelineInputSchema } from '#shared/schemas/content'
import type { TimelineEntry } from '#shared/types/timeline'

import {
  deleteTimelineEntry,
  getTimelineEntries,
  insertTimelineEntry,
  updateTimelineEntry,
} from './timeline.repository'
import { toTimelineEntry } from './timeline.vo'

type TimelineInput = z.infer<typeof timelineInputSchema>

export async function listTimeline(): Promise<TimelineEntry[]> {
  const rows = await getTimelineEntries()
  return rows.map(toTimelineEntry)
}

export async function createTimeline(input: TimelineInput): Promise<number> {
  return insertTimelineEntry({
    occurredAt: new Date(input.occurredAt),
    title: input.title,
    description: input.description,
  })
}

export async function updateTimeline(id: number, input: TimelineInput) {
  await updateTimelineEntry(id, {
    occurredAt: new Date(input.occurredAt),
    title: input.title,
    description: input.description,
  })
}

export async function deleteTimeline(id: number) {
  await deleteTimelineEntry(id)
}

export const VIDEO_PROVIDERS = ['bilibili', 'youtube', 'self'] as const

export type VideoProvider = (typeof VIDEO_PROVIDERS)[number]

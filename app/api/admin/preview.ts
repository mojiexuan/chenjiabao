import { http } from '../client'

export const PREVIEW_PATH = '/api/admin/preview'

export const previewApi = {
  render: (content: string) => http.post<{ html: string }>(PREVIEW_PATH, { content }),
}

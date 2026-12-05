import type { Ref } from 'vue'

import { searchApi, type SearchResult } from '~/api/search'

/** 命令面板的远程搜索：防抖、空词短路、失败退化为空结果。 */
export function useCommandSearch(q: Ref<string>) {
  const results = ref<SearchResult>({ posts: [], videos: [], albums: [] })
  const searching = ref(false)

  const runSearch = useDebounceFn(async (term: string) => {
    if (!term.trim()) {
      results.value = { posts: [], videos: [], albums: [] }
      searching.value = false
      return
    }
    try {
      results.value = await searchApi.search(term)
    } catch {
      results.value = { posts: [], videos: [], albums: [] }
    } finally {
      searching.value = false
    }
  }, 220)

  watch(q, (term) => {
    searching.value = Boolean(term.trim())
    runSearch(term)
  })

  return { results, searching }
}

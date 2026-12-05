/**
 * 注入 JSON-LD 结构化数据。
 * 转义 < 防止内容提前闭合 script 标签。
 */
export function useJsonLd(data: MaybeRefOrGetter<Record<string, unknown>>) {
  useHead({
    script: [
      {
        type: 'application/ld+json',
        innerHTML: () => JSON.stringify(toValue(data)).replace(/</g, '\\u003c'),
      },
    ],
  })
}

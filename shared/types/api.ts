/** 列表接口的统一分页返回。 */
export type Paginated<T> = {
  items: T[]
  total: number
  page: number
  perPage: number
  totalPages: number
}

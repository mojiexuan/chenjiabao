export type CommandItem = {
  id: string
  group: string
  label: string
  sub?: string
  icon: string
  run: () => void | Promise<void>
}

export type CommandSection = {
  group: string
  items: { item: CommandItem; index: number }[]
}

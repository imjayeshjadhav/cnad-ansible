const dateFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
const shortDateFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' })
const numberFmt = new Intl.NumberFormat('en-IN')
const relativeFmt = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })

/** API timestamps are naive UTC; mark them as UTC before parsing. */
export function parseUtc(value: string): Date {
  return new Date(/[zZ]|[+-]\d\d:\d\d$/.test(value) ? value : `${value}Z`)
}

export const formatDate = (value: string) => dateFmt.format(parseUtc(value))
export const formatShortDate = (value: string) => shortDateFmt.format(new Date(`${value}T00:00:00`))
export const formatNumber = (value: number) => numberFmt.format(value)
export const formatPercent = (ratio: number) => `${Math.round(ratio * 100)}%`

export function formatRelative(value: string, now: Date = new Date()): string {
  const seconds = Math.round((parseUtc(value).getTime() - now.getTime()) / 1000)
  const abs = Math.abs(seconds)
  if (abs < 60) return 'just now'
  if (abs < 3600) return relativeFmt.format(Math.round(seconds / 60), 'minute')
  if (abs < 86400) return relativeFmt.format(Math.round(seconds / 3600), 'hour')
  if (abs < 86400 * 30) return relativeFmt.format(Math.round(seconds / 86400), 'day')
  return formatDate(value)
}

export function formatUptime(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h ${minutes % 60} min`
  return `${Math.floor(hours / 24)} d ${hours % 24} h`
}

/** Percentage change, or null when there is no previous value to compare with. */
export function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return null
  return (current - previous) / previous
}

/** SQLAlchemy backend names to the product names people recognise. */
export function engineLabel(engine: string): string {
  return ({ mysql: 'MariaDB', mariadb: 'MariaDB', sqlite: 'SQLite', postgresql: 'PostgreSQL' } as Record<string, string>)[engine] ?? engine
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${formatNumber(count)} ${count === 1 ? one : many}`
}

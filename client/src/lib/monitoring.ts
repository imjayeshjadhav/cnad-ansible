import type { MonitoringRange, MonitoringSeries, SeriesName, TraceSpan } from './types'

export const RANGES: { value: MonitoringRange; label: string }[] = [
  { value: '15m', label: '15 min' },
  { value: '1h', label: '1 hour' },
  { value: '6h', label: '6 hours' },
  { value: '24h', label: '24 hours' },
]

export const LOG_SERVICES = ['server', 'client', 'worker', 'init-db', 'mariadb', 'redis']
export const LOG_LEVELS = ['INFO', 'WARNING', 'ERROR']

export type ChartRow = { t: number } & Partial<Record<SeriesName, number>>

/**
 * Merge several series into one row per timestamp, the shape Recharts wants.
 * A null value becomes a missing key, which Recharts draws as a gap.
 */
export function seriesToChartData(series: MonitoringSeries['series'], names: SeriesName[]): ChartRow[] {
  const rows = new Map<number, ChartRow>()
  for (const name of names) {
    for (const [t, value] of series[name] ?? []) {
      const row = rows.get(t) ?? { t }
      if (value !== null && Number.isFinite(value)) row[name] = value
      rows.set(t, row)
    }
  }
  return [...rows.values()].sort((a, b) => a.t - b.t)
}

/** Most recent non-null value of a series, or null. */
export function lastValue(points: [number, number | null][] | undefined): number | null {
  if (!points) return null
  for (let i = points.length - 1; i >= 0; i--) if (points[i][1] !== null) return points[i][1]
  return null
}

export interface SpanBar {
  /** Left edge as a percentage of the whole trace. */
  left: number
  /** Width as a percentage, never below `minWidth` so tiny spans stay visible. */
  width: number
}

/** Position a span's bar on a 0..100 scale relative to the full trace duration. */
export function waterfallLayout(span: Pick<TraceSpan, 'offset_ms' | 'duration_ms'>, total: number, minWidth = 0.6): SpanBar {
  if (!(total > 0)) return { left: 0, width: 100 }
  const left = Math.min(Math.max((span.offset_ms / total) * 100, 0), 100 - minWidth)
  const width = Math.min(Math.max((span.duration_ms / total) * 100, minWidth), 100 - left)
  return { left, width }
}

const SERVICE_COLORS: [RegExp, string][] = [
  [/nginx/i, 'var(--color-spine-blue)'],
  [/api|server/i, 'var(--color-spine-green)'],
  [/maria|mysql|db/i, 'var(--color-spine-mustard)'],
  [/redis|cache/i, 'var(--color-spine-oxblood)'],
  [/worker/i, 'var(--color-spine-plum)'],
]
const FALLBACK = ['var(--color-spine-navy)', 'var(--color-spine-grey)', 'var(--color-spine-plum)']

/** Spine colour per service. The service name is always printed beside it. */
export function serviceColor(service: string): string {
  for (const [pattern, color] of SERVICE_COLORS) if (pattern.test(service)) return color
  let hash = 0
  for (const char of service) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return FALLBACK[hash % FALLBACK.length]
}

export function formatMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return 'n/a'
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`
  if (ms >= 100) return `${Math.round(ms)} ms`
  return `${ms.toFixed(1)} ms`
}

export function formatRate(value: number | null | undefined, unit = '/s'): string {
  if (value === null || value === undefined) return 'n/a'
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)}${unit}`
}

const pad = (n: number, width = 2) => String(n).padStart(width, '0')

/** HH:MM:SS.mmm in local time, from epoch nanoseconds. */
export function formatLogTime(tsNs: number): string {
  const d = new Date(Math.floor(tsNs / 1e6))
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`
}

export function formatClock(epochMs: number, withSeconds = false): string {
  const d = new Date(epochMs)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}${withSeconds ? `:${pad(d.getSeconds())}` : ''}`
}

export function truncate(text: string, max = 80): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

/** A usable trace id: present, and not the "-" placeholder the log shipper writes. */
export function hasTrace(traceId: string | null | undefined): traceId is string {
  return !!traceId && traceId !== '-'
}

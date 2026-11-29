import type { ClusterSample, ScaleDecision } from './types'

export interface ReplicaChartData {
  /** One row per sample: the time in epoch ms, plus requests per second for each host. */
  rows: ({ t: number } & Record<string, number>)[]
  hostnames: string[]
}

/** Turn the history into stacked-area rows. A host missing from a sample counts as zero. */
export function historyToReplicaChart(history: ClusterSample[]): ReplicaChartData {
  const hostnames: string[] = []
  for (const sample of history) {
    for (const host of Object.keys(sample.per_replica)) if (!hostnames.includes(host)) hostnames.push(host)
  }
  const rows = history.map((sample) => {
    const row: { t: number } & Record<string, number> = { t: sample.ts * 1000 }
    for (const host of hostnames) row[host] = sample.per_replica[host] ?? 0
    return row
  })
  return { rows, hostnames }
}

export function historyToCountChart(history: ClusterSample[]): { t: number; replicas: number }[] {
  return history.map((sample) => ({ t: sample.ts * 1000, replicas: sample.replicas }))
}

export function decisionLabel(decision: ScaleDecision): string {
  const verb = decision.action === 'scale_out' ? 'Scaled out' : decision.action === 'scale_in' ? 'Scaled in' : 'Manual scale'
  return `${verb}: ${decision.from} to ${decision.to}`
}

/** Share of a load test that has run, 0..1. */
export function loadProgress(elapsed: number, duration: number): number {
  if (!(duration > 0)) return 0
  return Math.min(Math.max(elapsed / duration, 0), 1)
}

export const LOAD_PRESETS = [
  { label: 'Ramp to 200 req/s', pattern: 'ramp', peak_rps: 200, duration_seconds: 60 },
  { label: 'Spike', pattern: 'spike', peak_rps: 300, duration_seconds: 30 },
  { label: 'Steady 60 req/s', pattern: 'steady', peak_rps: 60, duration_seconds: 60 },
] as const

/** One colour per replica in the stacked chart; the hostname is always in the legend too. */
export const PALETTE = [
  'var(--color-bookcloth)',
  'var(--color-cloth-blue)',
  'var(--color-spine-plum)',
  'var(--color-brass)',
  'var(--color-spine-oxblood)',
  'var(--color-spine-grey)',
]

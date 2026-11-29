import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Minus, Network, Plus, Square } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { TimeSeriesChart } from '@/components/charts/TimeSeriesChart'
import { PageHeader } from '@/components/PageHeader'
import { EmptyState } from '@/components/States'
import { Switch } from '@/components/Switch'
import { Button } from '@/components/ui/button'
import { Badge, Panel, PanelHeader, Skeleton } from '@/components/ui/misc'
import { Unavailable } from '@/components/Unavailable'
import { api } from '@/lib/api'
import { decisionLabel, historyToCountChart, historyToReplicaChart, LOAD_PRESETS, loadProgress, PALETTE } from '@/lib/cluster'
import { formatNumber, formatPercent } from '@/lib/format'
import { formatClock, formatMs, formatRate } from '@/lib/monitoring'
import type { ClusterStatus, ReplicaState } from '@/lib/types'

const STATE_TONE: Record<ReplicaState, 'green' | 'brass' | 'neutral'> = { up: 'green', starting: 'brass', draining: 'neutral' }
const STATE_LABEL: Record<ReplicaState, string> = { up: 'Up', starting: 'Starting', draining: 'Draining' }
const QUERY_KEY = ['admin', 'cluster']

function Summary({ status }: { status: ClusterStatus }) {
  const up = status.replicas.filter((r) => r.state === 'up').length
  const items = [
    ['Total traffic', formatRate(status.total_rps, ' req/s'), 'Across all replicas'],
    ['Replicas up', `${up} of ${status.desired}`, `Allowed range ${status.min} to ${status.max}`],
    ['Autoscaling', status.autoscale.enabled ? 'On' : 'Off', `Cooldown ${status.autoscale.cooldown_seconds} s`],
  ]
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
      {items.map(([label, value, note]) => (
        <div key={label} className="flex flex-col gap-2 rounded-panel border border-rule bg-paper px-5 py-4">
          <span className="text-sm font-semibold text-slate">{label}</span>
          <span className="font-serif text-2xl font-semibold text-ink tabular">{value}</span>
          <span className="text-sm text-slate">{note}</span>
        </div>
      ))}
    </div>
  )
}

function ReplicaTable({ status }: { status: ClusterStatus }) {
  return (
    <Panel>
      <PanelHeader title="Replicas" description="Each API container behind Nginx, refreshed every 2 seconds" />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b border-rule text-left text-slate">
              <th scope="col" className="px-5 py-2.5 font-semibold">Hostname</th>
              <th scope="col" className="px-5 py-2.5 font-semibold">Address</th>
              <th scope="col" className="px-5 py-2.5 text-right font-semibold">Requests per second</th>
              <th scope="col" className="w-56 px-5 py-2.5 font-semibold">Share of traffic</th>
              <th scope="col" className="px-5 py-2.5 font-semibold">State</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule">
            {status.replicas.map((r) => (
              <tr key={r.hostname} className="transition-colors hover:bg-chalk/70">
                <th scope="row" className="px-5 py-3 text-left font-mono font-semibold text-ink">{r.hostname}</th>
                <td className="px-5 py-3 font-mono text-slate">{r.address}</td>
                <td className="px-5 py-3 text-right tabular">{r.rps.toFixed(1)}</td>
                <td className="px-5 py-3">
                  <div className="flex items-center gap-3">
                    <div
                      className="h-2 flex-1 overflow-hidden rounded-full bg-rule"
                      role="meter"
                      aria-label={`${r.hostname} share of traffic`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(r.share * 100)}
                    >
                      <div className="h-full rounded-full bg-bookcloth" style={{ width: `${Math.min(r.share, 1) * 100}%` }} />
                    </div>
                    <span className="w-10 text-right tabular">{formatPercent(r.share)}</span>
                  </div>
                </td>
                <td className="px-5 py-3">
                  <Badge tone={STATE_TONE[r.state]}>{STATE_LABEL[r.state]}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}

function Charts({ status }: { status: ClusterStatus }) {
  const perReplica = historyToReplicaChart(status.history)
  const counts = historyToCountChart(status.history)
  if (status.history.length === 0) {
    return (
      <Panel>
        <EmptyState icon={Network} title="No traffic history yet">
          Samples are taken every 5 seconds. The charts fill in after the first few samples.
        </EmptyState>
      </Panel>
    )
  }
  const last = status.history[status.history.length - 1]
  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <Panel>
        <PanelHeader title="Traffic per replica" description="Requests per second, stacked" />
        <div className="px-3 py-4">
          <TimeSeriesChart
            label={`Requests per second per replica, ${perReplica.hostnames.length} replicas, ${last.total_rps.toFixed(1)} in total at the latest sample`}
            data={perReplica.rows}
            kind="area"
            stacked
            withSeconds
            series={perReplica.hostnames.map((host, i) => ({ key: host, label: host, color: PALETTE[i % PALETTE.length] }))}
          />
        </div>
      </Panel>
      <Panel>
        <PanelHeader title="Replica count" description="How many replicas were running over time" />
        <div className="px-3 py-4">
          <TimeSeriesChart
            label={`Replica count over time, ${last.replicas} at the latest sample`}
            data={counts}
            kind="step"
            withSeconds
            yFormat={(v) => String(Math.round(v))}
            yDomain={[0, Math.max(status.max, 1)]}
            series={[{ key: 'replicas', label: 'Replicas', color: 'var(--color-bookcloth)' }]}
          />
        </div>
      </Panel>
    </div>
  )
}

function ScaleControls({ status, update }: { status: ClusterStatus; update: (next: ClusterStatus) => void }) {
  const [draft, setDraft] = useState<number | null>(null)
  const value = draft ?? status.desired
  const clamp = (n: number) => Math.min(Math.max(Math.round(n) || status.min, status.min), status.max)

  const scale = useMutation({
    mutationFn: (replicas: number) => api.admin.scaleCluster(replicas),
    onSuccess: (next, replicas) => {
      update(next)
      setDraft(null)
      toast.success(`Scaled to ${replicas} ${replicas === 1 ? 'replica' : 'replicas'}`)
    },
    onError: (error) => toast.error('Could not scale', { description: error.message }),
  })
  const autoscale = useMutation({
    mutationFn: (enabled: boolean) => api.admin.setAutoscale(enabled),
    onSuccess: (next) => {
      update(next)
      toast.success(next.autoscale.enabled ? 'Autoscaling turned on' : 'Autoscaling turned off')
    },
    onError: (error) => toast.error('Could not change autoscaling', { description: error.message }),
  })

  return (
    <Panel>
      <PanelHeader title="Scaling" description={`Between ${status.min} and ${status.max} replicas`} />
      <div className="flex flex-col gap-6 px-5 py-5">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="replica-count" className="text-sm font-semibold text-ink">Replicas</label>
            <div className="flex items-center gap-1">
              <Button variant="secondary" size="icon" aria-label="Fewer replicas" disabled={value <= status.min} onClick={() => setDraft(clamp(value - 1))}>
                <Minus className="size-4" aria-hidden />
              </Button>
              <input
                id="replica-count"
                type="number"
                inputMode="numeric"
                min={status.min}
                max={status.max}
                value={value}
                onChange={(e) => setDraft(clamp(Number(e.target.value)))}
                className="h-11 w-16 rounded-control border border-rule-strong bg-paper text-center text-base font-semibold text-ink tabular focus:border-ink focus:ring-2 focus:ring-brass/40 focus:outline-none"
              />
              <Button variant="secondary" size="icon" aria-label="More replicas" disabled={value >= status.max} onClick={() => setDraft(clamp(value + 1))}>
                <Plus className="size-4" aria-hidden />
              </Button>
            </div>
          </div>
          <Button onClick={() => scale.mutate(value)} loading={scale.isPending} disabled={value === status.desired && draft === null}>
            Scale
          </Button>
          <p className="pb-3 text-sm text-slate">Running now: {status.desired}</p>
        </div>

        <div className="border-t border-rule pt-5">
          <Switch
            label="Autoscaling"
            description={`Add a replica above ${status.autoscale.scale_out_above_rps} req/s, remove one below ${status.autoscale.scale_in_below_rps} req/s.`}
            checked={status.autoscale.enabled}
            busy={autoscale.isPending}
            onChange={(enabled) => autoscale.mutate(enabled)}
          />
        </div>
      </div>
    </Panel>
  )
}

function LoadTestControls({ status, update }: { status: ClusterStatus; update: (next: ClusterStatus) => void }) {
  const { load } = status
  const start = useMutation({
    mutationFn: (preset: (typeof LOAD_PRESETS)[number]) =>
      api.admin.startLoadTest({ pattern: preset.pattern, peak_rps: preset.peak_rps, duration_seconds: preset.duration_seconds }),
    onSuccess: (next) => {
      update(next)
      toast.success('Load test started')
    },
    onError: (error) => toast.error('Could not start the load test', { description: error.message }),
  })
  const stop = useMutation({
    mutationFn: () => api.admin.stopLoadTest(),
    onSuccess: (next) => {
      update(next)
      toast.success('Load test stopped')
    },
    onError: (error) => toast.error('Could not stop the load test', { description: error.message }),
  })
  const progress = loadProgress(load.elapsed_seconds, load.duration_seconds)
  const results: [string, string][] = [
    ['Sent', formatNumber(load.sent)],
    ['OK', formatNumber(load.ok)],
    ['Limited (429)', formatNumber(load.limited)],
    ['Errors', formatNumber(load.errors)],
    ['p95 latency', formatMs(load.p95_ms)],
  ]

  return (
    <Panel>
      <PanelHeader
        title="Load test"
        description="Generates traffic from the server so you can watch the replicas react"
        action={<Badge tone={load.running ? 'green' : 'neutral'}>{load.running ? `Running${load.pattern ? `: ${load.pattern}` : ''}` : 'Idle'}</Badge>}
      />
      <div className="flex flex-col gap-5 px-5 py-5">
        <div className="flex flex-wrap gap-2">
          {LOAD_PRESETS.map((preset) => (
            <Button key={preset.label} variant="secondary" disabled={load.running} loading={start.isPending && start.variables?.label === preset.label} onClick={() => start.mutate(preset)}>
              {preset.label}
            </Button>
          ))}
          <Button variant="danger" disabled={!load.running} loading={stop.isPending} onClick={() => stop.mutate()}>
            <Square className="size-4" aria-hidden />
            Stop
          </Button>
        </div>

        <div>
          <div className="mb-1.5 flex justify-between text-sm text-slate">
            <span>{load.running ? `Target ${load.target_rps} req/s` : 'Progress'}</span>
            <span className="tabular">{load.elapsed_seconds} s of {load.duration_seconds} s</span>
          </div>
          <div
            className="h-2 overflow-hidden rounded-full bg-rule"
            role="progressbar"
            aria-label="Load test progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
          >
            <div className="h-full rounded-full bg-bookcloth transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${progress * 100}%` }} />
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-5">
          {results.map(([term, detail]) => (
            <div key={term}>
              <dt className="text-sm text-slate">{term}</dt>
              <dd className="text-lg font-semibold text-ink tabular">{detail}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Panel>
  )
}

function Decisions({ status }: { status: ClusterStatus }) {
  return (
    <Panel>
      <PanelHeader title="Autoscaler decisions" description="Newest first" />
      {status.decisions.length === 0 ? (
        <p className="px-5 py-6 text-sm text-slate">No scaling decisions yet. Start a load test or scale by hand to see one here.</p>
      ) : (
        <ol className="divide-y divide-rule">
          {status.decisions.map((d, i) => (
            <li key={`${d.ts}-${i}`} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-5 py-3 text-sm">
              <time className="w-16 text-slate tabular">{formatClock(d.ts * 1000, true)}</time>
              <Badge tone={d.action === 'scale_out' ? 'green' : d.action === 'scale_in' ? 'brass' : 'neutral'}>{decisionLabel(d)}</Badge>
              <span className="min-w-0 flex-1 text-slate">{d.reason}</span>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  )
}

export default function LoadBalancing() {
  const queryClient = useQueryClient()
  const cluster = useQuery({
    queryKey: QUERY_KEY,
    queryFn: ({ signal }) => api.admin.clusterStatus(signal),
    refetchInterval: 2_000,
    retry: false,
  })
  const update = (next: ClusterStatus) => queryClient.setQueryData(QUERY_KEY, next)

  const status = cluster.data
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Load balancing" description="Watch traffic spread across API replicas, and scale them by hand or automatically." />

      {cluster.isError ? (
        <Panel>
          <Unavailable error={cluster.error} title="The cluster is not available" icon={Network} onRetry={() => cluster.refetch()} />
        </Panel>
      ) : !status ? (
        <div className="flex flex-col gap-6">
          <Skeleton className="h-28 rounded-panel" />
          <Skeleton className="h-48 rounded-panel" />
          <Skeleton className="h-64 rounded-panel" />
        </div>
      ) : (
        <>
          <Summary status={status} />
          <ReplicaTable status={status} />
          <Charts status={status} />
          <div className="grid items-start gap-6 xl:grid-cols-2">
            <ScaleControls status={status} update={update} />
            <LoadTestControls status={status} update={update} />
          </div>
          <Decisions status={status} />
        </>
      )}
    </div>
  )
}

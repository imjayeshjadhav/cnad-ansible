import { useQuery } from '@tanstack/react-query'
import { Activity, RefreshCw, Search } from 'lucide-react'
import { useState } from 'react'
import { TimeSeriesChart } from '@/components/charts/TimeSeriesChart'
import { PageHeader } from '@/components/PageHeader'
import { EmptyState } from '@/components/States'
import { Switch } from '@/components/Switch'
import { TabPanel, Tabs } from '@/components/Tabs'
import { Button } from '@/components/ui/button'
import { Input, Select } from '@/components/ui/field'
import { Badge, Panel, PanelHeader, Skeleton } from '@/components/ui/misc'
import { Unavailable } from '@/components/Unavailable'
import { useDebounce } from '@/hooks/useDebounce'
import { api } from '@/lib/api'
import { formatPercent } from '@/lib/format'
import {
  formatClock,
  formatLogTime,
  formatMs,
  formatRate,
  hasTrace,
  LOG_LEVELS,
  LOG_SERVICES,
  RANGES,
  seriesToChartData,
  lastValue,
  serviceColor,
  truncate,
  waterfallLayout,
} from '@/lib/monitoring'
import type { LogLine, MonitoringRange, TraceSpan } from '@/lib/types'
import { cn } from '@/lib/utils'

type TabId = 'metrics' | 'logs' | 'traces'
const TABS: { id: TabId; label: string }[] = [
  { id: 'metrics', label: 'Metrics' },
  { id: 'logs', label: 'Logs' },
  { id: 'traces', label: 'Traces' },
]
const PREFIX = 'monitoring'
const UNAVAILABLE_TITLE = 'Monitoring is not running'

function Metric({ label, value, footnote }: { label: string; value: string; footnote?: string }) {
  return (
    <div className="flex flex-col gap-2 rounded-panel border border-rule bg-paper px-5 py-4">
      <span className="text-sm font-semibold text-slate">{label}</span>
      <span className="font-serif text-2xl font-semibold text-ink tabular">{value}</span>
      {footnote && <span className="text-sm text-slate">{footnote}</span>}
    </div>
  )
}

/* ---------------------------------- Metrics ---------------------------------- */

function MetricsTab() {
  const [range, setRange] = useState<MonitoringRange>('1h')
  const summary = useQuery({
    queryKey: ['admin', 'monitoring', 'summary'],
    queryFn: ({ signal }) => api.admin.monitoringSummary(signal),
    refetchInterval: 10_000,
    retry: false,
  })
  const series = useQuery({
    queryKey: ['admin', 'monitoring', 'series', range],
    queryFn: ({ signal }) => api.admin.monitoringSeries(range, signal),
    refetchInterval: 15_000,
    retry: false,
  })

  const failure = summary.error ?? series.error
  if (failure) {
    return (
      <Panel>
        <Unavailable
          error={failure}
          title={UNAVAILABLE_TITLE}
          icon={Activity}
          onRetry={() => {
            void summary.refetch()
            void series.refetch()
          }}
        />
      </Panel>
    )
  }

  const s = summary.data
  const data = series.data?.series
  const latest = (name: Parameters<typeof lastValue>[0]) => lastValue(name)
  const rows = (names: Parameters<typeof seriesToChartData>[1]) => (data ? seriesToChartData(data, names) : [])
  const cache = rows(['cache_hit_ratio']).map(({ t, cache_hit_ratio }) =>
    cache_hit_ratio === undefined ? { t } : { t, cache_hit_ratio: cache_hit_ratio * 100 },
  )

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4" aria-label="Current figures" role="group">
        {s ? (
          <>
            <Metric label="Requests per second" value={formatRate(s.requests_per_second)} footnote="Across all replicas" />
            <Metric label="Error rate" value={s.error_rate === null ? 'n/a' : formatPercent(s.error_rate)} footnote="Responses with a 5xx status" />
            <Metric label="Latency p95" value={formatMs(s.p95_ms)} footnote="95% of requests are faster" />
            <Metric label="In flight" value={s.in_flight === null ? 'n/a' : String(Math.round(s.in_flight))} footnote="Requests being served now" />
            <Metric label="Cache hit ratio" value={s.cache_hit_ratio === null ? 'n/a' : formatPercent(s.cache_hit_ratio)} footnote="Catalogue reads served from Redis" />
            <Metric label="Rate limited" value={formatRate(s.rate_limited_per_minute, '/min')} footnote="Requests answered with 429" />
            <Metric label="Replicas up" value={s.replicas_up === null ? 'n/a' : String(s.replicas_up)} footnote="Scraped by Prometheus" />
            <Metric
              label="Enrollments"
              value={formatRate(s.enrollments_per_minute.created, '/min')}
              footnote={`${formatRate(s.enrollments_per_minute.duplicate, '')} duplicate, ${formatRate(s.enrollments_per_minute.full, '')} full per min`}
            />
          </>
        ) : (
          Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-[124px] rounded-panel" />)
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <span id="range-label" className="text-sm font-semibold text-ink">Time range</span>
        <div role="group" aria-labelledby="range-label" className="inline-flex rounded-control border border-rule-strong bg-paper p-0.5">
          {RANGES.map((r) => (
            <button
              key={r.value}
              type="button"
              aria-pressed={range === r.value}
              onClick={() => setRange(r.value)}
              className={cn(
                'h-10 min-w-11 rounded-[4px] px-3 text-sm font-semibold transition-colors',
                range === r.value ? 'bg-ink text-paper' : 'text-slate hover:bg-chalk hover:text-ink',
              )}
            >
              {r.value}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel>
          <PanelHeader title="Requests per second" description="Errors are the dashed line" />
          <div className="px-3 py-4">
            {data ? (
              <TimeSeriesChart
                label={`Requests per second over the last ${range}, latest ${formatRate(latest(data.rps))}, errors ${formatRate(latest(data.errors))}`}
                data={rows(['rps', 'errors'])}
                kind="area"
                yFormat={(v) => String(Math.round(v * 10) / 10)}
                series={[
                  { key: 'rps', label: 'Requests', color: 'var(--color-bookcloth)' },
                  { key: 'errors', label: 'Errors', color: 'var(--color-brick)', dashed: true },
                ]}
              />
            ) : (
              <Skeleton className="mx-2 h-56" />
            )}
          </div>
        </Panel>
        <Panel>
          <PanelHeader title="Latency" description="Milliseconds, from the request histogram" />
          <div className="px-3 py-4">
            {data ? (
              <TimeSeriesChart
                label={`Latency over the last ${range}, p50 ${formatMs(latest(data.p50_ms))}, p95 ${formatMs(latest(data.p95_ms))}, p99 ${formatMs(latest(data.p99_ms))}`}
                data={rows(['p50_ms', 'p95_ms', 'p99_ms'])}
                yFormat={(v) => `${Math.round(v)} ms`}
                series={[
                  { key: 'p50_ms', label: 'p50', color: 'var(--color-bookcloth)' },
                  { key: 'p95_ms', label: 'p95', color: 'var(--color-brass)', dashed: true },
                  { key: 'p99_ms', label: 'p99', color: 'var(--color-brick)' },
                ]}
              />
            ) : (
              <Skeleton className="mx-2 h-56" />
            )}
          </div>
        </Panel>
        <Panel>
          <PanelHeader title="Cache hit ratio" description="Share of cached reads that found an entry" />
          <div className="px-3 py-4">
            {data ? (
              <TimeSeriesChart
                label={`Cache hit ratio over the last ${range}, latest ${latest(data.cache_hit_ratio) === null ? 'n/a' : formatPercent(latest(data.cache_hit_ratio) as number)}`}
                data={cache}
                yFormat={(v) => `${Math.round(v)}%`}
                yDomain={[0, 100]}
                series={[{ key: 'cache_hit_ratio', label: 'Hit ratio', color: 'var(--color-cloth-blue)' }]}
              />
            ) : (
              <Skeleton className="mx-2 h-56" />
            )}
          </div>
        </Panel>
        <Panel>
          <PanelHeader title="Requests in flight" description="Requests being served at each moment" />
          <div className="px-3 py-4">
            {data ? (
              <TimeSeriesChart
                label={`Requests in flight over the last ${range}, latest ${latest(data.in_flight) ?? 'n/a'}`}
                data={rows(['in_flight'])}
                kind="step"
                series={[{ key: 'in_flight', label: 'In flight', color: 'var(--color-spine-plum)' }]}
              />
            ) : (
              <Skeleton className="mx-2 h-56" />
            )}
          </div>
        </Panel>
      </div>
    </div>
  )
}

/* ----------------------------------- Logs ------------------------------------ */

const LEVEL_TONE = { INFO: 'neutral', WARNING: 'brass', ERROR: 'brick' } as const

function LogRow({ line, onOpenTrace }: { line: LogLine; onOpenTrace: (id: string) => void }) {
  return (
    <li className="grid gap-x-3 gap-y-1 border-b border-rule px-4 py-2.5 last:border-b-0 sm:grid-cols-[96px_84px_1fr]">
      <time className="font-mono text-xs text-slate tabular sm:pt-0.5">{formatLogTime(line.ts_ns)}</time>
      <span>
        {line.level ? <Badge tone={LEVEL_TONE[line.level]}>{line.level}</Badge> : <Badge>No level</Badge>}
      </span>
      <div className="min-w-0">
        <pre className="font-mono text-[13px] leading-5 break-words whitespace-pre-wrap text-ink">{line.message}</pre>
        {(line.request_id || hasTrace(line.trace_id)) && (
          <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate">
            {line.request_id && (
              <span>
                Request <span className="font-mono">{line.request_id}</span>
              </span>
            )}
            {hasTrace(line.trace_id) && (
              <button
                type="button"
                onClick={() => onOpenTrace(line.trace_id as string)}
                aria-label={`Open trace ${line.trace_id}`}
                className="-my-2 inline-flex h-11 items-center rounded-control font-mono font-semibold text-bookcloth underline-offset-2 hover:underline"
              >
                Trace {(line.trace_id as string).slice(0, 8)}
              </button>
            )}
          </p>
        )}
      </div>
    </li>
  )
}

function LogsTab({ onOpenTrace }: { onOpenTrace: (id: string) => void }) {
  const [service, setService] = useState('server')
  const [level, setLevel] = useState('')
  const [text, setText] = useState('')
  const [live, setLive] = useState(false)
  const q = useDebounce(text.trim(), 400)

  const logs = useQuery({
    queryKey: ['admin', 'monitoring', 'logs', service, level, q],
    queryFn: ({ signal }) => api.admin.monitoringLogs({ service, level, q }, signal),
    refetchInterval: live ? 3_000 : false,
    retry: false,
  })

  return (
    <Panel>
      <div className="flex flex-wrap items-end gap-x-4 gap-y-3 border-b border-rule px-4 py-4">
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-ink">
          Service
          <Select value={service} onChange={(e) => setService(e.target.value)} className="w-40">
            {LOG_SERVICES.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </Select>
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-ink">
          Level
          <Select value={level} onChange={(e) => setLevel(e.target.value)} className="w-36">
            <option value="">All</option>
            {LOG_LEVELS.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </Select>
        </label>
        <label className="flex min-w-48 flex-1 flex-col gap-1.5 text-sm font-semibold text-ink">
          Search text
          <span className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate" aria-hidden />
            <Input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Message contains" className="pl-9" />
          </span>
        </label>
        <div className="w-full sm:w-48">
          <Switch label="Live" description="Refresh every 3 seconds" checked={live} onChange={setLive} />
        </div>
      </div>

      {logs.isError ? (
        <Unavailable error={logs.error} title={UNAVAILABLE_TITLE} icon={Activity} onRetry={() => logs.refetch()} />
      ) : !logs.data ? (
        <Skeleton className="m-4 h-64" />
      ) : logs.data.length === 0 ? (
        <EmptyState icon={Search} title="No log lines">
          Nothing from {service} matched in the last 15 minutes. Widen the filters or send some traffic to the site.
        </EmptyState>
      ) : (
        <ol aria-label={`Log lines from ${service}, newest first`} className="max-h-[640px] overflow-y-auto">
          {logs.data.map((line, i) => (
            <LogRow key={`${line.ts_ns}-${i}`} line={line} onOpenTrace={onOpenTrace} />
          ))}
        </ol>
      )}
    </Panel>
  )
}

/* ---------------------------------- Traces ----------------------------------- */

function Tags({ tags }: { tags: TraceSpan['tags'] }) {
  const entries = Object.entries(tags)
  if (!entries.length) return null
  return (
    <ul aria-label="Tags" className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate">
      {entries.map(([key, value]) => (
        <li key={key} className="max-w-full">
          <span className="font-semibold">{key}</span> <span className="font-mono break-all">{truncate(String(value), 80)}</span>
        </li>
      ))}
    </ul>
  )
}

function SpanRow({ span, total }: { span: TraceSpan; total: number }) {
  const bar = waterfallLayout(span, total)
  const color = serviceColor(span.service)
  return (
    <li className="border-b border-rule px-4 py-2.5 last:border-b-0">
      <div className="grid grid-cols-[minmax(180px,2fr)_minmax(200px,3fr)_72px] items-center gap-3">
        <div className="min-w-0" style={{ paddingLeft: span.depth * 14 }}>
          <p className="flex items-center gap-2 text-xs text-slate">
            <span className="size-2.5 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
            <span className="truncate">{span.service}</span>
            {span.error && <Badge tone="brick">Error</Badge>}
          </p>
          <p className={cn('truncate text-sm font-semibold', span.error ? 'text-brick-strong' : 'text-ink')} title={span.name}>
            {span.name}
          </p>
        </div>
        <div className="relative h-5 rounded-[3px] bg-chalk" aria-hidden>
          <div
            className="absolute inset-y-0 rounded-[3px]"
            style={{
              left: `${bar.left}%`,
              width: `${bar.width}%`,
              background: span.error
                ? `repeating-linear-gradient(135deg, var(--color-brick) 0 4px, var(--color-brick-strong) 4px 8px)`
                : color,
              boxShadow: span.error ? 'inset 0 0 0 1.5px var(--color-brick-strong)' : undefined,
            }}
          />
        </div>
        <span className="text-right text-sm text-ink tabular">{formatMs(span.duration_ms)}</span>
      </div>
      <div style={{ paddingLeft: span.depth * 14 }}>
        <Tags tags={span.tags} />
      </div>
    </li>
  )
}

function Waterfall({ traceId }: { traceId: string }) {
  const trace = useQuery({
    queryKey: ['admin', 'monitoring', 'trace', traceId],
    queryFn: ({ signal }) => api.admin.monitoringTrace(traceId, signal),
    retry: false,
  })
  return (
    <Panel aria-label="Trace waterfall">
      <PanelHeader
        title="Trace waterfall"
        description={trace.data ? `${trace.data.spans.length} spans, ${formatMs(trace.data.duration_ms)} in total` : undefined}
        action={<span className="font-mono text-xs break-all text-slate">{traceId}</span>}
      />
      {trace.isError ? (
        <Unavailable error={trace.error} title={UNAVAILABLE_TITLE} icon={Activity} onRetry={() => trace.refetch()} />
      ) : !trace.data ? (
        <Skeleton className="m-4 h-48" />
      ) : (
        <div className="overflow-x-auto">
          <ol aria-label="Spans" className="min-w-[640px]">
            {trace.data.spans.map((span) => (
              <SpanRow key={span.span_id} span={span} total={trace.data.duration_ms} />
            ))}
          </ol>
        </div>
      )}
    </Panel>
  )
}

function TracesTab({ selected, onSelect }: { selected: string | null; onSelect: (id: string) => void }) {
  const traces = useQuery({
    queryKey: ['admin', 'monitoring', 'traces'],
    queryFn: ({ signal }) => api.admin.monitoringTraces(signal),
    retry: false,
  })

  return (
    <div className="flex flex-col gap-6">
      <Panel>
        <PanelHeader
          title="Recent traces"
          description="Newest first, from the last hour"
          action={
            <Button variant="secondary" size="sm" onClick={() => traces.refetch()} loading={traces.isFetching}>
              {!traces.isFetching && <RefreshCw className="size-4" aria-hidden />}
              Refresh
            </Button>
          }
        />
        {traces.isError ? (
          <Unavailable error={traces.error} title={UNAVAILABLE_TITLE} icon={Activity} onRetry={() => traces.refetch()} />
        ) : !traces.data ? (
          <Skeleton className="m-4 h-48" />
        ) : traces.data.length === 0 ? (
          <EmptyState icon={Activity} title="No traces yet">
            Open the public site or call the API, then refresh. Traces appear within a few seconds.
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-rule text-left text-slate">
                  <th scope="col" className="px-5 py-2.5 font-semibold">Trace</th>
                  <th scope="col" className="px-5 py-2.5 font-semibold">Services</th>
                  <th scope="col" className="px-5 py-2.5 text-right font-semibold">Spans</th>
                  <th scope="col" className="px-5 py-2.5 text-right font-semibold">Duration</th>
                  <th scope="col" className="px-5 py-2.5 font-semibold">Status</th>
                  <th scope="col" className="px-5 py-2.5 text-right font-semibold">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {traces.data.map((t) => (
                  <tr key={t.trace_id} className={cn('transition-colors hover:bg-chalk/70', selected === t.trace_id && 'bg-brass-tint/50')}>
                    <th scope="row" className="px-5 py-1 text-left font-normal">
                      <button
                        type="button"
                        onClick={() => onSelect(t.trace_id)}
                        aria-current={selected === t.trace_id || undefined}
                        aria-label={`Open trace ${t.name}`}
                        className="-mx-2 inline-flex min-h-11 items-center rounded-control px-2 text-left font-semibold text-bookcloth hover:underline"
                      >
                        {t.name}
                      </button>
                    </th>
                    <td className="px-5 py-3 text-slate">{t.services.join(', ')}</td>
                    <td className="px-5 py-3 text-right tabular">{t.spans}</td>
                    <td className="px-5 py-3 text-right tabular">{formatMs(t.duration_ms)}</td>
                    <td className="px-5 py-3">
                      <Badge tone={t.error ? 'brick' : 'green'}>{t.error ? 'Error' : 'OK'}</Badge>
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap text-slate tabular">{formatClock(t.start_ms, true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {selected && <Waterfall traceId={selected} />}
    </div>
  )
}

/* ----------------------------------- Page ------------------------------------ */

export default function Monitoring() {
  const [tab, setTab] = useState<TabId>('metrics')
  const [traceId, setTraceId] = useState<string | null>(null)

  const openTrace = (id: string) => {
    setTraceId(id)
    setTab('traces')
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Monitoring" description="Request metrics, logs and traces from the running stack." />
      <Tabs prefix={PREFIX} label="Monitoring views" items={TABS} value={tab} onChange={setTab} />
      <TabPanel prefix={PREFIX} id={tab}>
        {tab === 'metrics' && <MetricsTab />}
        {tab === 'logs' && <LogsTab onOpenTrace={openTrace} />}
        {tab === 'traces' && <TracesTab selected={traceId} onSelect={setTraceId} />}
      </TabPanel>
    </div>
  )
}

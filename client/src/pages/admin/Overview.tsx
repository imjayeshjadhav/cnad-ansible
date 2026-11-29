import { useQuery } from '@tanstack/react-query'
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react'
import { Link } from 'react-router-dom'
import { CategoryBars } from '@/components/charts/CategoryBars'
import { EnrollmentTrend } from '@/components/charts/EnrollmentTrend'
import { PageHeader } from '@/components/PageHeader'
import { SeatMeter } from '@/components/SeatMeter'
import { StatTile } from '@/components/StatTile'
import { ErrorState } from '@/components/States'
import { Badge, Panel, PanelHeader, Skeleton } from '@/components/ui/misc'
import { api } from '@/lib/api'
import { spineColor } from '@/lib/categories'
import { engineLabel, formatPercent, formatRelative, formatUptime, percentChange, plural } from '@/lib/format'
import { cn } from '@/lib/utils'

function Trend({ current, previous }: { current: number; previous: number }) {
  const change = percentChange(current, previous)
  if (change === null) return <span>{plural(current, 'enrollment')} in the last 7 days</span>
  const Icon = change > 0.005 ? ArrowUpRight : change < -0.005 ? ArrowDownRight : Minus
  return (
    <span className="inline-flex items-center gap-1">
      <span
        className={cn(
          'inline-flex items-center gap-0.5 font-semibold tabular',
          change > 0.005 ? 'text-bookcloth' : change < -0.005 ? 'text-brick' : 'text-slate',
        )}
      >
        <Icon className="size-4" aria-hidden />
        {formatPercent(Math.abs(change))}
      </span>
      <span>vs the previous 7 days</span>
    </span>
  )
}

function SystemHealth() {
  const { data, isError } = useQuery({ queryKey: ['readyz'], queryFn: api.readiness, refetchInterval: 15_000, retry: false })
  const rows: [string, string][] = data
    ? [
        ['Web node', data.served_by],
        ['Database', `${engineLabel(data.database.engine)} on ${data.database.host}`],
        ['Query latency', `${data.database.latency_ms} ms`],
        ['Uptime', formatUptime(data.uptime_seconds)],
        ['Version', data.version],
      ]
    : []
  const ok = data?.database.connected
  return (
    <Panel className="flex flex-col">
      <PanelHeader
        title="System health"
        description="Readiness probe, checked every 15 seconds"
        action={
          <Badge tone={isError || (data && !ok) ? 'brick' : ok ? 'green' : 'neutral'}>
            {isError ? 'Unreachable' : !data ? 'Checking' : ok ? 'Ready' : 'Degraded'}
          </Badge>
        }
      />
      {isError ? (
        <p className="px-5 py-6 text-sm text-slate">The API did not respond. Check the Gunicorn service on the web node.</p>
      ) : (
        <dl className="divide-y divide-rule px-5">
          {(data ? rows : Array.from({ length: 5 }, () => ['', ''] as [string, string])).map(([term, detail], i) => (
            <div key={term || i} className="flex items-center justify-between gap-4 py-3 text-sm">
              <dt className="text-slate">{term || <Skeleton className="h-4 w-20" />}</dt>
              <dd className="truncate font-semibold text-ink tabular">{detail || <Skeleton className="h-4 w-24" />}</dd>
            </div>
          ))}
        </dl>
      )}
    </Panel>
  )
}

export default function Overview() {
  const stats = useQuery({ queryKey: ['admin', 'stats'], queryFn: ({ signal }) => api.admin.stats(signal), refetchInterval: 60_000 })

  if (stats.isError) return <ErrorState error={stats.error} onRetry={() => stats.refetch()} />

  const data = stats.data
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Overview" description="Enrollment activity for the current term." />

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {data ? (
          <>
            <StatTile label="Students" value={data.totals.students} footnote="Registered on LearnHub" />
            <StatTile label="Courses" value={data.totals.courses} footnote={<Link to="/admin/courses" className="font-semibold text-bookcloth hover:underline">Manage courses</Link>} />
            <StatTile label="Enrollments" value={data.totals.enrollments} footnote={<Trend current={data.totals.last_7_days} previous={data.totals.prev_7_days} />} />
            <StatTile label="Average seat fill" value={data.totals.avg_fill_rate} format={formatPercent} footnote="Across all courses" />
          </>
        ) : (
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[124px] rounded-panel" />)
        )}
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Panel className="xl:col-span-2">
          <PanelHeader title="Enrollments, last 30 days" description={data ? `${plural(data.daily.reduce((s, d) => s + d.count, 0), 'enrollment')} this month` : undefined} />
          <div className="px-3 pt-4 pb-3">{data ? <EnrollmentTrend data={data.daily} /> : <Skeleton className="mx-2 h-64" />}</div>
        </Panel>
        <Panel>
          <PanelHeader title="By category" description="Share of all enrollments" />
          <div className="px-5 py-5">{data ? <CategoryBars data={data.by_category} /> : <Skeleton className="h-64" />}</div>
        </Panel>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Panel className="xl:col-span-2">
          <PanelHeader title="Seat fill by course" description="Highest demand first" />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="border-b border-rule text-left text-slate">
                  <th scope="col" className="px-5 py-2.5 font-semibold">Course</th>
                  <th scope="col" className="px-5 py-2.5 font-semibold">Seats taken</th>
                  <th scope="col" className="w-20 px-5 py-2.5 text-right font-semibold">Fill</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {(data?.course_fill ?? []).slice(0, 8).map((row) => (
                  <tr key={row.course_id} className="transition-colors hover:bg-chalk/70">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <span className="h-8 w-1 shrink-0 rounded-full" style={{ background: spineColor(row.category) }} aria-hidden />
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-ink">{row.title}</p>
                          <p className="text-slate tabular">{row.code}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3">
                      <SeatMeter enrolled={row.enrolled} capacity={row.capacity} variant="compact" />
                    </td>
                    <td className="px-5 py-3 text-right font-semibold tabular">{formatPercent(row.fill_rate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!data && <Skeleton className="m-5 h-64" />}
          </div>
        </Panel>
        <SystemHealth />
      </div>

      <Panel>
        <PanelHeader
          title="Recent enrollments"
          action={<Link to="/admin/enrollments" className="rounded-control text-sm font-semibold text-bookcloth hover:underline">View all enrollments</Link>}
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-rule text-left text-slate">
                <th scope="col" className="px-5 py-2.5 font-semibold">Student</th>
                <th scope="col" className="px-5 py-2.5 font-semibold">Course</th>
                <th scope="col" className="px-5 py-2.5 font-semibold">Status</th>
                <th scope="col" className="px-5 py-2.5 text-right font-semibold">When</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {(data?.recent ?? []).map((e) => (
                <tr key={e.enrollment_id} className="transition-colors hover:bg-chalk/70">
                  <td className="px-5 py-3">
                    <p className="font-semibold text-ink">{e.student.name}</p>
                    <p className="text-slate">{e.student.email}</p>
                  </td>
                  <td className="px-5 py-3">
                    <span className="font-semibold tabular">{e.course.code}</span> <span className="text-slate">{e.course.title}</span>
                  </td>
                  <td className="px-5 py-3">
                    <Badge tone={e.status === 'active' ? 'green' : 'neutral'}>{e.status === 'active' ? 'In progress' : 'Completed'}</Badge>
                  </td>
                  <td className="px-5 py-3 text-right whitespace-nowrap text-slate tabular">{formatRelative(e.enrollment_date)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!data && <Skeleton className="m-5 h-48" />}
        </div>
      </Panel>
    </div>
  )
}

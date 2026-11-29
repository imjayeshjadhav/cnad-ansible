import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipProps } from 'recharts'
import { formatShortDate, plural } from '@/lib/format'

function TrendTooltip({ active, payload }: TooltipProps<number, string>) {
  if (!active || !payload?.length) return null
  const point = payload[0].payload as { date: string; count: number }
  return (
    <div className="rounded-control border border-rule bg-paper px-3 py-2 shadow-lift">
      <p className="text-xs text-slate">{formatShortDate(point.date)}</p>
      <p className="text-sm font-semibold text-ink tabular">{plural(point.count, 'enrollment')}</p>
    </div>
  )
}

export function EnrollmentTrend({ data }: { data: { date: string; count: number }[] }) {
  const total = data.reduce((sum, d) => sum + d.count, 0)
  return (
    <figure className="h-64 w-full" aria-label={`Daily enrollments over the last 30 days, ${total} in total`}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
          <defs>
            <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-bookcloth)" stopOpacity={0.22} />
              <stop offset="100%" stopColor="var(--color-bookcloth)" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--color-rule)" />
          <XAxis
            dataKey="date"
            tickFormatter={formatShortDate}
            tickLine={false}
            axisLine={{ stroke: 'var(--color-rule-strong)' }}
            tick={{ fill: 'var(--color-slate)', fontSize: 12 }}
            interval={6}
            tickMargin={8}
          />
          <YAxis
            allowDecimals={false}
            tickLine={false}
            axisLine={false}
            tick={{ fill: 'var(--color-slate)', fontSize: 12 }}
            width={44}
          />
          <Tooltip content={<TrendTooltip />} cursor={{ stroke: 'var(--color-rule-strong)', strokeDasharray: '3 3' }} />
          <Area
            type="monotone"
            dataKey="count"
            stroke="var(--color-bookcloth)"
            strokeWidth={2}
            fill="url(#trendFill)"
            activeDot={{ r: 4, fill: 'var(--color-bookcloth)', stroke: 'var(--color-paper)', strokeWidth: 2 }}
            animationDuration={600}
          />
        </AreaChart>
      </ResponsiveContainer>
    </figure>
  )
}

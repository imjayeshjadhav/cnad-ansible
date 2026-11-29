import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipProps,
} from 'recharts'
import { formatClock } from '@/lib/monitoring'

export interface ChartSeries {
  key: string
  label: string
  color: string
  /** Dashed lines keep two series apart without relying on colour alone. */
  dashed?: boolean
}

interface Props {
  /** Summary read by screen readers, for example "Requests per second, latest 12.4". */
  label: string
  data: { t: number }[]
  series: ChartSeries[]
  kind?: 'line' | 'area' | 'step'
  stacked?: boolean
  yFormat?: (value: number) => string
  yDomain?: [number | 'auto', number | 'auto']
  withSeconds?: boolean
  height?: number
}

function makeTooltip(series: ChartSeries[], yFormat: (value: number) => string, withSeconds: boolean) {
  return function ChartTooltip({ active, payload, label }: TooltipProps<number, string>) {
    if (!active || !payload?.length) return null
    return (
      <div className="rounded-control border border-rule bg-paper px-3 py-2 shadow-lift">
        <p className="text-xs text-slate tabular">{formatClock(Number(label), withSeconds)}</p>
        {payload.map((item) => (
          <p key={String(item.dataKey)} className="text-sm font-semibold text-ink tabular">
            {series.find((s) => s.key === item.dataKey)?.label ?? item.name}: {typeof item.value === 'number' ? yFormat(item.value) : 'n/a'}
          </p>
        ))}
      </div>
    )
  }
}

export function TimeSeriesChart({
  label,
  data,
  series,
  kind = 'line',
  stacked = false,
  yFormat = (v) => String(Math.round(v * 10) / 10),
  yDomain,
  withSeconds = false,
  height = 224,
}: Props) {
  const axis = {
    tickLine: false,
    tick: { fill: 'var(--color-slate)', fontSize: 12 },
  }
  const common = { data, margin: { top: 8, right: 8, bottom: 0, left: 0 } }
  const parts = (
    <>
      <CartesianGrid vertical={false} stroke="var(--color-rule)" />
      <XAxis
        dataKey="t"
        type="number"
        scale="time"
        domain={['dataMin', 'dataMax']}
        tickFormatter={(t: number) => formatClock(t, withSeconds)}
        axisLine={{ stroke: 'var(--color-rule-strong)' }}
        minTickGap={48}
        tickMargin={8}
        {...axis}
      />
      <YAxis axisLine={false} width={52} tickFormatter={yFormat} domain={yDomain} {...axis} />
      <Tooltip
        content={makeTooltip(series, yFormat, withSeconds)}
        cursor={{ stroke: 'var(--color-rule-strong)', strokeDasharray: '3 3' }}
      />
    </>
  )

  return (
    <figure className="m-0 w-full" aria-label={label}>
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          {kind === 'area' ? (
            <AreaChart {...common}>
              {parts}
              {series.map((s) => (
                <Area
                  key={s.key}
                  dataKey={s.key}
                  name={s.label}
                  type="monotone"
                  stackId={stacked ? 'stack' : undefined}
                  stroke={s.color}
                  strokeWidth={2}
                  fill={s.color}
                  fillOpacity={stacked ? 0.55 : 0.15}
                  isAnimationActive={false}
                />
              ))}
            </AreaChart>
          ) : (
            <LineChart {...common}>
              {parts}
              {series.map((s) => (
                <Line
                  key={s.key}
                  dataKey={s.key}
                  name={s.label}
                  type={kind === 'step' ? 'stepAfter' : 'monotone'}
                  stroke={s.color}
                  strokeWidth={2}
                  strokeDasharray={s.dashed ? '5 4' : undefined}
                  dot={false}
                  activeDot={{ r: 4, stroke: 'var(--color-paper)', strokeWidth: 2 }}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>
      <figcaption className="mt-2 flex flex-wrap gap-x-4 gap-y-1 px-2 text-xs text-slate">
        {series.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5">
            <svg width="18" height="8" aria-hidden>
              <line x1="0" y1="4" x2="18" y2="4" stroke={s.color} strokeWidth="3" strokeDasharray={s.dashed ? '5 3' : undefined} />
            </svg>
            {s.label}
          </span>
        ))}
      </figcaption>
    </figure>
  )
}

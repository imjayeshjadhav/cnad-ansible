import { spineColor } from '@/lib/categories'
import { formatNumber, formatPercent } from '@/lib/format'

/** Horizontal bars with direct labels, so the reading never depends on colour. */
export function CategoryBars({ data }: { data: { category: string; count: number }[] }) {
  const total = data.reduce((sum, d) => sum + d.count, 0) || 1
  const max = Math.max(...data.map((d) => d.count), 1)
  return (
    <ul className="flex flex-col gap-4" aria-label="Enrollments by category">
      {data.map((row) => (
        <li key={row.category}>
          <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
            <span className="font-semibold text-ink">{row.category}</span>
            <span className="text-slate tabular">
              {formatNumber(row.count)} <span className="text-slate/70">({formatPercent(row.count / total)})</span>
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-chalk">
            <div
              className="h-full rounded-full transition-[width] duration-700 ease-out"
              style={{ width: `${(row.count / max) * 100}%`, background: spineColor(row.category) }}
            />
          </div>
        </li>
      ))}
    </ul>
  )
}

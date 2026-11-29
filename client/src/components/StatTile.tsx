import type { ReactNode } from 'react'
import { useCountUp } from '@/hooks/useCountUp'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'

interface StatTileProps {
  label: string
  value: number
  format?: (value: number) => string
  footnote?: ReactNode
  className?: string
}

export function StatTile({ label, value, format, footnote, className }: StatTileProps) {
  const animated = useCountUp(value)
  const shown = format ? format(animated) : formatNumber(Math.round(animated))
  return (
    <div className={cn('flex flex-col gap-2 rounded-panel border border-rule bg-paper px-5 py-4', className)}>
      <span className="text-sm font-semibold text-slate">{label}</span>
      <span className="font-serif text-2xl font-semibold text-ink tabular" aria-label={format ? format(value) : formatNumber(value)}>
        {shown}
      </span>
      {footnote && <div className="text-sm text-slate">{footnote}</div>}
    </div>
  )
}

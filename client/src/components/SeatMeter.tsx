import { seatLevel } from '@/lib/categories'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'

const fillColor = { open: 'bg-bookcloth', few: 'bg-brass', full: 'bg-brick' } as const

interface SeatMeterProps {
  enrolled: number
  capacity: number
  /** "label" shows the sentence; "compact" shows enrolled/capacity for tables. */
  variant?: 'label' | 'compact' | 'bare'
  className?: string
}

export function SeatMeter({ enrolled, capacity, variant = 'label', className }: SeatMeterProps) {
  const seatsLeft = Math.max(capacity - enrolled, 0)
  const level = seatLevel(seatsLeft, capacity)
  const ratio = capacity ? Math.min(enrolled / capacity, 1) : 0

  const text =
    level === 'full'
      ? 'Course full'
      : `${formatNumber(seatsLeft)} of ${formatNumber(capacity)} seats left`

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {variant === 'label' && (
        <span
          className={cn(
            'text-sm tabular',
            level === 'open' && 'text-slate',
            level === 'few' && 'font-semibold text-brass-text',
            level === 'full' && 'font-semibold text-brick',
          )}
        >
          {text}
        </span>
      )}
      <div className="flex items-center gap-3">
        <div
          className="h-1.5 flex-1 overflow-hidden rounded-full bg-rule"
          role="meter"
          aria-valuemin={0}
          aria-valuemax={capacity}
          aria-valuenow={enrolled}
          aria-label={`${enrolled} of ${capacity} seats taken`}
        >
          <div
            className={cn('h-full rounded-full transition-[width] duration-500 ease-out', fillColor[level])}
            style={{ width: `${ratio * 100}%` }}
          />
        </div>
        {variant === 'compact' && (
          <span className="w-16 text-right text-sm text-slate tabular">
            {enrolled}/{capacity}
          </span>
        )}
      </div>
    </div>
  )
}

import { Loader2 } from 'lucide-react'
import { useId } from 'react'
import { cn } from '@/lib/utils'

/** A labelled on/off switch. The visible label names it for assistive tech. */
export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled,
  busy,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  description?: string
  disabled?: boolean
  busy?: boolean
}) {
  const labelId = useId()
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <span id={labelId} className="text-sm font-semibold text-ink">{label}</span>
        {description && <p className="mt-0.5 text-sm text-slate">{description}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        disabled={disabled || busy}
        onClick={() => onChange(!checked)}
        className="group -my-2 grid h-11 w-14 shrink-0 place-items-center"
      >
        <span
          className={cn(
            'relative h-7 w-12 rounded-full border transition-colors duration-150',
            checked ? 'border-bookcloth bg-bookcloth' : 'border-rule-strong bg-chalk',
            'group-disabled:opacity-60',
          )}
        >
          <span
            className={cn(
              'absolute top-0.5 left-0.5 grid size-[22px] place-items-center rounded-full bg-paper shadow-sm transition-transform duration-150 motion-reduce:transition-none',
              checked ? 'translate-x-5' : 'translate-x-0',
            )}
          >
            {busy && <Loader2 className="size-3.5 animate-spin text-slate" aria-hidden />}
          </span>
        </span>
      </button>
    </div>
  )
}

import * as TooltipPrimitive from '@radix-ui/react-tooltip'
import type { HTMLAttributes, ReactNode } from 'react'
import { cn } from '@/lib/utils'

export function Panel({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return <section className={cn('rounded-panel border border-rule bg-paper', className)} {...props} />
}

export function PanelHeader({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-rule px-5 py-4">
      <div>
        <h2 className="font-sans text-base font-semibold text-ink">{title}</h2>
        {description && <p className="mt-0.5 text-sm text-slate">{description}</p>}
      </div>
      {action}
    </div>
  )
}

type Tone = 'neutral' | 'green' | 'brass' | 'brick'
const tones: Record<Tone, string> = {
  neutral: 'bg-chalk text-slate border-rule',
  green: 'bg-bookcloth-tint text-bookcloth-strong border-bookcloth/20',
  brass: 'bg-brass-tint text-brass-text border-brass/25',
  brick: 'bg-brick-tint text-brick-strong border-brick/20',
}

export function Badge({ tone = 'neutral', className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap', tones[tone], className)}>
      {children}
    </span>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-control bg-rule/70', className)} aria-hidden />
}

export function Tooltip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <TooltipPrimitive.Root delayDuration={300}>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          sideOffset={6}
          className="z-50 rounded-control bg-ink px-2.5 py-1.5 text-xs font-medium text-paper shadow-overlay data-[state=delayed-open]:animate-fade-in"
        >
          {label}
          <TooltipPrimitive.Arrow className="fill-ink" />
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  )
}

export const TooltipProvider = TooltipPrimitive.Provider

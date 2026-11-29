import type { LucideIcon } from 'lucide-react'
import { AlertTriangle } from 'lucide-react'
import type { ReactNode } from 'react'
import { ApiError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Button } from './ui/button'

export function EmptyState({
  icon: Icon,
  title,
  children,
  action,
  className,
}: {
  icon: LucideIcon
  title: string
  children?: ReactNode
  action?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col items-center px-6 py-14 text-center', className)}>
      <span className="grid size-12 place-items-center rounded-full bg-chalk text-slate">
        <Icon className="size-6" aria-hidden />
      </span>
      <h3 className="mt-4 font-sans text-lg font-semibold">{title}</h3>
      {children && <p className="mt-1 max-w-sm text-base text-slate">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function ErrorState({ error, onRetry, className }: { error: unknown; onRetry?: () => void; className?: string }) {
  const message = error instanceof ApiError ? error.message : 'Something went wrong while loading this page.'
  return (
    <div className={cn('flex flex-col items-center px-6 py-14 text-center', className)} role="alert">
      <span className="grid size-12 place-items-center rounded-full bg-brick-tint text-brick">
        <AlertTriangle className="size-6" aria-hidden />
      </span>
      <h3 className="mt-4 font-sans text-lg font-semibold">Couldn't load this</h3>
      <p className="mt-1 max-w-sm text-base text-slate">{message}</p>
      {onRetry && (
        <Button variant="secondary" className="mt-5" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  )
}

export function InlineAlert({ tone = 'error', children }: { tone?: 'error' | 'success'; children: ReactNode }) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'rounded-control border px-4 py-3 text-sm',
        tone === 'error' ? 'border-brick/25 bg-brick-tint text-brick-strong' : 'border-bookcloth/25 bg-bookcloth-tint text-bookcloth-strong',
      )}
    >
      {children}
    </div>
  )
}

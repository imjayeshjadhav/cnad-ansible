import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { engineLabel } from '@/lib/format'
import { cn } from '@/lib/utils'

/**
 * Shows which server answered and whether the database is reachable.
 * During the demo this proves the request went through the web EC2 node.
 */
export function StatusBadge({ tone = 'light', className }: { tone?: 'light' | 'dark'; className?: string }) {
  const { data, isError } = useQuery({
    queryKey: ['readyz'],
    queryFn: api.readiness,
    refetchInterval: 15_000,
    retry: false,
  })

  const ready = data?.database.connected
  const label = isError
    ? 'API unreachable'
    : !data
      ? 'Checking status'
      : ready
        ? `Served by ${data.served_by}`
        : `Served by ${data.served_by}, database unavailable`

  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold',
        tone === 'light' ? 'border-rule bg-paper text-slate' : 'border-ink-line bg-ink-soft text-chalk/80',
        className,
      )}
      role="status"
    >
      <span className="relative flex size-2">
        {ready && (
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-bookcloth opacity-40 motion-reduce:hidden" />
        )}
        <span
          className={cn(
            'relative inline-flex size-2 rounded-full',
            ready ? 'bg-bookcloth' : isError || data ? 'bg-brick' : 'bg-rule-strong',
            tone === 'dark' && ready && 'bg-[#5fae8c]',
          )}
        />
      </span>
      <span className="truncate">{label}</span>
      {data && ready && <span className="font-normal">{engineLabel(data.database.engine)}</span>}
    </span>
  )
}

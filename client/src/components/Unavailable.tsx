import type { LucideIcon } from 'lucide-react'
import { ApiError } from '@/lib/api'
import { EmptyState, ErrorState } from './States'
import { Button } from './ui/button'

/**
 * A failed admin request. A 503 means a backing service is not running, so the server's own
 * message (which says how to start it) is shown as an empty state; anything else is an error.
 */
export function Unavailable({
  error,
  title,
  icon,
  onRetry,
}: {
  error: unknown
  title: string
  icon: LucideIcon
  onRetry?: () => void
}) {
  if (error instanceof ApiError && error.status === 503) {
    return (
      <EmptyState
        icon={icon}
        title={title}
        className="[&_p]:max-w-xl"
        action={
          onRetry && (
            <Button variant="secondary" onClick={onRetry}>
              Check again
            </Button>
          )
        }
      >
        {error.message}
      </EmptyState>
    )
  }
  return <ErrorState error={error} onRetry={onRetry} />
}

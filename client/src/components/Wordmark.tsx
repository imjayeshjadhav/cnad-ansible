import { cn } from '@/lib/utils'

/** Three book spines leaning on a shelf, plus the name set in the serif. */
export function Wordmark({ tone = 'ink', className }: { tone?: 'ink' | 'chalk'; className?: string }) {
  const fg = tone === 'ink' ? 'var(--color-ink)' : 'var(--color-chalk)'
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <svg viewBox="0 0 28 24" className="h-6 w-7" aria-hidden>
        <rect x="2" y="3" width="5" height="19" rx="1" fill={fg} />
        <rect x="9" y="3" width="5" height="19" rx="1" fill="var(--color-bookcloth)" />
        <rect x="17.5" y="4" width="5" height="18.5" rx="1" fill="var(--color-brass)" transform="rotate(14 20 13.25)" />
        <rect x="0" y="22" width="28" height="2" rx="1" fill={fg} opacity="0.35" />
      </svg>
      <span className="font-serif text-lg font-semibold tracking-tight" style={{ color: fg }}>
        LearnHub
      </span>
    </span>
  )
}

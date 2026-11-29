import { forwardRef, type ButtonHTMLAttributes } from 'react'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'inverse'
type Size = 'sm' | 'md' | 'lg' | 'icon'

const variants: Record<Variant, string> = {
  primary:
    'bg-bookcloth text-paper hover:bg-bookcloth-strong active:bg-bookcloth-strong disabled:bg-rule-strong disabled:text-paper',
  secondary:
    'border border-rule-strong bg-paper text-ink hover:border-slate hover:bg-chalk active:bg-rule/60 disabled:text-slate',
  ghost: 'text-ink hover:bg-ink/[0.06] active:bg-ink/10 disabled:text-slate',
  danger: 'bg-brick text-paper hover:bg-brick-strong active:bg-brick-strong disabled:bg-rule-strong',
  inverse: 'text-chalk/80 hover:bg-paper/10 hover:text-paper active:bg-paper/15',
}

const sizes: Record<Size, string> = {
  sm: 'h-9 px-3 text-sm gap-1.5',
  md: 'h-11 px-4 text-base gap-2',
  lg: 'h-12 px-5 text-base gap-2',
  icon: 'size-10 justify-center',
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  loading?: boolean
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'primary', size = 'md', loading, disabled, children, type = 'button', ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-control font-semibold whitespace-nowrap',
        'transition-colors duration-150 ease-out select-none',
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    >
      {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  ),
)
Button.displayName = 'Button'

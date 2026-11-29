import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'

const control =
  'w-full rounded-control border bg-paper px-3 text-base text-ink placeholder:text-slate/80 ' +
  'transition-[border-color,box-shadow] duration-150 ' +
  'hover:border-slate focus:border-ink focus:outline-none focus-visible:outline-none focus:ring-2 focus:ring-brass/40 ' +
  'disabled:bg-chalk disabled:text-slate'

const borderFor = (invalid?: boolean) => (invalid ? 'border-brick' : 'border-rule-strong')

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(
  ({ className, invalid, ...props }, ref) => (
    <input ref={ref} aria-invalid={invalid || undefined} className={cn(control, 'h-11', borderFor(invalid), className)} {...props} />
  ),
)
Input.displayName = 'Input'

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }>(
  ({ className, invalid, ...props }, ref) => (
    <textarea ref={ref} aria-invalid={invalid || undefined} className={cn(control, 'min-h-28 py-2.5 leading-6', borderFor(invalid), className)} {...props} />
  ),
)
Textarea.displayName = 'Textarea'

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }>(
  ({ className, invalid, children, ...props }, ref) => (
    <div className={cn('relative', className)}>
      <select
        ref={ref}
        aria-invalid={invalid || undefined}
        className={cn(control, 'h-11 appearance-none pr-9', borderFor(invalid))}
        {...props}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-slate" aria-hidden />
    </div>
  ),
)
Select.displayName = 'Select'

interface FieldProps {
  label: string
  error?: string
  hint?: string
  className?: string
  children: (props: { id: string; 'aria-describedby'?: string; invalid: boolean }) => ReactNode
}

/** Label above, hint or error below, wired up for screen readers. */
export function Field({ label, error, hint, className, children }: FieldProps) {
  const id = useId()
  const messageId = `${id}-message`
  const message = error ?? hint
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-sm font-semibold text-ink">
        {label}
      </label>
      {children({ id, 'aria-describedby': message ? messageId : undefined, invalid: Boolean(error) })}
      {message && (
        <p id={messageId} className={cn('text-sm', error ? 'text-brick' : 'text-slate')} role={error ? 'alert' : undefined}>
          {message}
        </p>
      )}
    </div>
  )
}

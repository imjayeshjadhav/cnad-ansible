import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

export interface TabItem<T extends string> {
  id: T
  label: string
}

const tabId = (prefix: string, id: string) => `${prefix}-tab-${id}`
const panelId = (prefix: string, id: string) => `${prefix}-panel-${id}`

/** Accessible tab list: roving tabindex, arrow keys, Home and End. */
export function Tabs<T extends string>({
  prefix,
  label,
  items,
  value,
  onChange,
}: {
  prefix: string
  label: string
  items: TabItem<T>[]
  value: T
  onChange: (id: T) => void
}) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({})

  const onKeyDown = (event: KeyboardEvent) => {
    const index = items.findIndex((item) => item.id === value)
    let next = index
    if (event.key === 'ArrowRight') next = (index + 1) % items.length
    else if (event.key === 'ArrowLeft') next = (index - 1 + items.length) % items.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = items.length - 1
    else return
    event.preventDefault()
    onChange(items[next].id)
    refs.current[items[next].id]?.focus()
  }

  return (
    <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className="flex gap-1 overflow-x-auto border-b border-rule">
      {items.map((item) => {
        const selected = item.id === value
        return (
          <button
            key={item.id}
            ref={(el) => {
              refs.current[item.id] = el
            }}
            role="tab"
            id={tabId(prefix, item.id)}
            type="button"
            aria-selected={selected}
            aria-controls={panelId(prefix, item.id)}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(item.id)}
            className={cn(
              'relative h-11 shrink-0 rounded-t-control px-4 text-sm font-semibold transition-colors duration-150',
              selected ? 'text-ink' : 'text-slate hover:text-ink',
            )}
          >
            {item.label}
            <span
              className={cn('absolute right-3 bottom-0 left-3 h-[3px] rounded-full bg-brass', selected ? 'opacity-100' : 'opacity-0')}
              aria-hidden
            />
          </button>
        )
      })}
    </div>
  )
}

export function TabPanel({ prefix, id, children }: { prefix: string; id: string; children: ReactNode }) {
  return (
    <div role="tabpanel" id={panelId(prefix, id)} aria-labelledby={tabId(prefix, id)} tabIndex={0} className="rounded-panel focus-visible:outline-offset-4">
      {children}
    </div>
  )
}

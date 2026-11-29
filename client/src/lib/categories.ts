/**
 * Each category gets a book-spine colour. Colour is never the only signal:
 * the category name is always printed next to it.
 */
const SPINES: Record<string, string> = {
  'Cloud Computing': 'var(--color-spine-blue)',
  DevOps: 'var(--color-spine-green)',
  'Artificial Intelligence': 'var(--color-spine-plum)',
  Databases: 'var(--color-spine-mustard)',
  'Web Development': 'var(--color-spine-oxblood)',
  Systems: 'var(--color-spine-navy)',
  Security: 'var(--color-spine-grey)',
}

const FALLBACK = [
  'var(--color-spine-blue)',
  'var(--color-spine-green)',
  'var(--color-spine-plum)',
  'var(--color-spine-mustard)',
  'var(--color-spine-oxblood)',
  'var(--color-spine-navy)',
  'var(--color-spine-grey)',
]

export function spineColor(category: string): string {
  if (SPINES[category]) return SPINES[category]
  let hash = 0
  for (const char of category) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return FALLBACK[hash % FALLBACK.length]
}

export type SeatLevel = 'open' | 'few' | 'full'

/** "few" when 15% or fewer seats remain. */
export function seatLevel(seatsLeft: number, capacity: number): SeatLevel {
  if (seatsLeft <= 0) return 'full'
  if (seatsLeft / capacity <= 0.15) return 'few'
  return 'open'
}

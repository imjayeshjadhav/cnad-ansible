import {
  engineLabel, formatDate, formatPercent, formatRelative, formatUptime, parseUtc, percentChange, plural,
} from '@/lib/format'

describe('format helpers', () => {
  it('treats API timestamps as UTC', () => {
    expect(parseUtc('2026-11-29T10:00:00').toISOString()).toBe('2026-11-29T10:00:00.000Z')
    expect(parseUtc('2026-11-29T10:00:00Z').toISOString()).toBe('2026-11-29T10:00:00.000Z')
  })

  it('formats dates for Indian English', () => {
    expect(formatDate('2026-11-29T10:00:00')).toBe('29 Nov 2026')
  })

  it('formats percentages and plurals', () => {
    expect(formatPercent(0.506)).toBe('51%')
    expect(plural(1, 'course')).toBe('1 course')
    expect(plural(1200, 'course')).toBe('1,200 courses')
  })

  it('describes relative time', () => {
    const now = new Date('2026-11-29T12:00:00Z')
    expect(formatRelative('2026-11-29T11:59:30', now)).toBe('just now')
    expect(formatRelative('2026-11-29T10:00:00', now)).toBe('2 hours ago')
    expect(formatRelative('2026-11-26T12:00:00', now)).toBe('3 days ago')
  })

  it('formats uptime compactly', () => {
    expect(formatUptime(42)).toBe('42s')
    expect(formatUptime(3720)).toBe('1 h 2 min')
    expect(formatUptime(90000)).toBe('1 d 1 h')
  })

  it('computes change, or null when there is no baseline', () => {
    expect(percentChange(128, 100)).toBeCloseTo(0.28)
    expect(percentChange(5, 0)).toBeNull()
  })

  it('names database engines the way people know them', () => {
    expect(engineLabel('mysql')).toBe('MariaDB')
    expect(engineLabel('sqlite')).toBe('SQLite')
    expect(engineLabel('oracle')).toBe('oracle')
  })
})

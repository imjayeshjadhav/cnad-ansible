import {
  decisionLabel, historyToCountChart, historyToReplicaChart, loadProgress, LOAD_PRESETS,
} from '@/lib/cluster'
import {
  formatLogTime, formatMs, formatRate, hasTrace, lastValue, serviceColor, seriesToChartData, truncate, waterfallLayout,
} from '@/lib/monitoring'
import { clusterStatus } from '../fixtures'

describe('monitoring helpers', () => {
  it('merges series by timestamp and leaves gaps for nulls', () => {
    const rows = seriesToChartData(
      {
        rps: [[2, 5], [1, 4], [3, null]],
        errors: [[1, 0.5]],
      } as never,
      ['rps', 'errors', 'p50_ms'],
    )
    expect(rows).toEqual([{ t: 1, rps: 4, errors: 0.5 }, { t: 2, rps: 5 }, { t: 3 }])
  })

  it('finds the last non-null value', () => {
    expect(lastValue([[1, 2], [2, null]])).toBe(2)
    expect(lastValue([[1, null]])).toBeNull()
    expect(lastValue(undefined)).toBeNull()
  })

  it('positions waterfall bars relative to the trace', () => {
    expect(waterfallLayout({ offset_ms: 0, duration_ms: 10 }, 10)).toEqual({ left: 0, width: 100 })
    expect(waterfallLayout({ offset_ms: 5, duration_ms: 2.5 }, 10)).toEqual({ left: 50, width: 25 })
    const tiny = waterfallLayout({ offset_ms: 9.99, duration_ms: 0 }, 10)
    expect(tiny.width).toBeGreaterThan(0)
    expect(tiny.left + tiny.width).toBeLessThanOrEqual(100)
    expect(waterfallLayout({ offset_ms: 1, duration_ms: 1 }, 0)).toEqual({ left: 0, width: 100 })
  })

  it('colours known services and falls back deterministically', () => {
    expect(serviceColor('learnhub-nginx')).toContain('spine-blue')
    expect(serviceColor('learnhub-api')).toContain('spine-green')
    expect(serviceColor('mariadb')).toContain('spine-mustard')
    expect(serviceColor('redis')).toContain('spine-oxblood')
    expect(serviceColor('worker')).toContain('spine-plum')
    expect(serviceColor('zzz')).toBe(serviceColor('zzz'))
  })

  it('formats durations, rates, times and text', () => {
    expect(formatMs(12.34)).toBe('12.3 ms')
    expect(formatMs(150)).toBe('150 ms')
    expect(formatMs(1520)).toBe('1.52 s')
    expect(formatMs(null)).toBe('n/a')
    expect(formatRate(null)).toBe('n/a')
    expect(formatRate(12.34)).toBe('12.3/s')
    expect(formatRate(250, '/min')).toBe('250/min')
    expect(formatLogTime(1795950003000000000)).toMatch(/^\d\d:\d\d:\d\d\.\d{3}$/)
    expect(truncate('abcdef', 4)).toBe('abc\u2026')
    expect(truncate('abc', 4)).toBe('abc')
  })

  it('treats "-" and empty as no trace', () => {
    expect(hasTrace('abc')).toBe(true)
    expect(hasTrace('-')).toBe(false)
    expect(hasTrace(null)).toBe(false)
  })
})

describe('cluster helpers', () => {
  it('builds stacked rows with zeros for missing hosts', () => {
    const { rows, hostnames } = historyToReplicaChart(clusterStatus().history)
    expect(hostnames).toEqual(['6ab53cd62218', 'd3cfe58f3ffa'])
    expect(rows[0]).toEqual({ t: 1795950000000, '6ab53cd62218': 10, d3cfe58f3ffa: 0 })
    expect(rows[1].d3cfe58f3ffa).toBe(11.7)
  })

  it('builds replica count rows', () => {
    expect(historyToCountChart(clusterStatus().history)).toEqual([
      { t: 1795950000000, replicas: 1 },
      { t: 1795950005000, replicas: 2 },
    ])
  })

  it('labels decisions and clamps progress', () => {
    expect(decisionLabel({ ts: 1, action: 'scale_out', from: 2, to: 3, reason: '' })).toBe('Scaled out: 2 to 3')
    expect(decisionLabel({ ts: 1, action: 'scale_in', from: 3, to: 2, reason: '' })).toBe('Scaled in: 3 to 2')
    expect(decisionLabel({ ts: 1, action: 'manual', from: 1, to: 4, reason: '' })).toBe('Manual scale: 1 to 4')
    expect(loadProgress(15, 60)).toBe(0.25)
    expect(loadProgress(90, 60)).toBe(1)
    expect(loadProgress(5, 0)).toBe(0)
    expect(LOAD_PRESETS).toHaveLength(3)
  })
})

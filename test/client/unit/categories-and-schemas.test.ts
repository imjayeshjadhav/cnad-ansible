import { seatLevel, spineColor } from '@/lib/categories'
import { courseSchema, enrollSchema } from '@/lib/schemas'

describe('spineColor', () => {
  it('uses the assigned colour for known categories', () => {
    expect(spineColor('DevOps')).toBe('var(--color-spine-green)')
  })

  it('gives unknown categories a stable colour', () => {
    expect(spineColor('Quantum Computing')).toBe(spineColor('Quantum Computing'))
    expect(spineColor('Quantum Computing')).toMatch(/^var\(--color-spine-/)
  })
})

describe('seatLevel', () => {
  it.each([
    [27, 60, 'open'],
    [9, 60, 'few'], // 15% left
    [1, 60, 'few'],
    [0, 60, 'full'],
  ])('%i of %i seats left is %s', (left, capacity, level) => {
    expect(seatLevel(left, capacity)).toBe(level)
  })
})

describe('enrollSchema', () => {
  it('accepts a valid enrollment', () => {
    expect(enrollSchema.safeParse({ name: 'Asha Rao', email: 'asha@mitaoe.ac.in' }).success).toBe(true)
  })

  it('explains what is wrong', () => {
    const result = enrollSchema.safeParse({ name: 'A', email: 'nope' })
    expect(result.success).toBe(false)
    const messages = result.error!.issues.map((i) => i.message)
    expect(messages).toContain('Enter your full name.')
    expect(messages.some((m) => m.startsWith('Enter a valid email'))).toBe(true)
  })
})

describe('courseSchema', () => {
  const valid = {
    code: 'cnd-401', title: 'Cloud', description: 'Desc', category: 'Cloud', instructor: 'Dr. X',
    difficulty: 'Advanced', duration_weeks: '12', capacity: '60',
  }

  it('upper-cases the code and coerces numbers from inputs', () => {
    const parsed = courseSchema.parse(valid)
    expect(parsed.code).toBe('CND-401')
    expect(parsed.duration_weeks).toBe(12)
    expect(parsed.capacity).toBe(60)
  })

  it.each([
    [{ code: 'CND401' }, 'code'],
    [{ capacity: '0' }, 'capacity'],
    [{ duration_weeks: '53' }, 'duration_weeks'],
    [{ difficulty: 'Expert' }, 'difficulty'],
  ])('rejects %o', (override, field) => {
    const result = courseSchema.safeParse({ ...valid, ...override })
    expect(result.success).toBe(false)
    expect(result.error!.issues[0].path).toEqual([field])
  })
})

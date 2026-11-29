import type { AdminStats, Course, Enrollment, Meta, Readiness } from '@/lib/types'

export const courses: Course[] = [
  {
    course_id: 1, code: 'CND-401', title: 'Cloud Native Application Development',
    description: 'Twelve-factor apps, health probes and automated delivery.', category: 'Cloud Computing',
    instructor: 'Dr. Anita Kulkarni', difficulty: 'Intermediate', duration_weeks: 12, capacity: 60, enrolled: 33, seats_left: 27,
  },
  {
    course_id: 2, code: 'DEV-310', title: 'Infrastructure as Code with Ansible',
    description: 'Inventories, playbooks and roles.', category: 'DevOps',
    instructor: 'Prof. Rahul Deshmukh', difficulty: 'Intermediate', duration_weeks: 8, capacity: 45, enrolled: 40, seats_left: 5,
  },
  {
    course_id: 3, code: 'DEV-410', title: 'CI/CD Pipelines',
    description: 'GitHub Actions workflows.', category: 'DevOps',
    instructor: 'Prof. Rahul Deshmukh', difficulty: 'Advanced', duration_weeks: 6, capacity: 25, enrolled: 25, seats_left: 0,
  },
]

export const meta: Meta = {
  categories: ['Cloud Computing', 'DevOps'],
  difficulties: ['Beginner', 'Intermediate', 'Advanced'],
  stats: { courses: 3, students: 70, enrollments: 300, instructors: 2 },
}

export const readiness: Readiness = {
  status: 'ready', version: '2.0.0', served_by: 'web01', uptime_seconds: 3720,
  database: { connected: true, engine: 'mysql', host: '172.31.10.20', latency_ms: 1.4, error: null },
}

export function enrollment(overrides: Partial<Enrollment> = {}): Enrollment {
  return {
    enrollment_id: 501,
    enrollment_date: '2026-11-28T10:30:00',
    status: 'active',
    student: { student_id: 9, name: 'Asha Rao', email: 'asha.rao@mitaoe.ac.in' },
    course: {
      course_id: 1, code: 'CND-401', title: 'Cloud Native Application Development', category: 'Cloud Computing',
      instructor: 'Dr. Anita Kulkarni', difficulty: 'Intermediate', duration_weeks: 12,
    },
    ...overrides,
  }
}

export const stats: AdminStats = {
  totals: { students: 70, courses: 3, enrollments: 300, avg_fill_rate: 0.506, last_7_days: 128, prev_7_days: 100 },
  daily: Array.from({ length: 30 }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, '0')}`, count: i % 7 })),
  by_category: [{ category: 'DevOps', count: 180 }, { category: 'Cloud Computing', count: 120 }],
  course_fill: courses.map((c) => ({ ...c, fill_rate: c.enrolled / c.capacity })),
  recent: [enrollment()],
}

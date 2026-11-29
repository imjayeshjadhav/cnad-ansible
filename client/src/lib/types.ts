export type Difficulty = 'Beginner' | 'Intermediate' | 'Advanced'
export type EnrollmentStatus = 'active' | 'completed'

export interface Course {
  course_id: number
  code: string
  title: string
  description: string
  category: string
  instructor: string
  difficulty: Difficulty
  duration_weeks: number
  capacity: number
  enrolled: number
  seats_left: number
}

export type CourseSummary = Pick<
  Course,
  'course_id' | 'code' | 'title' | 'category' | 'instructor' | 'difficulty' | 'duration_weeks'
>

export type CourseInput = Pick<
  Course,
  'code' | 'title' | 'description' | 'category' | 'instructor' | 'difficulty' | 'duration_weeks' | 'capacity'
>

export interface Student {
  student_id: number
  name: string
  email: string
  created_at: string
}

export interface Enrollment {
  enrollment_id: number
  enrollment_date: string
  status: EnrollmentStatus
  student: Pick<Student, 'student_id' | 'name' | 'email'>
  course: CourseSummary
}

export interface Meta {
  categories: string[]
  difficulties: Difficulty[]
  stats: { courses: number; students: number; enrollments: number; instructors: number }
}

export interface StudentRecord {
  student: Student
  enrollments: Enrollment[]
}

export interface CourseFill extends CourseSummary {
  capacity: number
  enrolled: number
  fill_rate: number
}

export interface AdminStats {
  totals: {
    students: number
    courses: number
    enrollments: number
    avg_fill_rate: number
    last_7_days: number
    prev_7_days: number
  }
  daily: { date: string; count: number }[]
  by_category: { category: string; count: number }[]
  course_fill: CourseFill[]
  recent: Enrollment[]
}

export interface Readiness {
  status: 'ready' | 'unavailable'
  version: string
  served_by: string
  uptime_seconds: number
  database: {
    connected: boolean
    engine: string
    host: string
    latency_ms: number
    error: string | null
  }
}

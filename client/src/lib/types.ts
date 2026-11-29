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

/* ---------- Monitoring ---------- */

export type MonitoringRange = '15m' | '1h' | '6h' | '24h'

export interface MonitoringSummary {
  requests_per_second: number | null
  error_rate: number | null
  p95_ms: number | null
  in_flight: number | null
  cache_hit_ratio: number | null
  rate_limited_per_minute: number | null
  replicas_up: number | null
  enrollments_per_minute: { created: number; duplicate: number; full: number; invalid: number }
}

/** One chart point: [epoch milliseconds, value or null for a gap]. */
export type SeriesPoint = [number, number | null]

export type SeriesName =
  | 'rps'
  | 'errors'
  | 'p50_ms'
  | 'p95_ms'
  | 'p99_ms'
  | 'cache_hit_ratio'
  | 'rate_limited'
  | 'in_flight'

export interface MonitoringSeries {
  range: MonitoringRange
  step_seconds: number
  series: Record<SeriesName, SeriesPoint[]>
}

export type LogLevel = 'INFO' | 'WARNING' | 'ERROR'

export interface LogLine {
  ts_ns: number
  service: string
  container: string
  level: LogLevel | null
  message: string
  request_id: string | null
  trace_id: string | null
}

export interface LogFilters {
  service: string
  level?: string
  q?: string
  minutes?: number
  limit?: number
}

export interface TraceSummary {
  trace_id: string
  name: string
  start_ms: number
  duration_ms: number
  spans: number
  services: string[]
  error: boolean
}

export interface TraceSpan {
  span_id: string
  parent_id: string | null
  depth: number
  service: string
  name: string
  offset_ms: number
  duration_ms: number
  error: boolean
  tags: Record<string, string | number | boolean>
}

export interface TraceDetail {
  trace_id: string
  duration_ms: number
  spans: TraceSpan[]
}

/* ---------- Load balancing ---------- */

export type ReplicaState = 'up' | 'starting' | 'draining'

export interface Replica {
  hostname: string
  address: string
  rps: number
  share: number
  state: ReplicaState
}

export interface ScaleDecision {
  ts: number
  action: 'scale_out' | 'scale_in' | 'manual'
  from: number
  to: number
  reason: string
}

export interface ClusterSample {
  ts: number
  replicas: number
  total_rps: number
  per_replica: Record<string, number>
}

export type LoadPattern = 'ramp' | 'spike' | 'steady'

export interface LoadTestStatus {
  running: boolean
  pattern: LoadPattern | null
  elapsed_seconds: number
  duration_seconds: number
  target_rps: number
  sent: number
  ok: number
  limited: number
  errors: number
  p95_ms: number | null
}

export interface ClusterStatus {
  replicas: Replica[]
  desired: number
  min: number
  max: number
  total_rps: number
  autoscale: {
    enabled: boolean
    scale_out_above_rps: number
    scale_in_below_rps: number
    cooldown_seconds: number
  }
  decisions: ScaleDecision[]
  history: ClusterSample[]
  load: LoadTestStatus
}

export interface LoadTestRequest {
  pattern: LoadPattern
  peak_rps: number
  duration_seconds: number
}

/* ---------- Database ---------- */

export type AccountRole = 'application' | 'reporting' | 'replication' | 'monitoring' | 'personal'

export interface DatabaseStatus {
  primary: {
    host: string
    version: string
    uptime_seconds: number
    read_only: boolean
    tls: boolean
    gtid: string | null
    connections: number
  }
  replica: null | {
    host: string
    connected: boolean
    io_running: boolean
    sql_running: boolean
    lag_seconds: number | null
    read_only: boolean
    gtid: string | null
    last_error: string | null
  }
  schema: {
    revision: string | null
    head: string | null
    up_to_date: boolean
    tables: Record<string, number>
  }
  accounts: { user: string; host: string; role: AccountRole; ssl_required: boolean }[]
  runbook: { title: string; command: string }[]
}

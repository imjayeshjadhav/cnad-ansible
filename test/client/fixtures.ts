import type {
  AdminStats,
  ClusterStatus,
  Course,
  DatabaseStatus,
  Enrollment,
  LoadTestStatus,
  LogLine,
  Meta,
  MonitoringSeries,
  MonitoringSummary,
  Readiness,
  TraceDetail,
  TraceSummary,
} from '@/lib/types'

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

/* ---------- Monitoring ---------- */

export const monitoringSummary: MonitoringSummary = {
  requests_per_second: 12.4,
  error_rate: 0.02,
  p95_ms: 31.2,
  in_flight: 3,
  cache_hit_ratio: 0.8,
  rate_limited_per_minute: 4,
  replicas_up: 2,
  enrollments_per_minute: { created: 0.2, duplicate: 0.1, full: 0, invalid: 0 },
}

const T0 = 1795950000000
const points = (values: (number | null)[]): [number, number | null][] => values.map((v, i) => [T0 + i * 30_000, v])

export const monitoringSeries: MonitoringSeries = {
  range: '1h',
  step_seconds: 30,
  series: {
    rps: points([10, 12, 14, null]),
    errors: points([0, 0.1, 0.2, 0]),
    p50_ms: points([5, 6, 7, 6]),
    p95_ms: points([20, 25, 31, 30]),
    p99_ms: points([40, 50, 60, 55]),
    cache_hit_ratio: points([0.7, 0.8, 0.85, null]),
    rate_limited: points([0, 0, 1, 0]),
    in_flight: points([1, 2, 3, 2]),
  },
}

export const logLines: LogLine[] = [
  { ts_ns: 1795950003000000000, service: 'server', container: 'learnhub-server-1', level: 'INFO', message: 'GET /api/courses 200 3.1ms', request_id: 'req-abc', trace_id: 'a'.repeat(32) },
  { ts_ns: 1795950002000000000, service: 'server', container: 'learnhub-server-1', level: 'ERROR', message: 'Database error\nTraceback (most recent call last):\n  File "app.py", line 1', request_id: 'req-def', trace_id: '-' },
  { ts_ns: 1795950001000000000, service: 'server', container: 'learnhub-server-2', level: 'WARNING', message: 'Cache unreachable, bypassing', request_id: null, trace_id: null },
]

export const traces: TraceSummary[] = [
  { trace_id: 'a'.repeat(32), name: 'GET /api/courses', start_ms: 1795950000000, duration_ms: 12.5, spans: 3, services: ['learnhub-api', 'learnhub-nginx'], error: false },
  { trace_id: 'b'.repeat(32), name: 'POST /api/enrollments', start_ms: 1795949990000, duration_ms: 1520, spans: 2, services: ['learnhub-api'], error: true },
]

export const traceDetail: TraceDetail = {
  trace_id: 'a'.repeat(32),
  duration_ms: 12.5,
  spans: [
    { span_id: 's1', parent_id: null, depth: 0, service: 'learnhub-nginx', name: 'GET /api/courses', offset_ms: 0, duration_ms: 12.5, error: false, tags: { 'http.status_code': 200 } },
    { span_id: 's2', parent_id: 's1', depth: 1, service: 'learnhub-api', name: 'courses.list', offset_ms: 1, duration_ms: 10, error: false, tags: {} },
    { span_id: 's3', parent_id: 's2', depth: 2, service: 'learnhub-api', name: 'SELECT learnhub_db', offset_ms: 2, duration_ms: 6, error: true, tags: { 'db.statement': 'SELECT ' + 'column, '.repeat(30) + 'FROM courses' } },
  ],
}

/* ---------- Load balancing ---------- */

export function clusterStatus(overrides: Partial<ClusterStatus> = {}): ClusterStatus {
  return {
    replicas: [
      { hostname: '6ab53cd62218', address: '172.18.0.7', rps: 12.4, share: 0.51, state: 'up' },
      { hostname: 'd3cfe58f3ffa', address: '172.18.0.8', rps: 11.7, share: 0.49, state: 'starting' },
    ],
    desired: 2,
    min: 2,
    max: 6,
    total_rps: 24.1,
    autoscale: { enabled: false, scale_out_above_rps: 40, scale_in_below_rps: 10, cooldown_seconds: 30 },
    decisions: [
      { ts: 1795950010, action: 'scale_out', from: 2, to: 3, reason: 'Traffic 45.0 req/s is above 40 req/s' },
      { ts: 1795950000, action: 'manual', from: 1, to: 2, reason: 'Set by an administrator' },
    ],
    history: [
      { ts: 1795950000, replicas: 1, total_rps: 10, per_replica: { '6ab53cd62218': 10 } },
      { ts: 1795950005, replicas: 2, total_rps: 24.1, per_replica: { '6ab53cd62218': 12.4, d3cfe58f3ffa: 11.7 } },
    ],
    load: { running: false, pattern: null, elapsed_seconds: 0, duration_seconds: 0, target_rps: 0, sent: 0, ok: 0, limited: 0, errors: 0, p95_ms: null },
    ...overrides,
  }
}

export const runningLoad: LoadTestStatus = {
  running: true, pattern: 'ramp', elapsed_seconds: 15, duration_seconds: 60, target_rps: 80, sent: 640, ok: 631, limited: 3, errors: 6, p95_ms: 31.2,
}

/* ---------- Database ---------- */

export function databaseStatus(overrides: Partial<DatabaseStatus> = {}): DatabaseStatus {
  return {
    primary: { host: 'mariadb', version: '11.4.5-MariaDB', uptime_seconds: 3720, read_only: false, tls: true, gtid: '0-1-45', connections: 7 },
    replica: { host: 'mariadb-replica', connected: true, io_running: true, sql_running: true, lag_seconds: 0, read_only: true, gtid: '0-1-45', last_error: null },
    schema: { revision: '0002', head: '0002', up_to_date: true, tables: { courses: 12, students: 70, enrollments: 300 } },
    accounts: [
      { user: 'learnhub', host: '10.0.1.11', role: 'application', ssl_required: false },
      { user: 'replicator', host: '10.0.1.%', role: 'replication', ssl_required: true },
    ],
    runbook: [
      { title: 'Stop writes to the old primary', command: 'docker compose stop server' },
      { title: 'Promote the replica', command: 'docker compose exec mariadb-replica mariadb -e "STOP SLAVE; RESET SLAVE ALL"' },
    ],
    ...overrides,
  }
}

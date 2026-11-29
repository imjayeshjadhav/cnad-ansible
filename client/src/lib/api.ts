import { clearSession, getSession } from './auth'
import type {
  AdminStats,
  ClusterStatus,
  Course,
  CourseInput,
  DatabaseStatus,
  Enrollment,
  LoadTestRequest,
  LogFilters,
  LogLine,
  Meta,
  MonitoringRange,
  MonitoringSeries,
  MonitoringSummary,
  Readiness,
  StudentRecord,
  TraceDetail,
  TraceSummary,
} from './types'

const BASE = import.meta.env.VITE_API_BASE ?? '/api'

export class ApiError extends Error {
  status: number
  fields: Record<string, string>
  /** Seconds to wait before retrying, set on 429 Too Many Requests. */
  retryAfter?: number

  constructor(status: number, message: string, fields: Record<string, string> = {}, retryAfter?: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.fields = fields
    this.retryAfter = retryAfter
  }
}

/** Fired when an admin request comes back 401, so the app can return to sign-in. */
export const SESSION_EXPIRED_EVENT = 'learnhub:session-expired'

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
  body?: unknown
  auth?: boolean
  signal?: AbortSignal
}

async function request<T>(path: string, { method = 'GET', body, auth, signal }: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (auth) {
    const session = getSession()
    if (session) headers.Authorization = `Bearer ${session.token}`
  }

  let response: Response
  try {
    response = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    })
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error
    throw new ApiError(0, 'Cannot reach the LearnHub server. Check your connection and try again.')
  }

  if (response.status === 204) return undefined as T

  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    if (auth && response.status === 401) {
      clearSession()
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
    }
    const retryAfter = Number(response.headers.get('Retry-After') ?? data.retry_after) || undefined
    throw new ApiError(
      response.status,
      data.error ?? `Request failed with status ${response.status}.`,
      data.fields ?? {},
      retryAfter,
    )
  }
  return data as T
}

function query(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value))
  }
  const text = search.toString()
  return text ? `?${text}` : ''
}

export interface CourseFilters {
  q?: string
  category?: string
  difficulty?: string
}

export interface EnrollmentFilters {
  q?: string
  course_id?: number
}

export const api = {
  meta: (signal?: AbortSignal) => request<Meta>('/meta', { signal }),
  courses: (filters: CourseFilters = {}, signal?: AbortSignal) =>
    request<Course[]>(`/courses${query({ ...filters })}`, { signal }),
  course: (id: number, signal?: AbortSignal) => request<Course>(`/courses/${id}`, { signal }),
  enroll: (body: { name: string; email: string; course_id: number }) =>
    request<Enrollment>('/enrollments', { method: 'POST', body }),
  student: (email: string, signal?: AbortSignal) =>
    request<StudentRecord>(`/students/${encodeURIComponent(email)}/enrollments`, { signal }),
  readiness: async (): Promise<Readiness> => {
    // /readyz answers 503 with a useful body when the DB is down; keep that body.
    const response = await fetch(`${BASE}/readyz`, { headers: { Accept: 'application/json' } })
    return (await response.json()) as Readiness
  },

  admin: {
    login: (username: string, password: string) =>
      request<{ token: string; username: string }>('/admin/login', {
        method: 'POST',
        body: { username, password },
      }),
    stats: (signal?: AbortSignal) => request<AdminStats>('/admin/stats', { auth: true, signal }),
    enrollments: (filters: EnrollmentFilters = {}, signal?: AbortSignal) =>
      request<Enrollment[]>(`/admin/enrollments${query({ ...filters })}`, { auth: true, signal }),
    createCourse: (body: CourseInput) =>
      request<Course>('/admin/courses', { method: 'POST', body, auth: true }),
    updateCourse: (id: number, body: Partial<CourseInput>) =>
      request<Course>(`/admin/courses/${id}`, { method: 'PUT', body, auth: true }),
    deleteCourse: (id: number) =>
      request<void>(`/admin/courses/${id}`, { method: 'DELETE', auth: true }),
    monitoringSummary: (signal?: AbortSignal) =>
      request<MonitoringSummary>('/admin/monitoring/summary', { auth: true, signal }),
    monitoringSeries: (range: MonitoringRange, signal?: AbortSignal) =>
      request<MonitoringSeries>(`/admin/monitoring/series${query({ range })}`, { auth: true, signal }),
    monitoringLogs: (filters: LogFilters, signal?: AbortSignal) =>
      request<LogLine[]>(`/admin/monitoring/logs${query({ minutes: 15, limit: 100, ...filters })}`, { auth: true, signal }),
    monitoringTraces: (signal?: AbortSignal) =>
      request<TraceSummary[]>(`/admin/monitoring/traces${query({ limit: 20, lookback: '1h' })}`, { auth: true, signal }),
    monitoringTrace: (traceId: string, signal?: AbortSignal) =>
      request<TraceDetail>(`/admin/monitoring/traces/${encodeURIComponent(traceId)}`, { auth: true, signal }),
    clusterStatus: (signal?: AbortSignal) => request<ClusterStatus>('/admin/cluster/status', { auth: true, signal }),
    scaleCluster: (replicas: number) =>
      request<ClusterStatus>('/admin/cluster/scale', { method: 'POST', body: { replicas }, auth: true }),
    setAutoscale: (enabled: boolean) =>
      request<ClusterStatus>('/admin/cluster/autoscale', { method: 'POST', body: { enabled }, auth: true }),
    startLoadTest: (body: LoadTestRequest) =>
      request<ClusterStatus>('/admin/cluster/loadtest', { method: 'POST', body, auth: true }),
    stopLoadTest: () => request<ClusterStatus>('/admin/cluster/loadtest/stop', { method: 'POST', auth: true }),
    database: (signal?: AbortSignal) => request<DatabaseStatus>('/admin/database', { auth: true, signal }),
    exportEnrollments: async (filters: EnrollmentFilters = {}): Promise<Blob> => {
      const session = getSession()
      const response = await fetch(
        `${BASE}/admin/enrollments${query({ ...filters, format: 'csv' })}`,
        { headers: session ? { Authorization: `Bearer ${session.token}` } : {} },
      )
      if (!response.ok) throw new ApiError(response.status, 'Export failed. Sign in again and retry.')
      return response.blob()
    },
  },
}

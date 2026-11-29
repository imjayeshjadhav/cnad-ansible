import { http, HttpResponse } from 'msw'
import { api, ApiError, SESSION_EXPIRED_EVENT } from '@/lib/api'
import { getSession, setSession } from '@/lib/auth'
import { API, server } from '../handlers'

describe('api client', () => {
  it('builds query strings and skips empty filters', async () => {
    let seen = ''
    server.use(http.get(`${API}/courses`, ({ request }) => {
      seen = new URL(request.url).search
      return HttpResponse.json([])
    }))
    await api.courses({ q: 'cloud', category: '', difficulty: 'Advanced' })
    expect(seen).toBe('?q=cloud&difficulty=Advanced')
  })

  it('turns error responses into ApiError with field messages', async () => {
    server.use(http.post(`${API}/enrollments`, () =>
      HttpResponse.json({ error: 'Check the highlighted fields.', fields: { email: 'Bad email' } }, { status: 400 })))
    const error = await api.enroll({ name: 'x', email: 'y', course_id: 1 }).catch((e) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(400)
    expect(error.fields).toEqual({ email: 'Bad email' })
  })

  it('exposes how long to wait after a 429', async () => {
    server.use(http.post(`${API}/admin/login`, () =>
      HttpResponse.json(
        { error: 'Too many requests. Try again in 12 seconds.', retry_after: 12 },
        { status: 429, headers: { 'Retry-After': '12' } },
      )))
    const error = await api.admin.login('admin', 'x').catch((e) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(429)
    expect(error.retryAfter).toBe(12)
    expect(error.message).toBe('Too many requests. Try again in 12 seconds.')
  })

  it('reports network failures in plain language', async () => {
    server.use(http.get(`${API}/meta`, () => HttpResponse.error()))
    const error = await api.meta().catch((e) => e)
    expect(error.status).toBe(0)
    expect(error.message).toMatch(/Cannot reach the LearnHub server/)
  })

  it('sends the admin token and returns data', async () => {
    setSession({ token: 'test-token', username: 'admin' })
    const stats = await api.admin.stats()
    expect(stats.totals.courses).toBe(3)
  })

  it('clears the session and announces expiry on 401', async () => {
    setSession({ token: 'expired', username: 'admin' })
    const listener = vi.fn()
    window.addEventListener(SESSION_EXPIRED_EVENT, listener)
    await expect(api.admin.stats()).rejects.toMatchObject({ status: 401 })
    expect(getSession()).toBeNull()
    expect(listener).toHaveBeenCalledOnce()
    window.removeEventListener(SESSION_EXPIRED_EVENT, listener)
  })

  it('handles 204 No Content', async () => {
    setSession({ token: 'test-token', username: 'admin' })
    await expect(api.admin.deleteCourse(1)).resolves.toBeUndefined()
  })

  it('keeps the readiness body even when the API answers 503', async () => {
    server.use(http.get(`${API}/readyz`, () =>
      HttpResponse.json({ status: 'unavailable', database: { connected: false } }, { status: 503 })))
    const ready = await api.readiness()
    expect(ready.status).toBe('unavailable')
  })
})

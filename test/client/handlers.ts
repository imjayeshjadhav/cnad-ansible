import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { courses, enrollment, meta, readiness, stats } from './fixtures'

export const API = 'http://localhost/api'

/** A small in-memory LearnHub API for integration tests. */
export const handlers = [
  http.get(`${API}/meta`, () => HttpResponse.json(meta)),
  http.get(`${API}/readyz`, () => HttpResponse.json(readiness)),
  http.get(`${API}/courses`, ({ request }) => {
    const url = new URL(request.url)
    const q = (url.searchParams.get('q') ?? '').toLowerCase()
    const category = url.searchParams.get('category')
    const difficulty = url.searchParams.get('difficulty')
    return HttpResponse.json(
      courses.filter(
        (c) =>
          (!q || `${c.title} ${c.code} ${c.instructor}`.toLowerCase().includes(q)) &&
          (!category || c.category === category) &&
          (!difficulty || c.difficulty === difficulty),
      ),
    )
  }),
  http.get(`${API}/courses/:id`, ({ params }) => {
    const course = courses.find((c) => c.course_id === Number(params.id))
    return course ? HttpResponse.json(course) : HttpResponse.json({ error: 'Course not found.' }, { status: 404 })
  }),
  http.post(`${API}/enrollments`, async ({ request }) => {
    const body = (await request.json()) as { name: string; email: string; course_id: number }
    const course = courses.find((c) => c.course_id === body.course_id)!
    return HttpResponse.json(
      enrollment({ student: { student_id: 9, name: body.name, email: body.email.toLowerCase() }, course }),
      { status: 201 },
    )
  }),
  http.get(`${API}/students/:email/enrollments`, ({ params }) => {
    if (params.email !== 'asha.rao@mitaoe.ac.in') {
      return HttpResponse.json({ error: 'No student found with that email.' }, { status: 404 })
    }
    return HttpResponse.json({
      student: { student_id: 9, name: 'Asha Rao', email: 'asha.rao@mitaoe.ac.in', created_at: '2026-10-01T09:00:00' },
      enrollments: [enrollment(), enrollment({ enrollment_id: 502, status: 'completed', course: { ...enrollment().course, course_id: 2, code: 'DEV-310', title: 'Infrastructure as Code with Ansible', duration_weeks: 8 } })],
    })
  }),
  http.post(`${API}/admin/login`, async ({ request }) => {
    const body = (await request.json()) as { username: string; password: string }
    return body.password === 'admin123'
      ? HttpResponse.json({ token: 'test-token', username: body.username })
      : HttpResponse.json({ error: 'Incorrect username or password.' }, { status: 401 })
  }),
  http.get(`${API}/admin/stats`, ({ request }) =>
    request.headers.get('Authorization') === 'Bearer test-token'
      ? HttpResponse.json(stats)
      : HttpResponse.json({ error: 'Sign in as an administrator to continue.' }, { status: 401 }),
  ),
  http.get(`${API}/admin/enrollments`, () => HttpResponse.json([enrollment()])),
  http.post(`${API}/admin/courses`, async ({ request }) =>
    HttpResponse.json({ ...(await request.json() as object), course_id: 99, enrolled: 0, seats_left: 40 }, { status: 201 }),
  ),
  http.put(`${API}/admin/courses/:id`, async ({ params, request }) =>
    HttpResponse.json({ ...courses.find((c) => c.course_id === Number(params.id)), ...(await request.json() as object) }),
  ),
  http.delete(`${API}/admin/courses/:id`, () => new HttpResponse(null, { status: 204 })),
]

export const server = setupServer(...handlers)

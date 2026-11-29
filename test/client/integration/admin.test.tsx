import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setSession } from '@/lib/auth'
import { API, server } from '../handlers'
import { renderApp } from '../render'

const signIn = () => setSession({ token: 'test-token', username: 'admin' })

describe('Admin access', () => {
  it('sends signed-out visitors to the sign-in page', async () => {
    renderApp('/admin/courses')
    expect(await screen.findByRole('heading', { name: 'Sign in to admin' })).toBeInTheDocument()
    expect(screen.getByTestId('location')).toHaveTextContent('/admin/login')
  })

  it('rejects a wrong password and accepts the right one', async () => {
    const user = userEvent.setup()
    renderApp('/admin/login')
    await user.type(await screen.findByLabelText('Username'), 'admin')
    await user.type(screen.getByLabelText('Password'), 'wrong')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('Incorrect username or password.')).toBeInTheDocument()

    await user.clear(screen.getByLabelText('Password'))
    await user.type(screen.getByLabelText('Password'), 'admin123')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('heading', { name: 'Overview' })).toBeInTheDocument()
  })

  it('returns to the page the admin asked for after signing in', async () => {
    const user = userEvent.setup()
    renderApp('/admin/enrollments')
    await user.type(await screen.findByLabelText('Username'), 'admin')
    await user.type(screen.getByLabelText('Password'), 'admin123')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('heading', { name: 'Enrollments' })).toBeInTheDocument()
    expect(screen.getByTestId('location')).toHaveTextContent('/admin/enrollments')
  })

  it('returns to sign-in when the session expires', async () => {
    setSession({ token: 'expired', username: 'admin' })
    renderApp('/admin')
    expect(await screen.findByText('Your session expired. Sign in again to continue.')).toBeInTheDocument()
  })

  it('signs out', async () => {
    signIn()
    const user = userEvent.setup()
    renderApp('/admin')
    await screen.findByRole('heading', { name: 'Overview' })
    await user.click(screen.getAllByRole('button', { name: /Sign out/ })[0])
    expect(await screen.findByRole('heading', { name: 'Sign in to admin' })).toBeInTheDocument()
  })
})

describe('Admin overview', () => {
  it('shows totals, trend, health and recent enrollments', async () => {
    signIn()
    renderApp('/admin')
    expect(await screen.findByLabelText('300')).toBeInTheDocument() // enrollments tile
    expect(screen.getByLabelText('51%')).toBeInTheDocument() // average fill
    expect(screen.getByText('28%')).toBeInTheDocument() // last 7 vs previous 7 days
    expect(screen.getByText('vs the previous 7 days')).toBeInTheDocument()
    expect(await screen.findByText('MariaDB on 172.31.10.20')).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Enrollments by category' })).toHaveTextContent('DevOps')
    expect(screen.getByText('asha.rao@mitaoe.ac.in')).toBeInTheDocument()
  })
})

describe('Course management', () => {
  it('adds a course through the side sheet', async () => {
    signIn()
    let posted: Record<string, unknown> | null = null
    server.use(http.post(`${API}/admin/courses`, async ({ request }) => {
      posted = (await request.json()) as Record<string, unknown>
      return HttpResponse.json({ ...posted, course_id: 99, enrolled: 0, seats_left: 40 }, { status: 201 })
    }))
    const user = userEvent.setup()
    renderApp('/admin/courses')
    await screen.findByText('CND-401')
    await user.click(screen.getByRole('button', { name: 'Add course' }))

    const sheet = await screen.findByRole('dialog', { name: 'Add a course' })
    await user.type(within(sheet).getByLabelText('Code'), 'qa-101')
    await user.type(within(sheet).getByLabelText('Title'), 'Quality Assurance')
    await user.type(within(sheet).getByLabelText('Description'), 'Testing cloud apps.')
    await user.type(within(sheet).getByLabelText('Category'), 'DevOps')
    await user.type(within(sheet).getByLabelText('Instructor'), 'Prof. Test')
    await user.click(within(sheet).getByRole('button', { name: 'Add course' }))

    expect(await screen.findByText('Course added')).toBeInTheDocument()
    expect(posted).toMatchObject({ code: 'QA-101', title: 'Quality Assurance', duration_weeks: 8, capacity: 60 })
  })

  it('shows field errors returned by the server', async () => {
    signIn()
    server.use(http.post(`${API}/admin/courses`, () =>
      HttpResponse.json({ error: 'Course code CND-401 is already in use.', fields: { code: 'Already in use.' } }, { status: 409 })))
    const user = userEvent.setup()
    renderApp('/admin/courses')
    await user.click(await screen.findByRole('button', { name: 'Add course' }))
    const sheet = await screen.findByRole('dialog')
    for (const [label, value] of [['Code', 'CND-401'], ['Title', 'Dup'], ['Description', 'x'], ['Category', 'Cloud'], ['Instructor', 'Dr. X']]) {
      await user.type(within(sheet).getByLabelText(label), value)
    }
    await user.click(within(sheet).getByRole('button', { name: 'Add course' }))
    expect(await within(sheet).findByText('Already in use.')).toBeInTheDocument()
  })

  it('edits a course', async () => {
    signIn()
    const user = userEvent.setup()
    renderApp('/admin/courses')
    await user.click(await screen.findByRole('button', { name: 'Edit CND-401' }))
    const sheet = await screen.findByRole('dialog', { name: 'Edit CND-401' })
    expect(within(sheet).getByLabelText('Title')).toHaveValue('Cloud Native Application Development')
    await user.clear(within(sheet).getByLabelText('Title'))
    await user.type(within(sheet).getByLabelText('Title'), 'Cloud Native Apps')
    await user.click(within(sheet).getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Course updated')).toBeInTheDocument()
  })

  it('confirms before deleting and names what will be lost', async () => {
    signIn()
    let deleted = ''
    server.use(http.delete(`${API}/admin/courses/:id`, ({ params }) => {
      deleted = String(params.id)
      return new HttpResponse(null, { status: 204 })
    }))
    const user = userEvent.setup()
    renderApp('/admin/courses')
    await user.click(await screen.findByRole('button', { name: 'Delete CND-401' }))
    const dialog = await screen.findByRole('dialog', { name: 'Delete CND-401?' })
    expect(dialog).toHaveTextContent('and its 33 enrollments')
    await user.click(within(dialog).getByRole('button', { name: 'Delete course' }))
    expect(await screen.findByText('Course deleted')).toBeInTheDocument()
    expect(deleted).toBe('1')
  })

  it('sorts by column', async () => {
    signIn()
    const user = userEvent.setup()
    renderApp('/admin/courses')
    await screen.findByText('CND-401')
    await user.click(screen.getByRole('button', { name: 'Seats taken' }))
    await waitFor(() => {
      const rows = screen.getAllByRole('row').slice(1)
      expect(rows[0]).toHaveTextContent('DEV-410') // 25/25
    })
    await user.click(screen.getByRole('button', { name: 'Seats taken' }))
    await waitFor(() => expect(screen.getAllByRole('row')[1]).toHaveTextContent('DEV-310')) // 40 enrolled, most first
  })
})

describe('Enrollment report', () => {
  it('lists enrollments and exports CSV', async () => {
    signIn()
    server.use(http.get(`${API}/admin/enrollments`, ({ request }) =>
      new URL(request.url).searchParams.get('format') === 'csv'
        ? new HttpResponse('enrollment_id\n501\n', { headers: { 'Content-Type': 'text/csv' } })
        : HttpResponse.json([{ enrollment_id: 501, enrollment_date: '2026-11-28T10:30:00', status: 'active',
            student: { student_id: 9, name: 'Asha Rao', email: 'asha.rao@mitaoe.ac.in' },
            course: { course_id: 1, code: 'CND-401', title: 'Cloud Native Application Development', category: 'Cloud Computing', instructor: 'Dr. A', difficulty: 'Intermediate', duration_weeks: 12 } }])))
    const createObjectURL = vi.fn(() => 'blob:report')
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() })
    // jsdom cannot navigate: record the download link click instead of performing it
    const linkClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const user = userEvent.setup()
    renderApp('/admin/enrollments')
    expect(await screen.findByText('Asha Rao')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Export CSV' }))
    expect(await screen.findByText('Enrollments exported')).toBeInTheDocument()
    expect(createObjectURL).toHaveBeenCalledOnce()
    expect(linkClick).toHaveBeenCalledOnce()
    linkClick.mockRestore()
  })
})

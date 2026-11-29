import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { courses } from '../fixtures'
import { API, server } from '../handlers'
import { renderApp } from '../render'

const cards = () => screen.getAllByRole('link', { name: /[A-Z]{3}-\d{3}/ })

describe('Catalogue', () => {
  it('lists courses with live stats', async () => {
    renderApp('/')
    expect(await screen.findByRole('heading', { name: 'Find your next course' })).toBeInTheDocument()
    expect(await screen.findByText(/3 courses from 2 instructors/)).toBeInTheDocument()
    await waitFor(() => expect(cards()).toHaveLength(3))
    expect(screen.getByText('Showing all 3 courses')).toBeInTheDocument()
  })

  it('searches as you type and keeps the query in the URL', async () => {
    const user = userEvent.setup()
    renderApp('/')
    await waitFor(() => expect(cards()).toHaveLength(3))
    await user.type(screen.getByLabelText('Search courses'), 'ansible')
    await waitFor(() => expect(cards()).toHaveLength(1))
    expect(cards()[0]).toHaveTextContent('DEV-310')
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('q=ansible'))
  })

  it('filters by category chip and level, and clears filters', async () => {
    const user = userEvent.setup()
    renderApp('/')
    await waitFor(() => expect(cards()).toHaveLength(3))
    const chip = await screen.findByRole('button', { name: 'DevOps' })
    await user.click(chip)
    expect(chip).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(cards()).toHaveLength(2))
    await user.click(screen.getByRole('button', { name: 'Advanced' }))
    await waitFor(() => expect(cards()).toHaveLength(1))
    expect(screen.getByText('1 course match your filters')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    await waitFor(() => expect(cards()).toHaveLength(3))
  })

  it('shows an empty state that resets the search', async () => {
    const user = userEvent.setup()
    renderApp('/?q=zzz')
    expect(await screen.findByText('No courses match')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Show all courses' }))
    await waitFor(() => expect(cards()).toHaveLength(3))
  })

  it('explains server errors and retries', async () => {
    server.use(http.get(`${API}/courses`, () => HttpResponse.json({ error: 'The database is temporarily unavailable. Try again shortly.' }, { status: 503 }), { once: true }))
    const user = userEvent.setup()
    renderApp('/')
    expect(await screen.findByText(/database is temporarily unavailable/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(cards()).toHaveLength(3))
  })

  it('shows which server answered in the footer', async () => {
    renderApp('/')
    expect(await screen.findByText('Served by web01')).toBeInTheDocument()
    expect(screen.getByText('MariaDB')).toBeInTheDocument()
  })
})

describe('Course detail and enrollment', () => {
  it('shows the course and enrolls a student', async () => {
    const user = userEvent.setup()
    renderApp('/courses/1')
    expect(await screen.findByRole('heading', { level: 1, name: courses[0].title })).toBeInTheDocument()
    expect(screen.getByText('27 of 60 seats left')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Full name'), 'Asha Rao')
    await user.type(screen.getByLabelText('University email'), 'Asha.Rao@mitaoe.ac.in')
    await user.click(screen.getByRole('button', { name: 'Enroll in course' }))

    expect(await screen.findByRole('heading', { name: "You're enrolled" })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View my learning' })).toHaveAttribute(
      'href', '/my-learning?email=asha.rao%40mitaoe.ac.in',
    )
  })

  it('validates before calling the API', async () => {
    let called = false
    server.use(http.post(`${API}/enrollments`, () => { called = true; return HttpResponse.json({}) }))
    const user = userEvent.setup()
    renderApp('/courses/1')
    await user.click(await screen.findByRole('button', { name: 'Enroll in course' }))
    expect(await screen.findByText('Enter your full name.')).toBeInTheDocument()
    expect(screen.getByLabelText('Full name')).toHaveAttribute('aria-invalid', 'true')
    expect(called).toBe(false)
  })

  it('shows the server message for a duplicate enrollment', async () => {
    server.use(http.post(`${API}/enrollments`, () =>
      HttpResponse.json({ error: 'asha.rao@mitaoe.ac.in is already enrolled in Cloud Native Application Development.' }, { status: 409 })))
    const user = userEvent.setup()
    renderApp('/courses/1')
    await user.type(await screen.findByLabelText('Full name'), 'Asha Rao')
    await user.type(screen.getByLabelText('University email'), 'asha.rao@mitaoe.ac.in')
    await user.click(screen.getByRole('button', { name: 'Enroll in course' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('already enrolled')
  })

  it('disables enrollment when the course is full', async () => {
    renderApp('/courses/3')
    expect(await screen.findByRole('button', { name: 'Course full' })).toBeDisabled()
  })

  it('shows a helpful error for an unknown course', async () => {
    renderApp('/courses/999')
    expect(await screen.findByText('Course not found.')).toBeInTheDocument()
  })
})

describe('My learning', () => {
  it('looks up a student and lists their courses', async () => {
    const user = userEvent.setup()
    renderApp('/my-learning')
    await user.type(screen.getByLabelText('Email address'), 'asha.rao@mitaoe.ac.in')
    await user.click(screen.getByRole('button', { name: 'Show my courses' }))
    expect(await screen.findByRole('heading', { name: 'Asha Rao' })).toBeInTheDocument()
    const list = screen.getByRole('list')
    expect(within(list).getAllByRole('listitem')).toHaveLength(2)
    expect(within(list).getByText('Completed')).toBeInTheDocument()
    expect(screen.getByText('20')).toBeInTheDocument() // 12 + 8 weeks of study
  })

  it('explains what to do when no student matches', async () => {
    renderApp('/my-learning?email=nobody@test.edu')
    expect(await screen.findByText('No student found with that email')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Browse courses' })).toHaveAttribute('href', '/')
  })
})

it('unknown pages show a way back', async () => {
  renderApp('/no-such-page')
  expect(await screen.findByRole('heading', { name: "This page isn't on the shelf" })).toBeInTheDocument()
})

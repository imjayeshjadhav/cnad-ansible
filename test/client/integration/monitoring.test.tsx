import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setSession } from '@/lib/auth'
import { API, server } from '../handlers'
import { renderApp } from '../render'

const HINT = 'Monitoring is off. Start it with: bash cloud/scripts/stack.sh up obs'
const down = () => HttpResponse.json({ error: HINT }, { status: 503 })

beforeEach(() => setSession({ token: 'test-token', username: 'admin' }))

describe('Monitoring page', () => {
  it('is in the sidebar and shows metric tiles and chart labels', async () => {
    renderApp('/admin/monitoring')
    expect(await screen.findByRole('heading', { name: 'Monitoring' }, { timeout: 15_000 })).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Monitoring' }).length).toBeGreaterThan(0)
    expect(await screen.findByText('12.4/s')).toBeInTheDocument()
    expect(screen.getByText('31.2 ms')).toBeInTheDocument()
    expect(screen.getByText('80%')).toBeInTheDocument()
    expect(await screen.findByLabelText(/^Requests per second over the last 1h/)).toBeInTheDocument()
    expect(screen.getByLabelText(/^Latency over the last 1h, p50/)).toBeInTheDocument()
    expect(screen.getByLabelText(/^Cache hit ratio over the last 1h, latest 85%/)).toBeInTheDocument()
  })

  it('changes the range', async () => {
    const user = userEvent.setup()
    const ranges: string[] = []
    server.use(
      http.get(`${API}/admin/monitoring/series`, ({ request }) => {
        ranges.push(new URL(request.url).searchParams.get('range')!)
        return HttpResponse.json({ range: '6h', step_seconds: 30, series: { rps: [], errors: [], p50_ms: [], p95_ms: [], p99_ms: [], cache_hit_ratio: [], rate_limited: [], in_flight: [] } })
      }),
    )
    renderApp('/admin/monitoring')
    await user.click(await screen.findByRole('button', { name: '6h' }))
    await waitFor(() => expect(ranges).toContain('6h'))
    expect(screen.getByRole('button', { name: '6h' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('shows the server message on 503', async () => {
    server.use(
      http.get(`${API}/admin/monitoring/summary`, down),
      http.get(`${API}/admin/monitoring/series`, down),
    )
    renderApp('/admin/monitoring')
    expect(await screen.findByText(HINT)).toBeInTheDocument()
    expect(screen.getByText('Monitoring is not running')).toBeInTheDocument()
  })

  it('switches tabs by click and arrow keys', async () => {
    const user = userEvent.setup()
    renderApp('/admin/monitoring')
    const metrics = await screen.findByRole('tab', { name: 'Metrics' })
    expect(metrics).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', metrics.id)

    metrics.focus()
    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: 'Logs' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'Logs' })).toHaveFocus()
    await user.keyboard('{End}')
    expect(screen.getByRole('tab', { name: 'Traces' })).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: 'Metrics' })).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{ArrowLeft}')
    expect(screen.getByRole('tab', { name: 'Traces' })).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{Home}')
    await user.click(screen.getByRole('tab', { name: 'Logs' }))
    expect(await screen.findByText('GET /api/courses 200 3.1ms')).toBeInTheDocument()
  })

  it('lists logs, keeps multi-line messages and filters by level and text', async () => {
    const user = userEvent.setup()
    const urls: URL[] = []
    server.use(
      http.get(`${API}/admin/monitoring/logs`, ({ request }) => {
        urls.push(new URL(request.url))
        return HttpResponse.json([])
      }),
    )
    renderApp('/admin/monitoring')
    await user.click(await screen.findByRole('tab', { name: 'Logs' }))
    await waitFor(() => expect(urls.length).toBeGreaterThan(0))
    expect(urls[0].searchParams.get('service')).toBe('server')
    expect(await screen.findByText('No log lines')).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Level'), 'ERROR')
    await waitFor(() => expect(urls.at(-1)!.searchParams.get('level')).toBe('ERROR'))
    await user.selectOptions(screen.getByLabelText('Service'), 'redis')
    await waitFor(() => expect(urls.at(-1)!.searchParams.get('service')).toBe('redis'))
    await user.type(screen.getByLabelText('Search text'), 'boom')
    await waitFor(() => expect(urls.at(-1)!.searchParams.get('q')).toBe('boom'))
  })

  it('renders log details with default handler', async () => {
    const user = userEvent.setup()
    renderApp('/admin/monitoring')
    await user.click(await screen.findByRole('tab', { name: 'Logs' }))
    const list = await screen.findByRole('list', { name: /Log lines from server/ })
    expect(within(list).getByText(/Traceback \(most recent call last\)/)).toBeInTheDocument()
    expect(within(list).getByText('ERROR')).toBeInTheDocument()
    expect(within(list).getByText('req-abc')).toBeInTheDocument()
    // "-" trace id gets no link; the real one does
    expect(within(list).getAllByRole('button', { name: /Open trace/ })).toHaveLength(1)
  })

  it('polls while Live is on', async () => {
    const user = userEvent.setup()
    let calls = 0
    server.use(
      http.get(`${API}/admin/monitoring/logs`, () => {
        calls += 1
        return HttpResponse.json([])
      }),
    )
    renderApp('/admin/monitoring')
    await user.click(await screen.findByRole('tab', { name: 'Logs' }))
    await waitFor(() => expect(calls).toBe(1))
    const live = screen.getByRole('switch', { name: 'Live' })
    expect(live).toHaveAttribute('aria-checked', 'false')
    await user.click(live)
    expect(live).toHaveAttribute('aria-checked', 'true')
    await waitFor(() => expect(calls).toBeGreaterThanOrEqual(2), { timeout: 5000 })
  }, 10_000)

  it('opens a trace from a log line and draws the waterfall', async () => {
    const user = userEvent.setup()
    renderApp('/admin/monitoring')
    await user.click(await screen.findByRole('tab', { name: 'Logs' }))
    await user.click(await screen.findByRole('button', { name: /Open trace a{32}/ }))
    expect(screen.getByRole('tab', { name: 'Traces' })).toHaveAttribute('aria-selected', 'true')
    const spans = await screen.findByRole('list', { name: 'Spans' })
    const items = within(spans).getAllByRole('listitem').filter((li) => li.parentElement === spans)
    expect(items).toHaveLength(3)
    expect(within(items[2]).getByText('SELECT learnhub_db')).toBeInTheDocument()
    expect(within(items[2]).getByText('Error')).toBeInTheDocument()
    expect(within(items[0]).getByText('http.status_code')).toBeInTheDocument()
    // long db.statement is truncated
    expect(within(items[2]).getByText(/^SELECT column.*…$/)).toBeInTheDocument()
  })

  it('lists traces and opens one from the table', async () => {
    const user = userEvent.setup()
    renderApp('/admin/monitoring')
    await user.click(await screen.findByRole('tab', { name: 'Traces' }))
    const table = await screen.findByRole('table')
    expect(within(table).getByText('1.52 s')).toBeInTheDocument()
    expect(within(table).getByText('Error')).toBeInTheDocument()
    expect(within(table).getByText('learnhub-api, learnhub-nginx')).toBeInTheDocument()
    await user.click(within(table).getByRole('button', { name: 'Open trace GET /api/courses' }))
    expect(await screen.findByRole('list', { name: 'Spans' })).toBeInTheDocument()
  })

  it('shows the server message for logs and traces on 503', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(`${API}/admin/monitoring/logs`, down),
      http.get(`${API}/admin/monitoring/traces`, down),
    )
    renderApp('/admin/monitoring')
    await user.click(await screen.findByRole('tab', { name: 'Logs' }))
    expect(await screen.findByText(HINT)).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Traces' }))
    expect(await screen.findByText(HINT)).toBeInTheDocument()
  })

  it('shows an empty state when there are no traces', async () => {
    const user = userEvent.setup()
    server.use(http.get(`${API}/admin/monitoring/traces`, () => HttpResponse.json([])))
    renderApp('/admin/monitoring')
    await user.click(await screen.findByRole('tab', { name: 'Traces' }))
    expect(await screen.findByText('No traces yet')).toBeInTheDocument()
  })

  it('shows a generic error for non-503 failures', async () => {
    server.use(
      http.get(`${API}/admin/monitoring/summary`, () => HttpResponse.json({ error: 'Bad range.' }, { status: 400 })),
    )
    renderApp('/admin/monitoring')
    expect(await screen.findByText('Bad range.')).toBeInTheDocument()
    expect(screen.getByText("Couldn't load this")).toBeInTheDocument()
  })
})

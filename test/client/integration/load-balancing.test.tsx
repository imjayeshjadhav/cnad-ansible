import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setSession } from '@/lib/auth'
import { clusterStatus, runningLoad } from '../fixtures'
import { API, server } from '../handlers'
import { renderApp } from '../render'

beforeEach(() => setSession({ token: 'test-token', username: 'admin' }))

describe('Load balancing page', () => {
  it('shows replicas, charts, decisions and the sidebar entry', async () => {
    renderApp('/admin/load-balancing')
    expect(await screen.findByRole('heading', { name: 'Load balancing' }, { timeout: 15_000 })).toBeInTheDocument()
    const table = await screen.findByRole('table')
    expect(within(table).getByText('6ab53cd62218')).toBeInTheDocument()
    expect(within(table).getByText('172.18.0.8')).toBeInTheDocument()
    expect(within(table).getByText('51%')).toBeInTheDocument()
    expect(within(table).getByText('Up')).toBeInTheDocument()
    expect(within(table).getByText('Starting')).toBeInTheDocument()
    expect(screen.getByRole('meter', { name: '6ab53cd62218 share of traffic' })).toHaveAttribute('aria-valuenow', '51')
    expect(screen.getByLabelText(/^Requests per second per replica, 2 replicas/)).toBeInTheDocument()
    expect(screen.getByLabelText(/^Replica count over time, 2 at the latest/)).toBeInTheDocument()
    const decisions = screen.getByRole('heading', { name: 'Autoscaler decisions' }).closest('section')!
    const items = within(decisions).getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('Scaled out: 2 to 3')
    expect(items[1]).toHaveTextContent('Manual scale: 1 to 2')
    expect(screen.getAllByRole('link', { name: 'Load balancing' }).length).toBeGreaterThan(0)
  }, 20_000)

  it('shows the server message on 503', async () => {
    server.use(
      http.get(`${API}/admin/cluster/status`, () =>
        HttpResponse.json({ error: 'Cluster control is off. Start it with: bash cloud/scripts/stack.sh up scaling' }, { status: 503 }),
      ),
    )
    renderApp('/admin/load-balancing')
    expect(await screen.findByText(/stack\.sh up scaling/)).toBeInTheDocument()
    expect(screen.getByText('The cluster is not available')).toBeInTheDocument()
  })

  it('shows an empty chart state without history', async () => {
    server.use(http.get(`${API}/admin/cluster/status`, () => HttpResponse.json(clusterStatus({ history: [], decisions: [] }))))
    renderApp('/admin/load-balancing')
    expect(await screen.findByText('No traffic history yet')).toBeInTheDocument()
    expect(screen.getByText(/No scaling decisions yet/)).toBeInTheDocument()
  })

  it('scales to a chosen number of replicas', async () => {
    const user = userEvent.setup()
    const bodies: unknown[] = []
    server.use(
      http.post(`${API}/admin/cluster/scale`, async ({ request }) => {
        const body = (await request.json()) as { replicas: number }
        bodies.push(body)
        return HttpResponse.json(clusterStatus({ desired: body.replicas }))
      }),
    )
    renderApp('/admin/load-balancing')
    const scale = await screen.findByRole('button', { name: 'Scale' })
    expect(scale).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'More replicas' }))
    await user.click(screen.getByRole('button', { name: 'More replicas' }))
    expect(screen.getByLabelText('Replicas')).toHaveValue(4)
    await user.click(screen.getByRole('button', { name: 'Scale' }))
    await waitFor(() => expect(bodies).toEqual([{ replicas: 4 }]))
    expect(await screen.findByText('Scaled to 4 replicas')).toBeInTheDocument()
  })

  it('keeps the stepper inside min and max', async () => {
    const user = userEvent.setup()
    renderApp('/admin/load-balancing')
    const fewer = await screen.findByRole('button', { name: 'Fewer replicas' })
    expect(fewer).toBeDisabled()
    const input = screen.getByLabelText('Replicas')
    await user.clear(input)
    await user.type(input, '99')
    expect(input).toHaveValue(6)
    expect(screen.getByRole('button', { name: 'More replicas' })).toBeDisabled()
  })

  it('reports a scale failure', async () => {
    const user = userEvent.setup()
    server.use(http.post(`${API}/admin/cluster/scale`, () => HttpResponse.json({ error: 'Docker is not reachable.' }, { status: 503 })))
    renderApp('/admin/load-balancing')
    await user.click(await screen.findByRole('button', { name: 'More replicas' }))
    await user.click(screen.getByRole('button', { name: 'Scale' }))
    expect(await screen.findByText('Could not scale')).toBeInTheDocument()
    expect(screen.getByText('Docker is not reachable.')).toBeInTheDocument()
  })

  it('toggles autoscaling with an accessible switch', async () => {
    const user = userEvent.setup()
    const bodies: unknown[] = []
    server.use(
      http.post(`${API}/admin/cluster/autoscale`, async ({ request }) => {
        const body = (await request.json()) as { enabled: boolean }
        bodies.push(body)
        return HttpResponse.json(clusterStatus({ autoscale: { ...clusterStatus().autoscale, enabled: body.enabled } }))
      }),
    )
    renderApp('/admin/load-balancing')
    const toggle = await screen.findByRole('switch', { name: 'Autoscaling' })
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    await user.click(toggle)
    await waitFor(() => expect(bodies).toEqual([{ enabled: true }]))
    expect(await screen.findByText('Autoscaling turned on')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Autoscaling' })).toHaveAttribute('aria-checked', 'true'))
  })

  it.each([
    ['Ramp to 200 req/s', { pattern: 'ramp', peak_rps: 200, duration_seconds: 60 }],
    ['Spike', { pattern: 'spike', peak_rps: 300, duration_seconds: 30 }],
    ['Steady 60 req/s', { pattern: 'steady', peak_rps: 60, duration_seconds: 60 }],
  ])('starts the %s load test with the right body', async (name, expected) => {
    const user = userEvent.setup()
    const bodies: unknown[] = []
    server.use(
      http.post(`${API}/admin/cluster/loadtest`, async ({ request }) => {
        bodies.push(await request.json())
        return HttpResponse.json(clusterStatus({ load: runningLoad }))
      }),
    )
    renderApp('/admin/load-balancing')
    await user.click(await screen.findByRole('button', { name }))
    await waitFor(() => expect(bodies).toEqual([expected]))
    expect(await screen.findByText('Load test started')).toBeInTheDocument()
  })

  it('shows live results and stops a running test', async () => {
    const user = userEvent.setup()
    let stopped = false
    server.use(
      http.get(`${API}/admin/cluster/status`, () => HttpResponse.json(clusterStatus({ load: stopped ? clusterStatus().load : runningLoad }))),
      http.post(`${API}/admin/cluster/loadtest/stop`, () => {
        stopped = true
        return HttpResponse.json(clusterStatus())
      }),
    )
    renderApp('/admin/load-balancing')
    expect(await screen.findByText('Running: ramp')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Load test progress' })).toHaveAttribute('aria-valuenow', '25')
    expect(screen.getByText('15 s of 60 s')).toBeInTheDocument()
    expect(screen.getByText('640')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Spike' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Stop' }))
    expect(await screen.findByText('Load test stopped')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('Idle')).toBeInTheDocument())
  })

  it('reports a load test failure', async () => {
    const user = userEvent.setup()
    server.use(http.post(`${API}/admin/cluster/loadtest`, () => HttpResponse.json({ error: 'A load test is already running.' }, { status: 409 })))
    renderApp('/admin/load-balancing')
    await user.click(await screen.findByRole('button', { name: 'Spike' }))
    expect(await screen.findByText('Could not start the load test')).toBeInTheDocument()
  })
})

import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setSession } from '@/lib/auth'
import { databaseStatus } from '../fixtures'
import { API, server } from '../handlers'
import { renderApp } from '../render'

beforeEach(() => setSession({ token: 'test-token', username: 'admin' }))

const use = (body: unknown) => server.use(http.get(`${API}/admin/database`, () => HttpResponse.json(body)))

describe('Database page', () => {
  it('shows primary, replica, schema and accounts', async () => {
    renderApp('/admin/database')
    expect(await screen.findByRole('heading', { name: 'Database' }, { timeout: 15_000 })).toBeInTheDocument()
    expect(await screen.findByText('11.4.5-MariaDB')).toBeInTheDocument()
    expect(screen.getByText('1 h 2 min')).toBeInTheDocument()
    expect(screen.getByText('Read-write')).toBeInTheDocument()
    expect(screen.getByText('TLS on')).toBeInTheDocument()
    expect(screen.getByText('mariadb-replica')).toBeInTheDocument()
    expect(screen.getAllByText('Running')).toHaveLength(2)
    expect(screen.getByText('0 s')).toBeInTheDocument()
    expect(screen.getByText('None')).toBeInTheDocument()
    expect(screen.getByText('Up to date')).toBeInTheDocument()
    const rows = screen.getByRole('table', { name: 'Rows per table' })
    expect(within(rows).getByText('students')).toBeInTheDocument()
    expect(within(rows).getByText('300')).toBeInTheDocument()
    expect(screen.getByText('TLS required')).toBeInTheDocument()
    expect(screen.getByText('TLS optional')).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Database' }).length).toBeGreaterThan(0)
  }, 20_000)

  it('shows an empty card when there is no replica', async () => {
    use(databaseStatus({ replica: null }))
    renderApp('/admin/database')
    expect(await screen.findByText('No replica configured')).toBeInTheDocument()
  })

  it('warns about lag and shows replication errors', async () => {
    const base = databaseStatus().replica!
    use(databaseStatus({ replica: { ...base, lag_seconds: 12, sql_running: false, last_error: 'Duplicate entry 5', connected: false } }))
    renderApp('/admin/database')
    expect(await screen.findByText('12 s')).toBeInTheDocument()
    expect(screen.getByText('Behind')).toBeInTheDocument()
    expect(screen.getByText('Stopped')).toBeInTheDocument()
    expect(screen.getByText('Duplicate entry 5')).toBeInTheDocument()
    expect(screen.getByText('Disconnected')).toBeInTheDocument()
  })

  it('handles unknown lag and a pending migration', async () => {
    const base = databaseStatus()
    use({ ...base, replica: { ...base.replica!, lag_seconds: null }, schema: { ...base.schema, revision: '0001', up_to_date: false }, primary: { ...base.primary, tls: false, read_only: true, gtid: null } })
    renderApp('/admin/database')
    expect(await screen.findByText('Migration pending')).toBeInTheDocument()
    expect(screen.getByText('TLS off')).toBeInTheDocument()
    expect(screen.getAllByText('Read-only').length).toBeGreaterThan(0)
    expect(screen.getAllByText('n/a').length).toBeGreaterThanOrEqual(2)
  })

  it('shows the server message on 503', async () => {
    server.use(http.get(`${API}/admin/database`, () => HttpResponse.json({ error: 'MariaDB is unreachable. Check that the mariadb container is running.' }, { status: 503 })))
    renderApp('/admin/database')
    expect(await screen.findByText(/Check that the mariadb container is running/)).toBeInTheDocument()
    expect(screen.getByText('The database is not reachable')).toBeInTheDocument()
  })

  it('renders the runbook in order and copies a command', async () => {
    const user = userEvent.setup()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    renderApp('/admin/database')
    const heading = await screen.findByRole('heading', { name: 'Failover runbook' })
    const steps = within(heading.closest('section')!).getAllByRole('listitem')
    expect(steps).toHaveLength(2)
    expect(steps[0]).toHaveTextContent('Stop writes to the old primary')
    expect(steps[1]).toHaveTextContent('Promote the replica')
    await user.click(screen.getByRole('button', { name: /Copy command for step 2/ }))
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('STOP SLAVE'))
    expect(await screen.findByText('Copied')).toBeInTheDocument()
  })

  it('reports when the clipboard is blocked', async () => {
    const user = userEvent.setup()
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) }, configurable: true })
    renderApp('/admin/database')
    await user.click(await screen.findByRole('button', { name: /Copy command for step 1/ }))
    expect(await screen.findByText('Could not copy')).toBeInTheDocument()
  })
})

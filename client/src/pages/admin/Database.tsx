import { useQuery } from '@tanstack/react-query'
import { Copy, Database as DatabaseIcon, ServerOff } from 'lucide-react'
import type { ReactNode } from 'react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/PageHeader'
import { EmptyState } from '@/components/States'
import { Button } from '@/components/ui/button'
import { Badge, Panel, PanelHeader, Skeleton } from '@/components/ui/misc'
import { Unavailable } from '@/components/Unavailable'
import { api } from '@/lib/api'
import { formatNumber, formatUptime } from '@/lib/format'
import type { DatabaseStatus } from '@/lib/types'

/** Replication lag above this many seconds is shown as a warning. */
const LAG_WARNING_SECONDS = 5

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="divide-y divide-rule px-5">
      {rows.map(([term, detail]) => (
        <div key={term} className="flex items-start justify-between gap-4 py-3 text-sm">
          <dt className="shrink-0 text-slate">{term}</dt>
          <dd className="min-w-0 text-right font-semibold break-words text-ink tabular">{detail}</dd>
        </div>
      ))}
    </dl>
  )
}

function PrimaryCard({ primary }: { primary: DatabaseStatus['primary'] }) {
  return (
    <Panel>
      <PanelHeader
        title="Primary"
        description="Accepts all writes"
        action={
          <div className="flex flex-wrap gap-2">
            <Badge tone={primary.read_only ? 'brass' : 'green'}>{primary.read_only ? 'Read-only' : 'Read-write'}</Badge>
            <Badge tone={primary.tls ? 'green' : 'brick'}>{primary.tls ? 'TLS on' : 'TLS off'}</Badge>
          </div>
        }
      />
      <Facts
        rows={[
          ['Host', <span className="font-mono">{primary.host}</span>],
          ['Version', primary.version],
          ['Uptime', formatUptime(primary.uptime_seconds)],
          ['Connections', formatNumber(primary.connections)],
          ['GTID position', <span className="font-mono">{primary.gtid ?? 'n/a'}</span>],
        ]}
      />
    </Panel>
  )
}

function ReplicaCard({ replica }: { replica: DatabaseStatus['replica'] }) {
  if (!replica) {
    return (
      <Panel>
        <PanelHeader title="Replica" description="Follows the primary and serves reads" />
        <EmptyState icon={ServerOff} title="No replica configured">
          The stack is running with a single database. Start it with the replica profile to see replication here.
        </EmptyState>
      </Panel>
    )
  }
  const lagging = replica.lag_seconds !== null && replica.lag_seconds > LAG_WARNING_SECONDS
  return (
    <Panel>
      <PanelHeader
        title="Replica"
        description="Follows the primary and serves reads"
        action={<Badge tone={replica.connected ? 'green' : 'brick'}>{replica.connected ? 'Connected' : 'Disconnected'}</Badge>}
      />
      <Facts
        rows={[
          ['Host', <span className="font-mono">{replica.host}</span>],
          ['IO thread', <Badge tone={replica.io_running ? 'green' : 'brick'}>{replica.io_running ? 'Running' : 'Stopped'}</Badge>],
          ['SQL thread', <Badge tone={replica.sql_running ? 'green' : 'brick'}>{replica.sql_running ? 'Running' : 'Stopped'}</Badge>],
          [
            'Replication lag',
            replica.lag_seconds === null ? (
              'n/a'
            ) : (
              <span className="inline-flex items-center gap-2">
                {lagging && <Badge tone="brass">Behind</Badge>}
                <span className={lagging ? 'text-brass-text' : undefined}>{replica.lag_seconds} s</span>
              </span>
            ),
          ],
          ['Read-only', replica.read_only ? 'Yes' : 'No'],
          ['GTID position', <span className="font-mono">{replica.gtid ?? 'n/a'}</span>],
          ['Last error', replica.last_error ? <span className="font-normal text-brick-strong">{replica.last_error}</span> : 'None'],
        ]}
      />
    </Panel>
  )
}

function SchemaCard({ schema }: { schema: DatabaseStatus['schema'] }) {
  const tables = Object.entries(schema.tables)
  return (
    <Panel>
      <PanelHeader
        title="Schema"
        description="Alembic migration state"
        action={<Badge tone={schema.up_to_date ? 'green' : 'brass'}>{schema.up_to_date ? 'Up to date' : 'Migration pending'}</Badge>}
      />
      <Facts
        rows={[
          ['Revision', <span className="font-mono">{schema.revision ?? 'none'}</span>],
          ['Head', <span className="font-mono">{schema.head ?? 'none'}</span>],
        ]}
      />
      <div className="overflow-x-auto border-t border-rule">
        <table className="w-full text-sm">
          <caption className="sr-only">Rows per table</caption>
          <thead>
            <tr className="border-b border-rule text-left text-slate">
              <th scope="col" className="px-5 py-2.5 font-semibold">Table</th>
              <th scope="col" className="px-5 py-2.5 text-right font-semibold">Rows</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule">
            {tables.map(([name, rows]) => (
              <tr key={name}>
                <th scope="row" className="px-5 py-2.5 text-left font-mono font-normal text-ink">{name}</th>
                <td className="px-5 py-2.5 text-right tabular">{formatNumber(rows)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}

function AccountsCard({ accounts }: { accounts: DatabaseStatus['accounts'] }) {
  return (
    <Panel>
      <PanelHeader title="Accounts" description="Database users and where they may connect from" />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-sm">
          <thead>
            <tr className="border-b border-rule text-left text-slate">
              <th scope="col" className="px-5 py-2.5 font-semibold">User</th>
              <th scope="col" className="px-5 py-2.5 font-semibold">Host</th>
              <th scope="col" className="px-5 py-2.5 font-semibold">Role</th>
              <th scope="col" className="px-5 py-2.5 font-semibold">TLS</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule">
            {accounts.map((a) => (
              <tr key={`${a.user}@${a.host}`} className="transition-colors hover:bg-chalk/70">
                <th scope="row" className="px-5 py-3 text-left font-mono font-semibold text-ink">{a.user}</th>
                <td className="px-5 py-3 font-mono text-slate">{a.host}</td>
                <td className="px-5 py-3 capitalize">{a.role}</td>
                <td className="px-5 py-3">
                  <Badge tone={a.ssl_required ? 'green' : 'neutral'}>{a.ssl_required ? 'TLS required' : 'TLS optional'}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}

async function copy(command: string) {
  try {
    await navigator.clipboard.writeText(command)
    toast.success('Copied')
  } catch {
    toast.error('Could not copy', { description: 'Select the command and copy it by hand.' })
  }
}

function Runbook({ steps }: { steps: DatabaseStatus['runbook'] }) {
  return (
    <Panel>
      <PanelHeader title="Failover runbook" description="Read-only. Run each step from the repository root, in order." />
      <ol className="flex flex-col gap-5 px-5 py-5">
        {steps.map((step, i) => (
          <li key={step.title} className="flex gap-3">
            <span className="grid size-7 shrink-0 place-items-center rounded-full border border-rule-strong text-sm font-semibold text-slate tabular" aria-hidden>
              {i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-ink">{step.title}</p>
              <div className="mt-2 flex items-start gap-2 rounded-control border border-rule bg-chalk p-2 pl-3">
                <pre tabIndex={0} className="min-w-0 flex-1 overflow-x-auto py-2 font-mono text-[13px] leading-5 text-ink">
                  <code>{step.command}</code>
                </pre>
                <Button variant="ghost" size="icon" aria-label={`Copy command for step ${i + 1}: ${step.title}`} onClick={() => void copy(step.command)}>
                  <Copy className="size-4" aria-hidden />
                </Button>
              </div>
            </div>
          </li>
        ))}
      </ol>
    </Panel>
  )
}

export default function Database() {
  const db = useQuery({
    queryKey: ['admin', 'database'],
    queryFn: ({ signal }) => api.admin.database(signal),
    refetchInterval: 10_000,
    retry: false,
  })
  const data = db.data

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Database" description="Primary, replica, schema and access, refreshed every 10 seconds." />
      {db.isError ? (
        <Panel>
          <Unavailable error={db.error} title="The database is not reachable" icon={DatabaseIcon} onRetry={() => db.refetch()} />
        </Panel>
      ) : !data ? (
        <div className="grid gap-6 xl:grid-cols-2">
          <Skeleton className="h-72 rounded-panel" />
          <Skeleton className="h-72 rounded-panel" />
        </div>
      ) : (
        <>
          <div className="grid items-start gap-6 xl:grid-cols-2">
            <PrimaryCard primary={data.primary} />
            <ReplicaCard replica={data.replica} />
          </div>
          <div className="grid items-start gap-6 xl:grid-cols-2">
            <SchemaCard schema={data.schema} />
            <AccountsCard accounts={data.accounts} />
          </div>
          <Runbook steps={data.runbook} />
        </>
      )}
    </div>
  )
}

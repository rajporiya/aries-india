import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import {
  CheckCircle2,
  Clock,
  ClipboardList,
  FileSpreadsheet,
  RefreshCw,
  ScrollText,
  Send,
  Users,
} from 'lucide-react'
import { api } from '@/lib/api'
import { confirmDialog, toast } from '@/stores/ui'
import { badgeToneForStatus, fmtMoney, istTodayStr, pnlCls, shortDT } from '@/lib/utils'
import { exportGenericTable } from '@/lib/export'
import { EmptyState, PageHeader } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid, SearchInput } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/input'
import { PillTabs } from '@/components/ui/tabs'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'

type RepTab = 'activity' | 'logs' | 'service' | 'expiry'
type ExportFmt = 'csv' | 'pdf' | 'xlsx'
type Row = Record<string, any>

const BANNER_BASE =
  'mb-4 flex flex-wrap items-center gap-x-1.5 gap-y-1 rounded-xl border px-3.5 py-3 text-[12.8px] font-semibold leading-relaxed'
const BANNER_OK =
  'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-200'
const BANNER_WARN =
  'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200'

const TAB_ITEMS: Array<{ key: RepTab; label: ReactNode }> = [
  {
    key: 'activity',
    label: (
      <span className="inline-flex items-center gap-1.5">
        <Users className="size-3.5" /> Client Activity
      </span>
    ),
  },
  {
    key: 'logs',
    label: (
      <span className="inline-flex items-center gap-1.5">
        <ScrollText className="size-3.5" /> User Logs
      </span>
    ),
  },
  {
    key: 'service',
    label: (
      <span className="inline-flex items-center gap-1.5">
        <ClipboardList className="size-3.5" /> Service Reports
      </span>
    ),
  },
  {
    key: 'expiry',
    label: (
      <span className="inline-flex items-center gap-1.5">
        <Clock className="size-3.5" /> Expiry Alerts
      </span>
    ),
  },
]

export function ReportsPage() {
  const [tab, setTab] = useState<RepTab>('activity')
  const [activity, setActivity] = useState<Record<string, any> | null>(null)
  const [service, setService] = useState<Record<string, any> | null>(null)
  const [notif, setNotif] = useState<Record<string, any> | null>(null)
  const [logs, setLogs] = useState<Record<string, any> | null>(null)
  const [loading, setLoading] = useState(true)
  const [logsLoading, setLogsLoading] = useState(false)
  const [q, setQ] = useState('')
  const [role, setRole] = useState('')
  const [sending, setSending] = useState(false)

  const tabRef = useRef<RepTab>('activity')
  const reqRef = useRef(0)
  const logsReqRef = useRef(0)
  const debounceRef = useRef<number | null>(null)
  const qRef = useRef('')
  const roleRef = useRef('')

  const loadLogs = useCallback(async (query: string, roleFilter: string) => {
    const req = ++logsReqRef.current
    setLogsLoading(true)
    const d = await api(
      '/reports/user-logs?limit=400&q=' + encodeURIComponent(query || '') + '&role=' + encodeURIComponent(roleFilter || ''),
    )
    if (req !== logsReqRef.current) return
    setLogsLoading(false)
    if (d) setLogs(d)
  }, [])

  const loadForTab = useCallback(
    async (which: RepTab) => {
      if (which === 'logs') {
        await loadLogs(qRef.current, roleRef.current)
        return
      }
      const req = ++reqRef.current
      setLoading(true)
      let d: Record<string, any> | null = null
      if (which === 'activity') d = await api('/reports/client-activity')
      else if (which === 'service') d = await api('/reports/service')
      else if (which === 'expiry') d = await api('/notifications')
      if (req !== reqRef.current) return
      setLoading(false)
      if (!d) return
      if (which === 'activity') setActivity(d)
      else if (which === 'service') setService(d)
      else if (which === 'expiry') setNotif(d)
    },
    [loadLogs],
  )

  useEffect(() => {
    tabRef.current = 'activity'
    void loadForTab('activity')
    return () => {
      if (debounceRef.current) {
        window.clearTimeout(debounceRef.current)
        debounceRef.current = null
      }
      reqRef.current++
      logsReqRef.current++
    }
  }, [loadForTab])

  const selectTab = (next: string) => {
    const t = next as RepTab
    if (t === tabRef.current) return
    tabRef.current = t
    setTab(t)
    if (debounceRef.current) {
      window.clearTimeout(debounceRef.current)
      debounceRef.current = null
    }
    void loadForTab(t)
  }

  const refresh = () => {
    void loadForTab(tabRef.current)
  }

  const onQueryChange = (v: string) => {
    setQ(v)
    qRef.current = v
    if (debounceRef.current) window.clearTimeout(debounceRef.current)
    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null
      if (tabRef.current === 'logs') void loadLogs(qRef.current, roleRef.current)
    }, 350)
  }

  const onRoleChange = (v: string) => {
    setRole(v)
    roleRef.current = v
    if (debounceRef.current) {
      window.clearTimeout(debounceRef.current)
      debounceRef.current = null
    }
    void loadLogs(qRef.current, v)
  }

  const repExport = (which: RepTab, fmt: ExportFmt) => {
    let title = 'Report'
    let cols: string[] = []
    let rows: unknown[][] = []
    if (which === 'activity' && activity) {
      title = 'Client Activity Report'
      cols = [
        'Client',
        'Name',
        'Plan',
        'Status',
        'Trades',
        'Trades 7d',
        'PnL',
        'Orders',
        'Open Positions',
        'Logins',
        'Last Login',
        'Last Activity',
      ]
      rows = (activity.Data || []).map((x: Row) => [
        '@' + x.username,
        x.name,
        x.plan,
        x.status,
        x.trades,
        x.trades_7d,
        x.pnl,
        x.orders,
        x.open_positions,
        x.login_count,
        x.last_login,
        x.last_activity,
      ])
    } else if (which === 'logs' && logs) {
      title = 'User Logs'
      cols = ['#', 'Time', 'User', 'Role', 'Action', 'IP']
      rows = (logs.Data || []).map((l: Row, i: number) => [i + 1, l.created_at, l.user, l.role, l.action, l.ip || ''])
    } else if (which === 'service' && service) {
      title = 'Service Reports'
      cols = [
        'Client',
        'Name',
        'Plan',
        'Account Type',
        'Service End',
        'Days Left',
        'Status',
        'MRR',
        'Subadmin',
        'Panel',
        'Email',
      ]
      rows = (service.Data || []).map((x: Row) => [
        '@' + x.username,
        x.name,
        x.plan,
        x.account_type,
        x.service_end,
        x.days_left,
        x.status,
        x.mrr,
        x.subadmin,
        x.panel_status,
        x.email,
      ])
    }
    if (!cols.length) {
      toast('Nothing to export yet', 'warn')
      return
    }
    void exportGenericTable(title, cols, rows, fmt)
  }

  const sendExpiryAlerts = () => {
    if (sending) return
    confirmDialog(
      'Send expiry alerts?',
      'Attempt to email every client expiring within the alert window using the configured SMTP server. If SMTP is not configured, attempts are logged as failed.',
      async () => {
        setSending(true)
        const d = await api('/notifications/expiry/send', 'POST', {})
        setSending(false)
        toast((d && d.message) || 'Done', d && d.Status ? 'success' : 'warn')
        const n = await api('/notifications')
        if (n) setNotif(n)
      },
      'Send Alerts',
    )
  }

  const busy = tab === 'logs' ? logsLoading : loading
  const todayStr = istTodayStr()

  return (
    <>
      <PageHeader
        title="Reports & Logs"
        crumb="Reports & Logs"
        sub="Client Activity, User Logs, Service Reports and Expiry Notifications — all computed from live activity, trades, orders and subscriptions"
        actions={
          <>
            <Badge variant="teal">Admin</Badge>
            <Button variant="outline" size="sm" onClick={refresh} disabled={busy}>
              <RefreshCw className={busy ? 'size-3.5 animate-spin' : 'size-3.5'} /> Refresh
            </Button>
          </>
        }
      />

      <PillTabs items={TAB_ITEMS} value={tab} onChange={selectTab} />

      {tab === 'activity' && <ActivityTab data={activity} loading={loading} onExport={repExport} />}
      {tab === 'logs' && (
        <LogsTab
          data={logs}
          loading={logsLoading}
          q={q}
          role={role}
          onQueryChange={onQueryChange}
          onRoleChange={onRoleChange}
          onRefresh={() => void loadLogs(qRef.current, roleRef.current)}
          onExport={repExport}
        />
      )}
      {tab === 'service' && <ServiceTab data={service} loading={loading} onExport={repExport} />}
      {tab === 'expiry' && (
        <ExpiryTab
          data={notif}
          loading={loading}
          todayStr={todayStr}
          sending={sending}
          onSend={sendExpiryAlerts}
        />
      )}
    </>
  )
}

/* ------------------------------- Activity ------------------------------- */

function ActivityTab({
  data,
  loading,
  onExport,
}: {
  data: Record<string, any> | null
  loading: boolean
  onExport: (tab: RepTab, fmt: ExportFmt) => void
}) {
  if (!data) {
    return (
      <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">
        {loading ? 'Loading client activity…' : 'No activity data available.'}
      </div>
    )
  }
  const s = data.summary || {}
  const rows: Row[] = data.Data || []
  const daily: Row[] = data.daily || []
  const maxLogins = Math.max(1, ...daily.map((y) => Number(y.logins) || 0))
  const maxTrades = Math.max(1, ...daily.map((y) => Number(y.trades) || 0))

  return (
    <>
      <KpiGrid>
        <KpiCard label="Clients" value={s.clients || 0} sub="Total client accounts" tone="blue" />
        <KpiCard label="Active Today" value={s.active_today || 0} sub="Logged activity today" tone="green" />
        <KpiCard label="Total Logins" value={s.total_logins || 0} sub="Recorded in user logs" tone="teal" />
        <KpiCard
          label="Trades / Open"
          value={`${s.total_trades || 0} / ${s.open_positions || 0}`}
          sub="All trades · open positions"
          tone="amber"
        />
      </KpiGrid>

      <div className="mb-4 rounded-[14px] border border-line bg-card px-[18px] py-4 shadow-card">
        <div className="mb-2.5 flex flex-wrap items-center gap-2.5 text-sm font-extrabold text-ink">
          14-Day Activity
          <span className="inline-flex flex-wrap items-center gap-3 text-[11.5px] font-medium text-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block size-2 rounded-full bg-blue" /> Logins
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block size-2 rounded-full bg-teal" /> Trades
            </span>
          </span>
        </div>
        {daily.length ? (
          <div className="flex min-h-[110px] items-end gap-2 overflow-x-auto px-0.5 pt-1.5">
            {daily.map((x, i) => {
              const loginH = Math.max(2, Math.round(((Number(x.logins) || 0) / maxLogins) * 70))
              const tradeH = Math.max(2, Math.round(((Number(x.trades) || 0) / maxTrades) * 70))
              return (
                <div key={`${x.date ?? i}`} className="flex min-w-[28px] flex-1 flex-col items-center gap-1">
                  <div className="flex h-[76px] items-end gap-[3px]">
                    <span
                      className="block w-2 rounded-t-[4px] bg-blue"
                      style={{ height: loginH }}
                      title={`${x.logins} logins`}
                    />
                    <span
                      className="block w-2 rounded-t-[4px] bg-teal"
                      style={{ height: tradeH }}
                      title={`${x.trades} trades`}
                    />
                  </div>
                  <div className="text-[11.5px] text-muted">{String(x.date || '').slice(8)}</div>
                </div>
              )
            })}
          </div>
        ) : (
          <span className="text-[11.5px] text-muted">No daily data</span>
        )}
      </div>

      <div className="overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-line px-4 py-3">
          <b className="text-[12.5px] font-extrabold text-ink">Client Activity</b>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="xs" onClick={() => onExport('activity', 'csv')}>
              CSV
            </Button>
            <Button variant="outline" size="xs" onClick={() => onExport('activity', 'pdf')}>
              PDF
            </Button>
            <Button variant="outline" size="xs" onClick={() => onExport('activity', 'xlsx')}>
              <FileSpreadsheet className="size-3" /> Excel
            </Button>
          </div>
        </div>
        <div className="overflow-auto">
          <Table className="min-w-[1200px]">
            <THead>
              <TR className="hover:bg-transparent">
                <TH>CLIENT</TH>
                <TH>PLAN</TH>
                <TH>STATUS</TH>
                <TH className="text-right">TRADES</TH>
                <TH className="text-right">7D</TH>
                <TH className="text-right">P&amp;L</TH>
                <TH className="text-right">ORDERS</TH>
                <TH className="text-right">OPEN POS</TH>
                <TH className="text-right">LOGINS</TH>
                <TH>LAST LOGIN</TH>
                <TH>LAST ACTIVITY</TH>
                <TH>LAST TRADE</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((x, i) => (
                <TR key={`${x.username ?? i}-${i}`}>
                  <TD>
                    <b className="text-ink">@{x.username}</b>
                    <div className="text-[11.5px] text-muted">{x.name || ''}</div>
                  </TD>
                  <TD>{x.plan}</TD>
                  <TD>
                    <Badge variant={badgeToneForStatus(x.status)}>{x.status}</Badge>
                  </TD>
                  <TD className="text-right">{x.trades}</TD>
                  <TD className="text-right">{x.trades_7d}</TD>
                  <TD className={`text-right ${pnlCls(x.pnl)}`}>{fmtMoney(x.pnl)}</TD>
                  <TD className="text-right">{x.orders}</TD>
                  <TD className="text-right">{x.open_positions}</TD>
                  <TD className="text-right">{x.login_count}</TD>
                  <TD className="whitespace-nowrap text-[11.5px]">{shortDT(x.last_login)}</TD>
                  <TD className="text-[11.5px]">
                    {x.last_activity_action || '—'}
                    <div className="text-muted">{shortDT(x.last_activity)}</div>
                  </TD>
                  <TD className="whitespace-nowrap text-[11.5px]">{shortDT(x.last_trade)}</TD>
                </TR>
              ))}
              {rows.length === 0 && (
                <TR className="hover:bg-transparent">
                  <TD colSpan={12} className="border-b-0">
                    <EmptyState icon={<Users />} title="No clients" sub="Client accounts will appear here once created." />
                  </TD>
                </TR>
              )}
            </TBody>
          </Table>
        </div>
      </div>
    </>
  )
}

/* --------------------------------- Logs --------------------------------- */

function LogsTab({
  data,
  loading,
  q,
  role,
  onQueryChange,
  onRoleChange,
  onRefresh,
  onExport,
}: {
  data: Record<string, any> | null
  loading: boolean
  q: string
  role: string
  onQueryChange: (v: string) => void
  onRoleChange: (v: string) => void
  onRefresh: () => void
  onExport: (tab: RepTab, fmt: ExportFmt) => void
}) {
  const rows: Row[] = data?.Data || []
  const roles: string[] = data?.roles || []
  return (
    <>
      <div className="mb-4 rounded-[14px] border border-line bg-card px-3.5 py-3 shadow-card">
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput
            value={q}
            onChange={onQueryChange}
            placeholder="Search user, role, action, IP..."
            className="max-w-none min-w-[200px] flex-1"
          />
          <NativeSelect
            aria-label="Filter by role"
            value={role}
            onChange={(e) => onRoleChange(e.target.value)}
            className="w-auto"
          >
            <option value="">All roles</option>
            {roles.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </NativeSelect>
          <Button variant="outline" size="sm" onClick={onRefresh} disabled={loading}>
            <RefreshCw className={loading ? 'size-3.5 animate-spin' : 'size-3.5'} /> Refresh
          </Button>
        </div>
      </div>

      <div className="overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-line px-4 py-3">
          <b className="text-[12.5px] font-extrabold text-ink">User Logs</b>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11.5px] text-muted">
              {loading ? 'Loading…' : `${rows.length} entries`}
            </span>
            <Button variant="outline" size="xs" onClick={() => onExport('logs', 'csv')}>
              CSV
            </Button>
            <Button variant="outline" size="xs" onClick={() => onExport('logs', 'pdf')}>
              PDF
            </Button>
          </div>
        </div>
        <div className="max-h-[640px] overflow-auto">
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>#</TH>
                <TH>TIME</TH>
                <TH>USER</TH>
                <TH>ROLE</TH>
                <TH>ACTION</TH>
                <TH>IP</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((l, i) => (
                <TR key={`${l.id ?? i}-${i}`}>
                  <TD className="text-muted">{i + 1}</TD>
                  <TD className="whitespace-nowrap text-[11.5px]">{shortDT(l.created_at)}</TD>
                  <TD>
                    <b className="text-ink">{l.user}</b>
                  </TD>
                  <TD>
                    <Badge variant="gray">{l.role}</Badge>
                  </TD>
                  <TD>{l.action}</TD>
                  <TD className="whitespace-nowrap font-mono text-[11.5px]">{l.ip || '—'}</TD>
                </TR>
              ))}
              {rows.length === 0 && (
                <TR className="hover:bg-transparent">
                  <TD colSpan={6} className="border-b-0">
                    <EmptyState
                      icon={<ScrollText />}
                      title={loading && !data ? 'Loading user logs…' : 'No log entries match'}
                      sub="Adjust the search text or role filter."
                    />
                  </TD>
                </TR>
              )}
            </TBody>
          </Table>
        </div>
      </div>
    </>
  )
}

/* -------------------------------- Service ------------------------------- */

function ServiceTab({
  data,
  loading,
  onExport,
}: {
  data: Record<string, any> | null
  loading: boolean
  onExport: (tab: RepTab, fmt: ExportFmt) => void
}) {
  if (!data) {
    return (
      <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">
        {loading ? 'Loading service reports…' : 'No service report data available.'}
      </div>
    )
  }
  const s = data.summary || {}
  const rows: Row[] = data.Data || []
  const days = Number(data.days) || 3
  return (
    <>
      <KpiGrid>
        <KpiCard label="Clients" value={s.clients || 0} sub="Service records" tone="blue" />
        <KpiCard label="Active" value={s.active || 0} sub="Subscription active" tone="green" />
        <KpiCard
          label={`Expiring ≤ ${days} days`}
          value={s.expiring || 0}
          sub="Send renewal alerts"
          tone="amber"
        />
        <KpiCard label="Expired" value={s.expired || 0} sub="Panel blocked" tone="red" />
      </KpiGrid>

      <div className="overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-line px-4 py-3">
          <b className="text-[12.5px] font-extrabold text-ink">
            Service Reports{' '}
            <span className="font-medium text-muted">
              · as of {data.today || istTodayStr()} · MRR {fmtMoney(s.mrr || 0)}
            </span>
          </b>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="xs" onClick={() => onExport('service', 'csv')}>
              CSV
            </Button>
            <Button variant="outline" size="xs" onClick={() => onExport('service', 'pdf')}>
              PDF
            </Button>
            <Button variant="outline" size="xs" onClick={() => onExport('service', 'xlsx')}>
              <FileSpreadsheet className="size-3" /> Excel
            </Button>
          </div>
        </div>
        <div className="overflow-auto">
          <Table className="min-w-[1100px]">
            <THead>
              <TR className="hover:bg-transparent">
                <TH>CLIENT</TH>
                <TH>PLAN</TH>
                <TH>TYPE</TH>
                <TH>SERVICE END</TH>
                <TH className="text-right">DAYS LEFT</TH>
                <TH>STATUS</TH>
                <TH className="text-right">MRR</TH>
                <TH>SUBADMIN</TH>
                <TH>PANEL</TH>
                <TH>CONTACT</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((x, i) => {
                const dl = Number(x.days_left)
                const daysCls = dl < 0 ? 'text-red' : dl <= days ? 'text-green' : ''
                const statusVariant =
                  x.status === 'Active' ? 'green' : x.status === 'Expiring' ? 'amber' : 'red'
                return (
                  <TR key={`${x.id ?? x.username ?? i}-${i}`}>
                    <TD>
                      <b className="text-ink">@{x.username}</b>
                      <div className="text-[11.5px] text-muted">{x.name || ''}</div>
                    </TD>
                    <TD>{x.plan}</TD>
                    <TD>
                      <Badge variant="gray">{x.account_type}</Badge>
                    </TD>
                    <TD className="whitespace-nowrap">{x.service_end}</TD>
                    <TD className={`text-right font-bold ${daysCls}`}>
                      {dl < 0 ? `Expired ${Math.abs(dl)}d ago` : `${dl}d`}
                    </TD>
                    <TD>
                      <Badge variant={statusVariant}>{x.status}</Badge>
                    </TD>
                    <TD className="text-right">{fmtMoney(x.mrr)}</TD>
                    <TD>{x.subadmin}</TD>
                    <TD>
                      <Badge variant={x.panel_status === 'On' ? 'green' : 'gray'}>{x.panel_status}</Badge>
                    </TD>
                    <TD className="text-[11.5px]">
                      {x.email || '—'}
                      <br />
                      {x.phone || ''}
                    </TD>
                  </TR>
                )
              })}
              {rows.length === 0 && (
                <TR className="hover:bg-transparent">
                  <TD colSpan={10} className="border-b-0">
                    <EmptyState
                      icon={<ClipboardList />}
                      title="No service records"
                      sub="Client subscriptions and service end dates will appear here."
                    />
                  </TD>
                </TR>
              )}
            </TBody>
          </Table>
        </div>
      </div>
    </>
  )
}

/* --------------------------------- Expiry ------------------------------- */

function ExpiryTab({
  data,
  loading,
  todayStr,
  sending,
  onSend,
}: {
  data: Record<string, any> | null
  loading: boolean
  todayStr: string
  sending: boolean
  onSend: () => void
}) {
  if (!data) {
    return (
      <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">
        {loading ? 'Loading expiry notifications…' : 'No expiry notification data available.'}
      </div>
    )
  }
  const days = Number(data.days) || 3
  const exp: Row[] = data.expiring || []
  return (
    <>
      <div className={`${BANNER_BASE} ${exp.length ? BANNER_WARN : BANNER_OK}`}>
        <Clock className="size-4 shrink-0" />
        <span>
          <b>Expiry notifications:</b> clients with subscription ending within <b>{days} day(s)</b> (configurable in
          System &amp; SMTP).{' '}
          {exp.length
            ? 'These clients will be blocked automatically once expired.'
            : 'No clients are expiring in this window.'}{' '}
          <Link to="/admin/system" className="font-bold underline underline-offset-2 hover:no-underline">
            Configure SMTP &amp; alert days →
          </Link>
        </span>
      </div>

      <KpiGrid>
        <KpiCard
          label="Expiring Soon"
          value={exp.length}
          sub={`Within ${days} day(s) of ${todayStr}`}
          tone="amber"
        />
        <KpiCard
          label="Already Expired"
          value={data.expired_count || 0}
          sub="Panel access blocked"
          tone="red"
        />
        <KpiCard label="Alert Window" value={`${days} days`} sub="Configurable in settings" tone="blue" />
        <KpiCard label="SMTP Delivery" value={<span className="text-[14px]">Email alerts</span>} sub="Configure SMTP in System & SMTP" tone="teal" />
      </KpiGrid>

      <div className="overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-line px-4 py-3">
          <b className="text-[12.5px] font-extrabold text-ink">Expiring Clients (≤ {days} days)</b>
          <Button variant="teal" size="sm" onClick={onSend} disabled={sending}>
            <Send className="size-3.5" /> {sending ? 'Sending…' : 'Send Expiry Alerts Now'}
          </Button>
        </div>
        {exp.length ? (
          <div className="overflow-auto">
            <Table>
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>CLIENT</TH>
                  <TH>PLAN</TH>
                  <TH>SERVICE END</TH>
                  <TH className="text-right">DAYS LEFT</TH>
                  <TH>EMAIL</TH>
                  <TH>PHONE</TH>
                  <TH>ACCOUNT TYPE</TH>
                </TR>
              </THead>
              <TBody>
                {exp.map((x, i) => (
                  <TR key={`${x.id ?? x.username ?? i}-${i}`}>
                    <TD>
                      <b className="text-ink">@{x.username}</b>
                      <div className="text-[11.5px] text-muted">{x.name || ''}</div>
                    </TD>
                    <TD>{x.plan}</TD>
                    <TD>{x.service_end}</TD>
                    <TD className="text-right">
                      <Badge variant={Number(x.days_left) <= 1 ? 'red' : 'amber'}>
                        {x.days_left} day{Number(x.days_left) === 1 ? '' : 's'}
                      </Badge>
                    </TD>
                    <TD className="text-[11.5px]">{x.email || '—'}</TD>
                    <TD className="text-[11.5px]">{x.phone || '—'}</TD>
                    <TD>
                      <Badge variant="gray">{x.account_type}</Badge>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        ) : (
          <EmptyState
            icon={<CheckCircle2 />}
            title="No expiring clients in the alert window"
            sub="You will see clients here when their service end date is within the configured number of days."
          />
        )}
      </div>
    </>
  )
}

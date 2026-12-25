import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ClipboardList, Download, Inbox, Loader2, Play, RefreshCw } from 'lucide-react'
import { api } from '@/lib/api'
import { cn, downloadTextFile, fmtMoney, fmtNum, istTodayStr, rowsToCsv } from '@/lib/utils'
import { toast } from '@/stores/ui'
import { EmptyState, PageHeader } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid, SearchInput, StatMini, TagChip } from '@/components/shared/Primitives'
import { Badge, type BadgeVariant } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { PillTabs } from '@/components/ui/tabs'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'

interface StStrategy {
  key: string
  strategy_name: string
  strategy_family: string
  group_name: string
  symbol: string
  configured?: boolean
  total_trades: number
  closed: number
  open: number
  wins: number
  losses: number
  win_rate: number
  pnl: number
  avg_pnl?: number
  qty: number
  first_entry?: string
  last_exit?: string
  users?: number
  test_trades?: number
  [key: string]: any
}

interface StSummary {
  total_strategies?: number
  traded_strategies?: number
  total_trades?: number
  closed?: number
  open?: number
  total_pnl?: number
  wins?: number
  losses?: number
  win_rate?: number
  test_trades?: number
  [key: string]: any
}

interface StData {
  Status?: boolean
  message?: string
  date: string
  today?: string
  is_today?: boolean
  summary?: StSummary
  strategies?: StStrategy[]
}

interface StTrade {
  id?: number
  username?: string
  strategy_family?: string
  strategy_name?: string
  group_name?: string
  symbol?: string
  exchange?: string
  trade_type?: string
  entry_date?: string
  entry_clock?: string
  entry_price?: number
  exit_date?: string
  exit_clock?: string
  exit_price?: number | null
  quantity?: number
  pnl?: number
  pnl_pct?: number | null
  target?: number | null
  sl?: number | null
  exit_reason?: string
  execution_mode?: string
  status?: string
  duration_min?: number | null
  is_test?: boolean
  [key: string]: any
}

interface StDetail {
  Status?: boolean
  date?: string
  strategy?: string
  group?: string
  summary?: Record<string, any>
  trades?: StTrade[]
  [key: string]: any
}

interface StDialog {
  strategy_name: string
  group_name: string
  date: string
  loading: boolean
  detail: StDetail | null
}

const ST_REASON_BADGE: Record<string, BadgeVariant> = {
  TARGET: 'green',
  STOPLOSS: 'red',
  TIME_EXIT: 'blue',
  OPEN: 'amber',
}

/* ------------------------------------------------------------------ */
/* Trades dialog                                                       */
/* ------------------------------------------------------------------ */

function StDetailModal({
  dialog,
  testing,
  onClose,
  onExport,
  onTest,
}: {
  dialog: StDialog
  testing: boolean
  onClose: () => void
  onExport: () => void
  onTest: () => void
}) {
  const detail = dialog.detail
  const botLabel = dialog.group_name && dialog.group_name !== '-' ? dialog.group_name : '—'
  const s = (detail && detail.summary) || {}
  const trades: StTrade[] = (detail && detail.trades) || []
  const first: StTrade = trades[0] || {}
  const pnl = Number(s.pnl || 0)

  let body: ReactNode
  if (dialog.loading) {
    body = (
      <div className="py-9 text-center text-muted">
        <Loader2 className="mx-auto mb-2 size-6 animate-spin text-teal" />
        <div className="text-[13.5px] font-bold text-ink2">Loading trades…</div>
      </div>
    )
  } else if (!detail) {
    body = <EmptyState icon={<Inbox />} title="Unable to load trades" />
  } else {
    body = (
      <>
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <TagChip>{first.strategy_family || 'Strategy'}</TagChip>
          <TagChip className="border-line bg-soft text-ink2">Bot: {botLabel}</TagChip>
          <TagChip className="border-line bg-soft text-ink2">Symbol: {first.symbol || '—'}</TagChip>
          <TagChip className="border-line bg-soft text-ink2">Date: {detail.date || dialog.date}</TagChip>
          {!!s.test_trades && (
            <TagChip className="border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-400/25 dark:bg-indigo-400/10 dark:text-indigo-200">
              {s.test_trades} Test Trade{s.test_trades === 1 ? '' : 's'}
            </TagChip>
          )}
        </div>

        <div className="my-2.5 mb-3.5 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <StatMini label="Total Trades" value={s.total_trades || 0} className="min-w-0" />
          <StatMini label="Closed / Open" value={`${s.closed || 0} / ${s.open || 0}`} className="min-w-0" />
          <StatMini
            label="Net P&L"
            value={fmtMoney(pnl)}
            className="min-w-0"
            valueClassName={pnl > 0 ? 'text-green' : pnl < 0 ? 'text-red' : undefined}
          />
          <StatMini label="Win Rate" value={`${Number(s.win_rate || 0).toFixed(1)}%`} className="min-w-0" />
          <StatMini
            label="Best / Worst"
            className="min-w-0"
            valueClassName="text-[12.5px]"
            value={
              <>
                <span className="text-green">{fmtMoney(s.best || 0)}</span>
                <span className="text-muted"> / </span>
                <span className="text-red">{fmtMoney(s.worst || 0)}</span>
              </>
            }
          />
          <StatMini
            label="First Entry / Last Exit"
            className="min-w-0"
            valueClassName="text-[13px]"
            value={`${s.first_entry || '—'} / ${s.last_exit || '—'}`}
          />
        </div>

        {trades.length ? (
          <>
            <div className="thin-scrollbar max-h-[430px] overflow-auto rounded-[10px] border border-line">
              <Table className="min-w-[1160px]">
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH className="sticky top-0 z-[2]">#</TH>
                    <TH className="sticky top-0 z-[2]">USER</TH>
                    <TH className="sticky top-0 z-[2]">SYMBOL</TH>
                    <TH className="sticky top-0 z-[2]">TYPE</TH>
                    <TH className="sticky top-0 z-[2]">ENTRY TIME</TH>
                    <TH className="sticky top-0 z-[2] text-right">ENTRY PRICE</TH>
                    <TH className="sticky top-0 z-[2]">EXIT TIME</TH>
                    <TH className="sticky top-0 z-[2] text-right">EXIT PRICE</TH>
                    <TH className="sticky top-0 z-[2] text-right">QTY</TH>
                    <TH className="sticky top-0 z-[2] text-right">P&amp;L</TH>
                    <TH className="sticky top-0 z-[2] text-right">P&amp;L %</TH>
                    <TH className="sticky top-0 z-[2]">EXIT REASON</TH>
                    <TH className="sticky top-0 z-[2]">MODE</TH>
                    <TH className="sticky top-0 z-[2]">STATUS</TH>
                  </TR>
                </THead>
                <TBody>
                  {trades.map((t, i) => {
                    const tPnl = Number(t.pnl || 0)
                    const pCls = tPnl > 0 ? 'text-green' : tPnl < 0 ? 'text-red' : ''
                    const reasonVariant = ST_REASON_BADGE[String(t.exit_reason || '')] || 'gray'
                    return (
                      <TR key={t.id ?? i}>
                        <TD className="text-muted">{i + 1}</TD>
                        <TD>
                          <b>@{t.username || '—'}</b>
                        </TD>
                        <TD>
                          <b>{t.symbol}</b>
                          <div className="text-[11px] text-muted">{t.exchange || ''}</div>
                        </TD>
                        <TD>
                          <Badge variant={t.trade_type === 'BUY' ? 'green' : 'red'}>{t.trade_type}</Badge>
                        </TD>
                        <TD className="whitespace-nowrap">
                          <b>{t.entry_clock || '—'}</b>
                          {t.entry_date && <div className="text-[11px] text-muted">{t.entry_date}</div>}
                        </TD>
                        <TD className="whitespace-nowrap text-right">
                          <b>{fmtNum(t.entry_price, 2)}</b>
                        </TD>
                        <TD className="whitespace-nowrap">
                          {t.exit_clock ? (
                            <>
                              <b>{t.exit_clock}</b>
                              {t.duration_min != null && <span className="font-medium text-muted"> ({t.duration_min}m)</span>}
                              {t.exit_date && <div className="text-[11px] text-muted">{t.exit_date}</div>}
                            </>
                          ) : (
                            <Badge variant="amber">Open</Badge>
                          )}
                        </TD>
                        <TD className="whitespace-nowrap text-right">
                          {t.exit_price != null ? <b>{fmtNum(t.exit_price, 2)}</b> : '—'}
                        </TD>
                        <TD className="text-right">{fmtNum(t.quantity, 0)}</TD>
                        <TD className={cn('whitespace-nowrap text-right font-bold', pCls)}>{fmtMoney(t.pnl)}</TD>
                        <TD className={cn('whitespace-nowrap text-right', pCls)}>
                          {t.pnl_pct != null ? `${Number(t.pnl_pct) >= 0 ? '+' : ''}${Number(t.pnl_pct).toFixed(2)}%` : '—'}
                        </TD>
                        <TD>
                          <Badge variant={reasonVariant}>{String(t.exit_reason || '—').replace('_', ' ')}</Badge>
                        </TD>
                        <TD>
                          <span className="whitespace-nowrap">
                            {t.execution_mode}
                            {t.is_test && (
                              <Badge variant="indigo" className="ml-1">
                                TEST
                              </Badge>
                            )}
                          </span>
                        </TD>
                        <TD>
                          <Badge variant={t.status === 'Closed' ? 'green' : 'amber'}>{t.status}</Badge>
                        </TD>
                      </TR>
                    )
                  })}
                </TBody>
              </Table>
            </div>
            <div className="mt-2 text-[11.5px] leading-relaxed text-muted">
              Showing all {trades.length} trade{trades.length === 1 ? '' : 's'} for <b className="text-ink2">{dialog.strategy_name}</b> on{' '}
              {detail.date || dialog.date} (bot: {botLabel}). Click &ldquo;Test This Strategy&rdquo; to add test entry &amp; exit trades.
            </div>
          </>
        ) : (
          <div className="rounded-xl border border-line">
            <EmptyState
              icon={<Inbox />}
              title={`No trades on ${detail.date || dialog.date} for this strategy`}
              sub="Click “Test This Strategy” to generate test entry & exit trades for today."
            />
          </div>
        )}
      </>
    )
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={
        <span className="inline-flex flex-wrap items-center gap-2">
          <ClipboardList className="size-4 text-teal" /> {dialog.strategy_name} — Today&apos;s Trades{' '}
          <Badge variant="teal">{dialog.date || ''}</Badge>
        </span>
      }
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
          <Button variant="outline" size="sm" onClick={onExport}>
            <Download className="size-3.5" /> Export CSV
          </Button>
          <Button variant="teal" size="sm" onClick={onTest} disabled={testing}>
            {testing ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5" />} Test This Strategy
          </Button>
        </>
      }
    >
      {body}
    </Modal>
  )
}

/* ------------------------------------------------------------------ */
/* Strategy Today page                                                 */
/* ------------------------------------------------------------------ */

export function StrategyTodayPage() {
  const [date, setDate] = useState(() => istTodayStr())
  const [data, setData] = useState<StData | null>(null)
  const [family, setFamily] = useState('ALL')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [loaded, setLoaded] = useState(false)
  const [dialog, setDialog] = useState<StDialog | null>(null)
  const [dialogTesting, setDialogTesting] = useState(false)
  const [busyRowKey, setBusyRowKey] = useState<string | null>(null)

  const reqSeq = useRef(0)
  const dialogSeq = useRef(0)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const d = await api<StData>('/strategy-today')
      if (cancelled) return
      if (!d || !d.Status) {
        if (d && d.message) toast(d.message, 'error')
        setLoading(false)
        setLoaded(true)
        return
      }
      setData(d)
      setDate(d.date)
      setLoading(false)
      setLoaded(true)
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const strategies = data?.strategies || []
  const summary: StSummary = data?.summary || {}

  const counts: Record<string, number> = {}
  strategies.forEach((x) => {
    counts[x.strategy_family] = (counts[x.strategy_family] || 0) + 1
  })
  const fams = ['ALL', ...Object.keys(counts)]
  const activeFamily = fams.includes(family) ? family : 'ALL'
  const famItems = fams.map((f) => ({
    key: f,
    label: f === 'ALL' ? 'All Strategies' : f,
    count: f === 'ALL' ? strategies.length : counts[f],
  }))

  const q = search.toLowerCase().trim()
  const rows = strategies.filter(
    (x) =>
      (activeFamily === 'ALL' || x.strategy_family === activeFamily) &&
      (!q || `${x.strategy_name} ${x.group_name} ${x.strategy_family} ${x.symbol}`.toLowerCase().includes(q)),
  )
  const isInc = (x: StStrategy) => (x.strategy_family || '') === 'Increnzo_Strategy'
  const mainRows = rows.filter((x) => !isInc(x))
  const incRows = rows.filter(isInc)
  const displayRows: (StStrategy & { __section?: string })[] = incRows.length
    ? [...mainRows, { __section: 'Increnzo_Strategy' } as any, ...incRows]
    : mainRows

  async function loadForDate(
    dateParam: string,
    opts: { resetFamily?: boolean; notify?: boolean; showLoading?: boolean } = {},
  ) {
    const seq = ++reqSeq.current
    if (opts.showLoading) setLoading(true)
    const query = dateParam ? '?date=' + encodeURIComponent(dateParam) : ''
    const d = await api<StData>('/strategy-today' + query)
    if (seq !== reqSeq.current) return null
    setLoading(false)
    if (!d || !d.Status) {
      if (d && d.message) toast(d.message, 'error')
      return null
    }
    setData(d)
    setDate(d.date)
    if (opts.resetFamily) setFamily('ALL')
    if (opts.notify) toast('Loaded strategies for ' + d.date, 'success')
    return d
  }

  async function reloadList() {
    const seq = ++reqSeq.current
    const query = '?date=' + encodeURIComponent(date || '')
    const d = await api<StData>('/strategy-today' + query)
    if (seq !== reqSeq.current) return
    if (d && d.Status) {
      setData(d)
      setDate(d.date)
    }
  }

  async function onDateChange(v: string) {
    setDate(v || '')
    setFamily('ALL')
    await loadForDate(v || '', { resetFamily: true, notify: true, showLoading: true })
  }

  async function refresh() {
    await loadForDate(date, { showLoading: true })
  }

  async function openStrategy(name: string, group?: string) {
    const g = group || '-'
    const dlgDate = date || ''
    const seq = ++dialogSeq.current
    setDialog({ strategy_name: name, group_name: g, date: dlgDate, loading: true, detail: null })
    const query = `?date=${encodeURIComponent(dlgDate)}&strategy=${encodeURIComponent(name)}&group=${encodeURIComponent(group || '')}`
    const d = await api<StDetail>('/strategy-today/trades' + query)
    if (seq !== dialogSeq.current) return
    setDialog({
      strategy_name: name,
      group_name: g,
      date: dlgDate,
      loading: false,
      detail: d && d.Status ? d : null,
    })
    if (!d || !d.Status) toast((d && d.message) || 'Failed to load trades', 'error')
  }

  function closeDialog() {
    dialogSeq.current++
    setDialog(null)
  }

  function rowKeyOf(name: string, group?: string) {
    return `${name}|${group || ''}`
  }

  async function quickTest(name: string, group?: string) {
    const key = rowKeyOf(name, group)
    if (busyRowKey !== null || dialogTesting) return
    setBusyRowKey(key)
    const d = await api('/strategy-today/test', 'POST', {
      strategy_name: name,
      group_name: group || '',
      date: date || '',
    })
    setBusyRowKey(null)
    if (d && d.Status) {
      toast(d.message || 'Test trades generated', 'success')
      await reloadList()
      await openStrategy(name, group)
    } else toast((d && d.message) || 'Test failed', 'error')
  }

  async function dialogTest() {
    if (!dialog || dialogTesting) return
    const dlg = dialog
    const seqAtStart = dialogSeq.current
    setDialogTesting(true)
    const d = await api('/strategy-today/test', 'POST', {
      strategy_name: dlg.strategy_name,
      group_name: dlg.group_name || '',
      date: dlg.date || '',
    })
    setDialogTesting(false)
    if (d && d.Status) {
      toast(d.message || 'Test trades generated', 'success')
      await reloadList()
      // If the user closed the dialog while the test was running, don't reopen it.
      if (dialogSeq.current !== seqAtStart) return
      await openStrategy(dlg.strategy_name, dlg.group_name)
    } else toast((d && d.message) || 'Test failed', 'error')
  }

  function dialogExportCsv() {
    if (!dialog) return
    const detail = dialog.detail
    const trades: StTrade[] = (detail && detail.trades) || []
    if (!trades.length) {
      toast('No trades to export', 'warn')
      return
    }
    const head = [
      '#', 'Strategy', 'Family', 'Bot', 'User', 'Symbol', 'Exchange', 'Type', 'Entry Date', 'Entry Time', 'Entry Price',
      'Exit Date', 'Exit Time', 'Exit Price', 'Qty', 'PnL', 'PnL %', 'Exit Reason', 'Mode', 'Test', 'Status',
    ]
    const csvRows = trades.map((t, i) => [
      i + 1, t.strategy_name, t.strategy_family, t.group_name, t.username, t.symbol, t.exchange, t.trade_type,
      t.entry_date, t.entry_clock, t.entry_price, t.exit_date, t.exit_clock, t.exit_price ?? '', t.quantity, t.pnl,
      t.pnl_pct ?? '', t.exit_reason, t.execution_mode, t.is_test ? 'YES' : 'NO', t.status,
    ])
    const safeName = String(dialog.strategy_name).replace(/[^a-z0-9]+/gi, '_')
    downloadTextFile(`StrategyToday_${safeName}_${detail?.date || dialog.date}.csv`, rowsToCsv(head, csvRows))
    toast('Trades CSV exported', 'success')
  }

  // Keep the family selection valid when the underlying list changes.
  useEffect(() => {
    if (family !== activeFamily) setFamily(activeFamily)
  }, [family, activeFamily])

  const dateIsToday = data ? data.date === (data.today || '') : false
  const resolvedDateLabel = dateIsToday ? `${data?.date} (Today)` : data?.date || date || '—'

  const showingText = `· showing ${rows.length} of ${strategies.length} strategies`

  return (
    <>
      <PageHeader
        title="Strategy Today"
        crumb="Strategy Today"
        sub={`All strategies for ${resolvedDateLabel} with entry & exit — click any strategy to open its trades dialog`}
        actions={
          <>
            <Input
              type="date"
              value={date}
              onChange={(e) => void onDateChange(e.target.value)}
              className="h-[35px] w-auto bg-card"
              aria-label="Strategy date"
            />
            <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={loading}>
              <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} /> Refresh
            </Button>
          </>
        }
      />

      <KpiGrid>
        <KpiCard
          label="Strategies"
          value={summary.total_strategies || 0}
          tone="blue"
          sub={`${summary.traded_strategies || 0} traded · ${(summary.total_strategies || 0) - (summary.traded_strategies || 0)} no trades`}
        />
        <KpiCard
          label="Trades Today"
          value={summary.total_trades || 0}
          tone="teal"
          sub={`${summary.closed || 0} closed · ${summary.open || 0} open${summary.test_trades ? ` · ${summary.test_trades} test` : ''}`}
        />
        <KpiCard
          label="Total P&L"
          value={fmtMoney(summary.total_pnl || 0)}
          tone={(summary.total_pnl || 0) >= 0 ? 'green' : 'red'}
          sub="Entries & exits booked"
        />
        <KpiCard
          label="Win Rate"
          value={`${Number(summary.win_rate || 0).toFixed(1)}%`}
          tone="amber"
          sub={`${summary.wins || 0} wins · ${summary.losses || 0} losses`}
        />
      </KpiGrid>

      <div className="mb-4 rounded-[14px] border border-line bg-card px-3.5 py-3 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <PillTabs items={famItems} value={activeFamily} onChange={setFamily} className="mb-0" />
          <SearchInput value={search} onChange={setSearch} placeholder="Search strategy / bot…" className="max-w-[210px]" />
        </div>
        <div className="mt-2.5 text-[11.5px] leading-relaxed text-muted">
          Click a strategy row (or <b className="text-ink2">Trades</b>) to see every trade of that strategy for the day in a table — entry time
          &amp; price, exit time &amp; price, qty, P&amp;L, exit reason. Use <b className="text-ink2">Test</b> to generate test entry &amp; exit
          trades for any strategy.
        </div>
      </div>

      <div className="overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div>
            <b className="text-[12.5px] text-ink">Strategies — Entry &amp; Exit</b>{' '}
            <span className="text-[11.5px] text-muted">{showingText}</span>
          </div>
          <span className="text-[11.5px] text-muted">Date: {data?.date || date || '—'} · All times IST</span>
        </div>

        <div className="overflow-auto">
          <Table className="min-w-[900px]">
            <THead>
              <TR className="hover:bg-transparent">
                <TH>#</TH>
                <TH>STRATEGY</TH>
                <TH>FAMILY / BOT</TH>
                <TH className="text-right">TRADES</TH>
                <TH>FIRST ENTRY</TH>
                <TH>LAST EXIT</TH>
                <TH className="text-right">QTY</TH>
                <TH className="text-right">P&amp;L</TH>
                <TH className="text-right">WIN %</TH>
                <TH>STATUS</TH>
                <TH className="w-[128px] min-w-[128px]">ACTION</TH>
              </TR>
            </THead>
            <TBody>
              {loading && !data ? (
                <TR className="hover:bg-transparent">
                  <TD colSpan={11} className="border-b-0 py-9 text-center text-muted">
                    <Loader2 className="mx-auto mb-2 size-5 animate-spin text-teal" />
                    Loading strategies…
                  </TD>
                </TR>
              ) : !rows.length ? (
                <TR className="hover:bg-transparent">
                  <TD colSpan={11} className="border-b-0 p-0">
                    <EmptyState
                      icon={<Inbox />}
                      title={!data && loaded ? 'Unable to load strategies' : 'No strategies match this filter'}
                      sub={
                        !data && loaded
                          ? 'Use the Refresh button above to try again.'
                          : 'Try another family tab, clear the search, or test a strategy from another family.'
                      }
                    />
                  </TD>
                </TR>
              ) : (
                displayRows.map((x, i) => {
                  if (x.__section) {
                    return (
                      <TR key="__inc_section" className="bg-slate-100/80 hover:bg-slate-100/80 dark:bg-slate-800/50">
                        <TD colSpan={11} className="py-2">
                          <span className="inline-flex items-center gap-2 text-[11.5px] font-bold uppercase tracking-[.6px] text-slate-500 dark:text-slate-400">
                            <span className="inline-block size-2 rounded-full bg-slate-400" />
                            Increnzo_Strategy
                            <span className="font-medium normal-case tracking-normal text-slate-400">
                              · {incRows.length} strateg{incRows.length === 1 ? 'y' : 'ies'}
                            </span>
                          </span>
                        </TD>
                      </TR>
                    )
                  }
                  const hasTrades = x.total_trades > 0
                  const pCls = x.pnl > 0 ? 'text-green' : x.pnl < 0 ? 'text-red' : ''
                  const wCls = x.win_rate >= 60 ? 'text-green' : x.win_rate > 0 && x.win_rate < 40 ? 'text-red' : ''
                  const rowKey = rowKeyOf(x.strategy_name, x.group_name)
                  const busy = busyRowKey === rowKey
                  const rowNum = i < mainRows.length ? i + 1 : i
                  return (
                    <TR
                      key={x.key || rowKey + i}
                      className="cursor-pointer"
                      title={`Click to open all trades of ${x.strategy_name}`}
                      onClick={() => void openStrategy(x.strategy_name, x.group_name)}
                    >
                      <TD className="text-muted">{rowNum}</TD>
                      <TD>
                        <b>{x.strategy_name}</b>
                        {!!x.test_trades && (
                          <Badge variant="indigo" className="ml-1 px-1.5 py-px text-[9.5px]">
                            {x.test_trades} TEST
                          </Badge>
                        )}
                        <div className="text-[11px] text-muted">
                          {x.symbol}
                          {x.configured ? ' · bot configured' : ''}
                        </div>
                      </TD>
                      <TD>
                        <TagChip>{x.strategy_family}</TagChip>
                        <div className="mt-[3px] text-[11px] text-muted">{x.group_name}</div>
                      </TD>
                      <TD className="text-right">
                        <b>{x.total_trades}</b>
                        <div className="text-[11px] text-muted">{hasTrades ? `${x.wins}W / ${x.losses}L` : '—'}</div>
                      </TD>
                      <TD className="whitespace-nowrap">
                        {hasTrades ? <b>{x.first_entry || '—'}</b> : <span className="text-muted">—</span>}
                      </TD>
                      <TD className="whitespace-nowrap">
                        {hasTrades ? <b>{x.last_exit || '—'}</b> : <span className="text-muted">—</span>}
                      </TD>
                      <TD className="whitespace-nowrap text-right">{x.qty ? fmtNum(x.qty, 0) : '—'}</TD>
                      <TD className={cn('whitespace-nowrap text-right font-bold', hasTrades ? pCls : 'text-muted')}>
                        {hasTrades ? fmtMoney(x.pnl) : '—'}
                      </TD>
                      <TD className="whitespace-nowrap text-right">
                        <span className={hasTrades ? wCls : 'text-muted'}>
                          {hasTrades ? `${Number(x.win_rate || 0).toFixed(1)}%` : '—'}
                        </span>
                      </TD>
                      <TD>
                        {hasTrades ? (
                          <span className="flex flex-wrap items-center gap-1">
                            {x.open > 0 && <Badge variant="amber">{x.open} Open</Badge>}
                            <Badge variant="green">{x.closed} Closed</Badge>
                            {!!x.test_trades && <Badge variant="indigo">{x.test_trades} Test</Badge>}
                          </span>
                        ) : (
                          <Badge variant="gray">No trades today</Badge>
                        )}
                      </TD>
                      <TD className="whitespace-nowrap">
                        <div className="flex items-center gap-1">
                          <Button
                            variant="teal"
                            size="xs"
                            title="Open all trades"
                            onClick={(e) => {
                              e.stopPropagation()
                              void openStrategy(x.strategy_name, x.group_name)
                            }}
                          >
                            Trades
                          </Button>
                          <Button
                            variant="outline"
                            size="xs"
                            disabled={busy || (busyRowKey !== null && !busy)}
                            onClick={(e) => {
                              e.stopPropagation()
                              void quickTest(x.strategy_name, x.group_name)
                            }}
                          >
                            {busy ? <Loader2 className="size-3 animate-spin" /> : <Play className="size-3" />} Test
                          </Button>
                        </div>
                      </TD>
                    </TR>
                  )
                })
              )}
            </TBody>
          </Table>
        </div>
      </div>

      {dialog && (
        <StDetailModal
          dialog={dialog}
          testing={dialogTesting}
          onClose={closeDialog}
          onExport={dialogExportCsv}
          onTest={() => void dialogTest()}
        />
      )}
    </>
  )
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  ChevronsUpDown,
  ClipboardList,
  Download,
  Inbox,
  Loader2,
  RefreshCw,
} from 'lucide-react'
import { api } from '@/lib/api'
import { cn, downloadTextFile, fmtMoney, fmtNum, istTodayStr, rowsToCsv } from '@/lib/utils'
import { toast } from '@/stores/ui'
import { EmptyState, PageHeader } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid, SearchInput, StatMini, TagChip } from '@/components/shared/Primitives'
import { Badge, type BadgeVariant } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/dialog'
import { PillTabs } from '@/components/ui/tabs'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'

/* ==========================================================================
   Admin: Strategy Win Rate — strategy-wise all-time and today win rate with
   a trade-wise drill-down (Admin panel only).
   ========================================================================== */

interface WrStrategy {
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
  today_trades: number
  today_closed: number
  today_open: number
  today_wins: number
  today_losses: number
  today_win_rate: number
  today_pnl: number
  today_avg_pnl?: number
  last_entry?: string
  users?: number
  [key: string]: any
}

interface WrSummary {
  total_strategies?: number
  traded_strategies?: number
  today_traded_strategies?: number
  total_trades?: number
  closed?: number
  open?: number
  wins?: number
  losses?: number
  win_rate?: number
  total_pnl?: number
  today_trades?: number
  today_closed?: number
  today_open?: number
  today_wins?: number
  today_losses?: number
  today_win_rate?: number
  today_pnl?: number
  [key: string]: any
}

interface WrData {
  Status?: boolean
  message?: string
  today?: string
  summary?: WrSummary
  strategies?: WrStrategy[]
}

interface WrTrade {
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
  entry_time?: string
  entry_price?: number
  exit_date?: string
  exit_clock?: string
  exit_time?: string
  exit_price?: number | null
  quantity?: number
  pnl?: number
  pnl_pct?: number | null
  exit_reason?: string
  execution_mode?: string
  status?: string
  duration_min?: number | null
  [key: string]: any
}

interface WrDetail {
  Status?: boolean
  strategy?: string
  group?: string
  scope?: 'all' | 'today'
  date?: string
  summary?: Record<string, any>
  trades?: WrTrade[]
  [key: string]: any
}

interface WrDialog {
  row: WrStrategy
  scope: 'all' | 'today'
  loading: boolean
  detail: WrDetail | null
}

const FAMILIES = ['ALL', 'Scalping', 'Option Strategy', 'Pattern', 'Golden Strategy', 'ChartingPlatform', 'Increnzo_Strategy', 'Other']

const WR_REASON_BADGE: Record<string, BadgeVariant> = {
  TARGET: 'green',
  STOPLOSS: 'red',
  TIME_EXIT: 'blue',
  OPEN: 'amber',
}

function rateColor(rate: number, hasTrades: boolean): string {
  if (!hasTrades) return 'text-muted'
  if (rate >= 60) return 'text-green'
  if (rate >= 40) return 'text-amber'
  return 'text-red'
}

function rateBarColor(rate: number, hasTrades: boolean): string {
  if (!hasTrades) return 'bg-line'
  if (rate >= 60) return 'bg-emerald-500'
  if (rate >= 40) return 'bg-amber-500'
  return 'bg-red-500'
}

function WinRateCell({ rate, wins, losses }: { rate: number; wins: number; losses: number }) {
  const has = wins + losses > 0
  const r = Math.max(0, Math.min(100, Number(rate || 0)))
  return (
    <div className="min-w-[110px]">
      <div className="flex items-center justify-end gap-2">
        <span className={cn('text-[13px] font-extrabold tabular-nums', rateColor(r, has))}>
          {has ? `${r.toFixed(1)}%` : '—'}
        </span>
      </div>
      <div className="mt-1 ml-auto h-1.5 w-full overflow-hidden rounded-full bg-line">
        <div className={cn('h-full rounded-full transition-all', rateBarColor(r, has))} style={{ width: `${has ? r : 0}%` }} />
      </div>
      <div className="mt-0.5 text-right text-[10.5px] text-muted">
        {wins}W / {losses}L
      </div>
    </div>
  )
}

function SortIcon({ state }: { state: '' | 'asc' | 'desc' }) {
  if (state === 'asc') return <ArrowUp className="size-3 shrink-0 text-teal" />
  if (state === 'desc') return <ArrowDown className="size-3 shrink-0 text-teal" />
  return <ChevronsUpDown className="size-3 shrink-0 text-muted/70" />
}

/* ------------------------------------------------------------------ */
/* Trades dialog                                                       */
/* ------------------------------------------------------------------ */

function WrTradesModal({
  dialog,
  onClose,
  onScope,
}: {
  dialog: WrDialog
  onClose: () => void
  onScope: (scope: 'all' | 'today') => void
}) {
  const detail = dialog.detail
  const s = (detail && detail.summary) || {}
  const trades: WrTrade[] = (detail && detail.trades) || []
  const pnl = Number(s.pnl || 0)
  const row = dialog.row
  const PAGE_SIZE = 50
  const [page, setPage] = useState(1)
  useEffect(() => {
    setPage(1)
  }, [dialog.scope, detail])
  const totalPages = Math.max(1, Math.ceil(trades.length / PAGE_SIZE))
  const safePage = Math.max(1, Math.min(totalPages, page))
  const pageTrades = trades.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  const exportCsv = () => {
    if (!trades.length) {
      toast('No trades to export', 'warn')
      return
    }
    const columns = [
      '#',
      'User',
      'Strategy',
      'Bot / Group',
      'Symbol',
      'Exchange',
      'Type',
      'Entry Time',
      'Entry Price',
      'Exit Time',
      'Exit Price',
      'Qty',
      'PnL',
      'PnL %',
      'Exit Reason',
      'Mode',
      'Status',
    ]
    const rows = trades.map((t, i) => [
      i + 1,
      t.username || '',
      t.strategy_name || '',
      t.group_name || '',
      t.symbol || '',
      t.exchange || '',
      t.trade_type || '',
      t.entry_time || '',
      t.entry_price ?? '',
      t.exit_time || '',
      t.exit_price ?? '',
      t.quantity ?? '',
      t.pnl ?? '',
      t.pnl_pct ?? '',
      t.exit_reason || '',
      t.execution_mode || '',
      t.status || '',
    ])
    const csv = rowsToCsv(columns, rows)
    const scopeLabel = dialog.scope === 'today' ? 'Today' : 'All'
    downloadTextFile(
      `StrategyWinRate_${row.strategy_name.replace(/[^A-Za-z0-9]+/g, '_')}_${scopeLabel}.csv`,
      csv,
      'text/csv;charset=utf-8',
    )
    toast(`CSV exported (${trades.length} trades)`, 'success')
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={
        <span className="inline-flex flex-wrap items-center gap-2">
          <ClipboardList className="size-4 text-teal" /> {row.strategy_name} — Trades
        </span>
      }
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={!trades.length}>
            <Download className="size-3.5" /> Export CSV
          </Button>
        </>
      }
    >
      <div className="mb-2.5 flex flex-wrap items-center gap-2">
        <TagChip>{row.strategy_family || 'Strategy'}</TagChip>
        <TagChip className="border-line bg-soft text-ink2">Bot: {row.group_name && row.group_name !== '-' ? row.group_name : '—'}</TagChip>
        <TagChip className="border-line bg-soft text-ink2">Symbol: {row.symbol || '—'}</TagChip>
        <Badge variant={dialog.scope === 'today' ? 'teal' : 'indigo'}>
          {dialog.scope === 'today' ? `Today · ${detail?.date || ''}` : 'All Time'}
        </Badge>
      </div>

      <PillTabs
        className="mb-3"
        value={dialog.scope}
        onChange={(k) => {
          if (k !== dialog.scope) onScope(k === 'today' ? 'today' : 'all')
        }}
        items={[
          { key: 'all', label: 'All Trades' },
          { key: 'today', label: "Today's Trades" },
        ]}
      />

      {dialog.loading ? (
        <div className="py-9 text-center text-muted">
          <Loader2 className="mx-auto mb-2 size-6 animate-spin text-teal" />
          <div className="text-[13.5px] font-bold text-ink2">Loading trades…</div>
        </div>
      ) : !detail ? (
        <EmptyState icon={<Inbox />} title="Unable to load trades" />
      ) : (
        <>
          <div className="my-2.5 mb-3.5 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            <StatMini label="Total Trades" value={s.total_trades || 0} className="min-w-0" />
            <StatMini label="Closed / Open" value={`${s.closed || 0} / ${s.open || 0}`} className="min-w-0" />
            <StatMini label="Wins / Losses" value={`${s.wins || 0} / ${s.losses || 0}`} className="min-w-0" />
            <StatMini
              label="Win Rate"
              value={`${Number(s.win_rate || 0).toFixed(1)}%`}
              className="min-w-0"
              valueClassName={rateColor(Number(s.win_rate || 0), Number(s.wins || 0) + Number(s.losses || 0) > 0)}
            />
            <StatMini
              label="Net P&L"
              value={fmtMoney(pnl)}
              className="min-w-0"
              valueClassName={pnl > 0 ? 'text-green' : pnl < 0 ? 'text-red' : undefined}
            />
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
          </div>

          {trades.length ? (
            <>
              <div className="thin-scrollbar max-h-[430px] overflow-auto rounded-[10px] border border-line">
                <Table className="min-w-[1180px]">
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
                    {pageTrades.map((t, i) => {
                      const tPnl = Number(t.pnl || 0)
                      const pCls = tPnl > 0 ? 'text-green' : tPnl < 0 ? 'text-red' : ''
                      const reasonVariant = WR_REASON_BADGE[String(t.exit_reason || '')] || 'gray'
                      return (
                        <TR key={t.id ?? i}>
                          <TD className="text-muted">{(safePage - 1) * PAGE_SIZE + i + 1}</TD>
                          <TD>
                            <b>@{t.username || '—'}</b>
                          </TD>
                          <TD>
                            <b>{t.symbol}</b>
                            <div className="text-[11px] text-muted">{t.contract_symbol || t.exchange || ''}</div>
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
                            <span className="whitespace-nowrap">{t.execution_mode}</span>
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
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px] leading-relaxed text-muted">
                <span>
                  Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(trades.length, safePage * PAGE_SIZE)} of {trades.length} trade
                  {trades.length === 1 ? '' : 's'} for <b className="text-ink2">{row.strategy_name}</b>{' '}
                  {dialog.scope === 'today' ? `today (${detail?.date || ''})` : '(all time)'}. Test trades are excluded from win rate
                  calculations.
                </span>
                {totalPages > 1 && (
                  <span className="flex items-center gap-1.5">
                    <Button variant="outline" size="xs" disabled={safePage <= 1} onClick={() => setPage(1)}>
                      First
                    </Button>
                    <Button variant="outline" size="xs" disabled={safePage <= 1} onClick={() => setPage(safePage - 1)}>
                      Prev
                    </Button>
                    <span className="px-1 font-semibold text-ink2">
                      Page {safePage} / {totalPages}
                    </span>
                    <Button variant="outline" size="xs" disabled={safePage >= totalPages} onClick={() => setPage(safePage + 1)}>
                      Next
                    </Button>
                    <Button variant="outline" size="xs" disabled={safePage >= totalPages} onClick={() => setPage(totalPages)}>
                      Last
                    </Button>
                  </span>
                )}
              </div>
            </>
          ) : (
            <div className="rounded-xl border border-line">
              <EmptyState
                icon={<Inbox />}
                title={
                  dialog.scope === 'today'
                    ? `No trades today (${detail?.date || ''}) for this strategy`
                    : 'No trades recorded for this strategy yet'
                }
                sub="Win rate is calculated from closed trades: Wins / (Wins + Losses)."
              />
            </div>
          )}
        </>
      )}
    </Modal>
  )
}

/* ------------------------------------------------------------------ */
/* Strategy Win Rate page                                              */
/* ------------------------------------------------------------------ */

export function StrategyWinRatePage() {
  const [data, setData] = useState<WrData | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [family, setFamily] = useState('ALL')
  const [search, setSearch] = useState('')
  const [sortKey, setSortKey] = useState<string>('total_trades')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')
  const [dialog, setDialog] = useState<WrDialog | null>(null)
  const [lastUpdated, setLastUpdated] = useState('')

  const dialogSeq = useRef(0)
  const mountedRef = useRef(true)

  const load = useCallback(async (silent = false) => {
    if (!silent) setRefreshing(true)
    try {
      const d = await api<WrData>('/strategy-win-rate')
      if (!mountedRef.current) return
      if (!d || !d.Status) {
        if (d && d.message && !silent) toast(d.message, 'error')
        return
      }
      setData(d)
      setLastUpdated(new Date().toLocaleTimeString('en-IN', { hour12: false }))
    } finally {
      if (!silent) setRefreshing(false)
      if (mountedRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    void load(false)
    const id = window.setInterval(() => {
      if (!dialog && localStorage.getItem('ap_token')) void load(true)
    }, 15000)
    return () => {
      mountedRef.current = false
      window.clearInterval(id)
    }
  }, [load, dialog])

  const strategies = data?.strategies || []
  const summary: WrSummary = data?.summary || {}
  const today = data?.today || istTodayStr()

  const counts: Record<string, number> = {}
  strategies.forEach((x) => {
    const fam = x.strategy_family || 'Other'
    counts[fam] = (counts[fam] || 0) + 1
  })
  const famList = useMemo(() => {
    const known = FAMILIES.filter((f) => f === 'ALL' || counts[f])
    const extra = Object.keys(counts).filter((f) => !known.includes(f))
    return [...known, ...extra]
  }, [counts])
  const activeFamily = famList.includes(family) ? family : 'ALL'
  const famItems = famList.map((f) => ({
    key: f,
    label: f === 'ALL' ? 'All Strategies' : f,
    count: f === 'ALL' ? strategies.length : counts[f] || 0,
  }))

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim()
    let rows = strategies.filter(
      (x) =>
        (activeFamily === 'ALL' || (x.strategy_family || 'Other') === activeFamily) &&
        (!q ||
          `${x.strategy_name} ${x.group_name} ${x.strategy_family} ${x.symbol}`.toLowerCase().includes(q)),
    )
    const dir = sortDir === 'desc' ? -1 : 1
    rows = rows.slice().sort((a, b) => {
      const va = sortKey === 'strategy_name' || sortKey === 'strategy_family' || sortKey === 'group_name' || sortKey === 'symbol'
        ? String(a[sortKey] || '').toLowerCase()
        : Number(a[sortKey] || 0)
      const vb = sortKey === 'strategy_name' || sortKey === 'strategy_family' || sortKey === 'group_name' || sortKey === 'symbol'
        ? String(b[sortKey] || '').toLowerCase()
        : Number(b[sortKey] || 0)
      if (typeof va === 'string' && typeof vb === 'string') return va.localeCompare(vb) * dir
      return (Number(va) - Number(vb)) * dir
    })
    return rows
  }, [strategies, activeFamily, search, sortKey, sortDir])

  const isIncRow = (x: WrStrategy) => (x.strategy_family || '') === 'Increnzo_Strategy'
  const mainRows = filtered.filter((x) => !isIncRow(x))
  const incRows = filtered.filter(isIncRow)
  const displayRows: (WrStrategy & { __section?: string })[] = incRows.length
    ? [...mainRows, { __section: 'Increnzo_Strategy' } as any, ...incRows]
    : mainRows

  const sortBy = (key: string) => {
    if (sortKey === key) setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))
    else {
      setSortKey(key)
      setSortDir('desc')
    }
  }

  const openTrades = (row: WrStrategy, scope: 'all' | 'today') => {
    const seq = ++dialogSeq.current
    setDialog({ row, scope, loading: true, detail: null })
    const qs = new URLSearchParams({
      strategy: row.strategy_name,
      group: row.group_name || '-',
      scope,
    })
    api<WrDetail>(`/strategy-win-rate/trades?${qs.toString()}`)
      .then((d) => {
        if (seq !== dialogSeq.current) return
        if (!d || !d.Status) {
          toast((d && d.message) || 'Failed to load trades', 'error')
          setDialog((cur) => (cur ? { ...cur, loading: false } : cur))
          return
        }
        setDialog((cur) => (cur ? { ...cur, loading: false, detail: d } : cur))
      })
      .catch(() => {
        if (seq !== dialogSeq.current) return
        setDialog((cur) => (cur ? { ...cur, loading: false } : cur))
      })
  }

  const switchScope = (scope: 'all' | 'today') => {
    if (!dialog) return
    openTrades(dialog.row, scope)
  }

  const exportPageCsv = () => {
    if (!filtered.length) {
      toast('No strategies to export', 'warn')
      return
    }
    const columns = [
      '#',
      'Strategy',
      'Family',
      'Bot / Group',
      'Symbol',
      'All Trades',
      'All Wins',
      'All Losses',
      'All Win Rate %',
      'All P&L',
      `Today Trades (${today})`,
      'Today Wins',
      'Today Losses',
      'Today Win Rate %',
      'Today P&L',
    ]
    const rows = filtered.map((x, i) => [
      i + 1,
      x.strategy_name,
      x.strategy_family,
      x.group_name,
      x.symbol,
      x.total_trades,
      x.wins,
      x.losses,
      x.wins + x.losses ? Number(x.win_rate || 0).toFixed(1) : '',
      x.pnl,
      x.today_trades,
      x.today_wins,
      x.today_losses,
      x.today_wins + x.today_losses ? Number(x.today_win_rate || 0).toFixed(1) : '',
      x.today_pnl,
    ])
    downloadTextFile(`StrategyWinRate_${today}.csv`, rowsToCsv(columns, rows), 'text/csv;charset=utf-8')
    toast(`CSV exported (${filtered.length} strategies)`, 'success')
  }

  const headerActions = (
    <>
      <Button variant="outline" size="sm" onClick={exportPageCsv} disabled={!filtered.length}>
        <Download className="size-3.5" /> CSV
      </Button>
      <Button variant="outline" size="sm" disabled={refreshing} onClick={() => void load(false)}>
        {refreshing ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />} Refresh
      </Button>
    </>
  )

  if (loading) {
    return (
      <>
        <PageHeader
          title="Strategy Win Rate"
          crumb="Strategy Win Rate"
          sub="Strategy-wise win rate — all-time and today with trade-wise details · Admin only"
        />
        <div className="flex items-center justify-center gap-2 rounded-[14px] border border-line bg-card p-10 text-xs text-muted shadow-card">
          <RefreshCw className="size-4 animate-spin-slow" /> Loading strategy win rates…
        </div>
      </>
    )
  }

  const overallHas = Number(summary.wins || 0) + Number(summary.losses || 0) > 0
  const todayHas = Number(summary.today_wins || 0) + Number(summary.today_losses || 0) > 0
  const totalPnl = Number(summary.total_pnl || 0)
  const todayPnl = Number(summary.today_pnl || 0)
  const sortState = (key: string): '' | 'asc' | 'desc' => (sortKey === key ? sortDir : '')

  const SortTh = ({ label, col, right }: { label: string; col: string; right?: boolean }) => (
    <TH className={cn('sticky top-0 z-[2] p-0', right && 'text-right')}>
      <button
        type="button"
        onClick={() => sortBy(col)}
        title={`Sort by ${label}`}
        className={cn(
          'flex w-full cursor-pointer items-center gap-1.5 whitespace-nowrap px-3 py-2.5 text-left text-[10.5px] font-extrabold uppercase tracking-[.6px] transition-colors hover:bg-teal/5 hover:text-teal-d',
          right && 'justify-end text-right',
          sortKey === col && 'bg-teal/5 text-teal-d',
        )}
      >
        {label}
        <SortIcon state={sortState(col)} />
      </button>
    </TH>
  )

  return (
    <>
      <PageHeader
        title="Strategy Win Rate"
        crumb="Strategy Win Rate"
        sub="Strategy-wise win rate — all-time and today with trade-wise details · Admin only"
        actions={headerActions}
      />

      <KpiGrid>
        <KpiCard
          label="Overall Win Rate"
          value={overallHas ? `${Number(summary.win_rate || 0).toFixed(1)}%` : '—'}
          tone={overallHas && Number(summary.win_rate) >= 50 ? 'green' : 'amber'}
          sub={`${summary.win_rate ? '' : 'No closed trades · '}${summary.wins || 0} wins · ${summary.losses || 0} losses`}
        />
        <KpiCard
          label="Overall Trades"
          value={summary.total_trades || 0}
          tone="blue"
          sub={`${summary.closed || 0} closed · ${summary.open || 0} open`}
        />
        <KpiCard
          label="Today Win Rate"
          value={todayHas ? `${Number(summary.today_win_rate || 0).toFixed(1)}%` : '—'}
          tone={todayHas && Number(summary.today_win_rate) >= 50 ? 'green' : 'amber'}
          sub={`${today} · ${summary.today_wins || 0} wins · ${summary.today_losses || 0} losses`}
        />
        <KpiCard
          label="Today Trades"
          value={summary.today_trades || 0}
          tone="teal"
          sub={`${summary.today_closed || 0} closed · ${summary.today_open || 0} open`}
        />
        <KpiCard
          label="All-Time Net P&L"
          value={fmtMoney(totalPnl)}
          tone={totalPnl >= 0 ? 'green' : 'red'}
          sub="Closed trades (test trades excluded)"
        />
        <KpiCard
          label="Today Net P&L"
          value={fmtMoney(todayPnl)}
          tone={todayPnl >= 0 ? 'green' : 'red'}
          sub={`${today} · ${summary.today_traded_strategies || 0} strategies traded`}
        />
      </KpiGrid>

      <div className="mb-3 rounded-[14px] border border-line bg-card px-3.5 py-3 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <PillTabs items={famItems} value={activeFamily} onChange={setFamily} />
          <SearchInput value={search} onChange={setSearch} placeholder="Search strategy, bot, symbol…" className="max-w-[240px]" />
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-muted">
          <span>
            Win Rate = Wins ÷ (Wins + Losses) on closed trades · Test trades are excluded ·{' '}
            <b className="text-ink2">{summary.traded_strategies || 0}</b> of <b className="text-ink2">{summary.total_strategies || 0}</b>{' '}
            strategies traded
          </span>
          <span>
            Auto-refresh 15s{lastUpdated ? ` · updated ${lastUpdated}` : ''}
          </span>
        </div>
      </div>

      <div className="overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div>
            <b className="text-[13px] text-ink">
              <BarChart3 className="mr-1 inline size-4 text-teal" /> Strategy Win Rate — All Time &amp; Today
            </b>
            <span className="ml-2 text-[11.5px] text-muted">
              {filtered.length} strateg{filtered.length === 1 ? 'y' : 'ies'}
            </span>
          </div>
          <span className="text-[11.5px] text-muted">Click any column heading to sort · click Trades to see all / today trades</span>
        </div>

        <div className="thin-scrollbar max-h-[660px] overflow-auto">
          <Table className="min-w-[1520px]">
            <THead>
              <TR className="hover:bg-transparent">
                <TH className="sticky top-0 z-[2]">#</TH>
                <SortTh label="Strategy" col="strategy_name" />
                <SortTh label="Family" col="strategy_family" />
                <SortTh label="Bot / Group" col="group_name" />
                <SortTh label="Symbol" col="symbol" />
                <SortTh label="All Trades" col="total_trades" right />
                <SortTh label="All Wins" col="wins" right />
                <SortTh label="All Losses" col="losses" right />
                <SortTh label="Win Rate (All)" col="win_rate" right />
                <SortTh label="P&L (All)" col="pnl" right />
                <SortTh label="Today Trades" col="today_trades" right />
                <SortTh label="Today Wins" col="today_wins" right />
                <SortTh label="Today Losses" col="today_losses" right />
                <SortTh label="Win Rate (Today)" col="today_win_rate" right />
                <SortTh label="P&L (Today)" col="today_pnl" right />
                <TH className="sticky top-0 z-[2] text-right">Trades</TH>
              </TR>
            </THead>
            <TBody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={16}>
                    <EmptyState
                      icon={<Inbox />}
                      title="No strategies match this filter"
                      sub="Try another strategy family or clear the search."
                    />
                  </td>
                </tr>
              ) : (
                displayRows.map((x, i) => {
                  if (x.__section) {
                    return (
                      <TR key="__inc_section" className="bg-slate-100/80 hover:bg-slate-100/80 dark:bg-slate-800/50">
                        <TD colSpan={16} className="py-2">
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
                  const allPnl = Number(x.pnl || 0)
                  const tdPnl = Number(x.today_pnl || 0)
                  const rowNum = i < mainRows.length ? i + 1 : i
                  return (
                    <TR key={x.key} className="align-top">
                      <TD className="text-muted">{rowNum}</TD>
                      <TD>
                        <b className="text-ink">{x.strategy_name}</b>
                        {x.configured ? (
                          <div className="text-[10.5px] text-teal-d">Configured script</div>
                        ) : (
                          <div className="text-[10.5px] text-muted">Catalog</div>
                        )}
                      </TD>
                      <TD>
                        <span className="inline-flex items-center rounded-full border border-line bg-soft px-2 py-[2px] text-[10px] font-bold text-ink2">
                          {x.strategy_family || '—'}
                        </span>
                      </TD>
                      <TD className="text-[12px] text-ink2">{x.group_name && x.group_name !== '-' ? x.group_name : '—'}</TD>
                      <TD className="text-[12px] font-semibold text-ink2">{x.symbol || '—'}</TD>
                      <TD className="text-right font-bold tabular-nums text-ink">{x.total_trades}</TD>
                      <TD className="text-right tabular-nums text-green">{x.wins}</TD>
                      <TD className="text-right tabular-nums text-red">{x.losses}</TD>
                      <TD className="text-right">
                        <WinRateCell rate={x.win_rate} wins={x.wins} losses={x.losses} />
                      </TD>
                      <TD className={cn('whitespace-nowrap text-right font-bold tabular-nums', allPnl > 0 ? 'text-green' : allPnl < 0 ? 'text-red' : 'text-muted')}>
                        {fmtMoney(allPnl)}
                      </TD>
                      <TD className="text-right font-bold tabular-nums text-ink">{x.today_trades}</TD>
                      <TD className="text-right tabular-nums text-green">{x.today_wins}</TD>
                      <TD className="text-right tabular-nums text-red">{x.today_losses}</TD>
                      <TD className="text-right">
                        <WinRateCell rate={x.today_win_rate} wins={x.today_wins} losses={x.today_losses} />
                      </TD>
                      <TD className={cn('whitespace-nowrap text-right font-bold tabular-nums', tdPnl > 0 ? 'text-green' : tdPnl < 0 ? 'text-red' : 'text-muted')}>
                        {fmtMoney(tdPnl)}
                      </TD>
                      <TD className="text-right">
                        <Button variant="outline" size="xs" onClick={() => openTrades(x, x.today_trades > 0 ? 'today' : 'all')}>
                          <ClipboardList className="size-3" /> Trades
                        </Button>
                      </TD>
                    </TR>
                  )
                })
              )}
            </TBody>
          </Table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line2 px-4 py-2.5 text-[11.5px] text-muted">
          <span>
            Showing <b className="text-ink2">{filtered.length}</b> of <b className="text-ink2">{strategies.length}</b> strategies ·{' '}
            <b className="text-ink2">{today}</b> today
          </span>
          <span>
            Overall: <b className="text-ink2">{summary.total_trades || 0}</b> trades ·{' '}
            <b className={rateColor(Number(summary.win_rate || 0), overallHas)}>{overallHas ? `${Number(summary.win_rate || 0).toFixed(1)}%` : '—'} win rate</b>{' '}
            · Today: <b className="text-ink2">{summary.today_trades || 0}</b> trades ·{' '}
            <b className={rateColor(Number(summary.today_win_rate || 0), todayHas)}>{todayHas ? `${Number(summary.today_win_rate || 0).toFixed(1)}%` : '—'} win rate</b>
          </span>
        </div>
      </div>

      {dialog && <WrTradesModal dialog={dialog} onClose={() => setDialog(null)} onScope={switchScope} />}
    </>
  )
}

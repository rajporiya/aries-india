import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  CircleCheck,
  Loader2,
  Radio,
  RefreshCw,
  Send,
  Square,
  TriangleAlert,
} from 'lucide-react'
import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth'
import { confirmDialog, toast } from '@/stores/ui'
import { cn, fmtMoney, fmtNum, pnlCls, shortDT, type Role } from '@/lib/utils'
import { EmptyState, PageHeader } from '@/components/shared/PageHeader'
import { FormGrid, FormSectionTitle, KpiCard, KpiGrid } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Modal } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect } from '@/components/ui/input'
import { Table, TableWrap, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { PillTabs } from '@/components/ui/tabs'

interface SendForm {
  symbol: string
  instrument: string
  option_type: string
  side: string
  strike: number | null
  expiry: string
  lots: string
  target: string
  sl: string
  entry_price: string
  note: string
  universe: string
  selected: string[]
}

const EMPTY_SEND: SendForm = {
  symbol: 'NIFTY',
  instrument: 'OPTION',
  option_type: 'CE',
  side: 'BUY',
  strike: null,
  expiry: '',
  lots: '1',
  target: '0',
  sl: '0',
  entry_price: '',
  note: '',
  universe: 'all',
  selected: [],
}

function atrContractLabel(t: any): string {
  if (!t) return ''
  const inst = String(t.instrument || '').toUpperCase()
  if (inst === 'OPTION') return `${t.symbol} ${Number(t.strike || 0).toLocaleString('en-IN')} ${t.option_type} · ${t.expiry || ''}`
  if (inst === 'FUTURE') return `${t.symbol} FUT`
  return `${t.symbol} · ${inst || 'INDEX'}`
}

function findStrike(chain: any, strike: any): any {
  return ((chain && chain.strikes) || []).find((x: any) => Math.abs(Number(x.strike) - Number(strike)) < 1e-6) || null
}

function autoPriceNum(m: SendForm, c: any): number {
  if (!c) return Number(m.entry_price) || 0
  if (m.instrument === 'OPTION') {
    const row = findStrike(c, m.strike)
    if (row) {
      const leg = m.option_type === 'CE' ? row.ce : row.pe
      return Number((leg || {}).ltp || 0)
    }
    return Number(m.entry_price) || 0
  }
  return Number(c.spot || c.underlying || 0)
}

function priceText(n: number): string {
  return n > 0 ? String(n) : ''
}

function SideBadge({ side }: { side: unknown }) {
  const s = String(side || '').toUpperCase()
  return <Badge variant={s === 'BUY' ? 'green' : 'red'}>{s}</Badge>
}

function StatusBadge({ status }: { status: unknown }) {
  const v = String(status || '').toUpperCase()
  if (v === 'OPEN') {
    return (
      <Badge variant="amber">
        <span className="size-1.5 rounded-full bg-current" /> OPEN
      </Badge>
    )
  }
  if (v === 'CLOSED') return <Badge variant="green">CLOSED</Badge>
  if (v === 'SKIPPED') return <Badge variant="gray">NO EXECUTION</Badge>
  return <Badge variant="gray">{v || '—'}</Badge>
}

function RecipientStatus({ r }: { r: any }) {
  if (r.status === 'SKIPPED') {
    return (
      <>
        <Badge variant="gray">Skipped</Badge>
        <div className="text-[11px] text-muted">{r.skip_reason || '—'}</div>
      </>
    )
  }
  if (r.status === 'CLOSED') {
    return (
      <>
        <Badge variant="green">Closed</Badge>
        <div className="text-[11px] text-muted">{String(r.exit_reason || r.trade_exit_reason || 'closed').replace(/_/g, ' ')}</div>
      </>
    )
  }
  return (
    <>
      <Badge variant="amber">
        <span className="size-1.5 rounded-full bg-current" /> Open
      </Badge>
      <div className="text-[11px] text-muted">position open</div>
    </>
  )
}

function modalIsOpen(): boolean {
  return !!document.querySelector('[data-slot="dialog-content"]')
}

export function AdminTradesPage() {
  const role = ((useAuthStore((s) => s.user)?.role || 'user') as Role)
  const authorized = role === 'admin' || role === 'superadmin'

  const [loaded, setLoaded] = useState(false)
  const [data, setData] = useState<any[]>([])
  const [summary, setSummary] = useState<any>({})
  const [clients, setClients] = useState<any[]>([])
  const [symbols, setSymbols] = useState<any[]>([])

  const [sendOpen, setSendOpen] = useState(false)
  const [send, setSend] = useState<SendForm>(EMPTY_SEND)
  const [chain, setChain] = useState<any>(null)
  const [chainLoading, setChainLoading] = useState(false)
  const [sending, setSending] = useState(false)
  const chainReqRef = useRef(0)

  const [detailOpen, setDetailOpen] = useState(false)
  const [detailId, setDetailId] = useState<number | null>(null)
  const [detail, setDetail] = useState<any>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [exitPrice, setExitPrice] = useState('')
  const [closing, setClosing] = useState(false)
  const detailReqRef = useRef(0)
  const detailOpenRef = useRef(false)
  detailOpenRef.current = detailOpen

  const loadList = useCallback(async (silent: boolean): Promise<boolean> => {
    const d = await api<any>('/admin-trades')
    if (!d || !d.Status) {
      if (!silent && d && d.message) toast(d.message, 'error')
      return false
    }
    setData(d.Data || [])
    setSummary(d.summary || {})
    setClients(d.clients || [])
    setSymbols(d.symbols || [])
    return true
  }, [])

  const loadListRef = useRef(loadList)
  loadListRef.current = loadList

  useEffect(() => {
    if (!authorized) return
    let cancelled = false
    loadListRef.current(false).finally(() => {
      if (!cancelled) setLoaded(true)
    })
    const timer = window.setInterval(() => {
      if (!localStorage.getItem('ap_token')) return
      if (modalIsOpen()) return
      loadListRef.current(true)
    }, 8000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [authorized])

  const loadChainFor = useCallback(
    async (form: SendForm, useExpiry: boolean): Promise<{ chain: any; form: SendForm } | null> => {
      const q =
        '?symbol=' +
        encodeURIComponent(form.symbol) +
        (useExpiry && form.expiry ? '&expiry=' + encodeURIComponent(form.expiry) : '')
      const d = await api<any>('/optionchain' + q)
      if (!d || !d.Status) {
        toast((d && d.message) || 'Could not load option chain', 'error')
        return null
      }
      const next: SendForm = { ...form }
      if (!useExpiry || !form.expiry) next.expiry = d.expiry || form.expiry || ''
      if (next.instrument === 'OPTION') {
        let row = findStrike(d, next.strike)
        if (!row) {
          const strikes = d.strikes || []
          row = strikes.find((x: any) => x.atm) || strikes[Math.floor(strikes.length / 2)] || null
          next.strike = row ? Number(row.strike) : null
        }
      }
      next.entry_price = priceText(autoPriceNum(next, d))
      return { chain: d, form: next }
    },
    [],
  )

  async function openSend() {
    if (!symbols.length) await loadList(false)
    const defaults: SendForm = { ...EMPTY_SEND, selected: [] }
    const reqId = ++chainReqRef.current
    setDetailOpen(false)
    setSend(defaults)
    setChain(null)
    setSendOpen(true)
    setChainLoading(true)
    const res = await loadChainFor(defaults, false)
    if (reqId !== chainReqRef.current) return
    if (res) {
      setChain(res.chain)
      setSend(res.form)
    } else {
      setChain(null)
    }
    setChainLoading(false)
  }

  async function handleSymbolChange(value: string) {
    const next: SendForm = { ...send, symbol: value, strike: null, expiry: '' }
    const reqId = ++chainReqRef.current
    setSend(next)
    setChainLoading(true)
    const res = await loadChainFor(next, false)
    if (reqId !== chainReqRef.current) return
    if (res) {
      setChain(res.chain)
      setSend(res.form)
    } else {
      setChain(null)
    }
    setChainLoading(false)
  }

  async function handleInstrumentChange(value: string) {
    if (value === 'OPTION' && !chain) {
      const next: SendForm = { ...send, instrument: value }
      const reqId = ++chainReqRef.current
      setSend(next)
      setChainLoading(true)
      const res = await loadChainFor(next, false)
      if (reqId !== chainReqRef.current) return
      if (res) {
        setChain(res.chain)
        setSend(res.form)
      } else {
        setChain(null)
      }
      setChainLoading(false)
      return
    }
    const next: SendForm = { ...send, instrument: value }
    next.entry_price = priceText(autoPriceNum(next, chain))
    setSend(next)
  }

  function handleStrikeChange(value: string) {
    const next: SendForm = { ...send, strike: value ? Number(value) : null }
    next.entry_price = priceText(autoPriceNum(next, chain))
    setSend(next)
  }

  async function handleExpiryChange(value: string) {
    const next: SendForm = { ...send, expiry: value }
    const reqId = ++chainReqRef.current
    setSend(next)
    setChainLoading(true)
    const res = await loadChainFor(next, true)
    if (reqId !== chainReqRef.current) return
    if (res) {
      setChain(res.chain)
      setSend(res.form)
    }
    setChainLoading(false)
  }

  function handleOptionTypeChange(value: string) {
    const next: SendForm = { ...send, option_type: value }
    next.entry_price = priceText(autoPriceNum(next, chain))
    setSend(next)
  }

  function toggleUser(uname: string, checked: boolean) {
    setSend((m) => {
      const set = new Set(m.selected)
      if (checked) set.add(uname)
      else set.delete(uname)
      return { ...m, selected: Array.from(set) }
    })
  }

  async function submitSend() {
    const m = send
    const lotsNum = Math.max(1, Math.min(100, parseInt(m.lots, 10) || 1))
    const entryNum = Number(m.entry_price) || 0
    const strikeNum = Number(m.strike || 0)
    if (m.instrument === 'OPTION') {
      if (!(strikeNum > 0)) {
        toast('Select a strike', 'warn')
        return
      }
      if (!m.expiry) {
        toast('Select an expiry', 'warn')
        return
      }
    }
    if (!(entryNum > 0)) {
      toast('Entry price must be greater than 0', 'warn')
      return
    }
    if (m.universe === 'selected' && !m.selected.length) {
      toast('Select at least one client', 'warn')
      return
    }
    const payload: Record<string, unknown> = {
      symbol: m.symbol,
      instrument: m.instrument,
      option_type: m.option_type,
      strike: strikeNum,
      expiry: m.expiry || '',
      side: m.side,
      lots: lotsNum,
      lot_size: Number((chain && chain.lot_size) || 0) || undefined,
      entry_price: entryNum,
      target: Number(m.target || 0) || 0,
      sl: Number(m.sl || 0) || 0,
      note: m.note || '',
    }
    if (m.universe === 'selected') payload.usernames = m.selected.slice()

    setSending(true)
    const d = await api<any>('/admin-trades/send', 'POST', payload)
    setSending(false)
    if (d && d.Status) {
      toast(d.message || 'Trade sent', d.summary && d.summary.executed ? 'success' : 'warn')
      await loadList(false)
      setSendOpen(false)
      if (d.Data) {
        ++detailReqRef.current
        setDetailId(d.Data.id ?? null)
        setDetail(d.Data)
        setDetailLoading(false)
        setExitPrice('')
        setDetailOpen(true)
      }
    } else {
      toast((d && d.message) || 'Could not send trade', 'error')
    }
  }

  async function openDetail(id: number) {
    if (!id) return
    const req = ++detailReqRef.current
    setSendOpen(false)
    setDetailOpen(true)
    setDetailId(id)
    setDetail(null)
    setDetailLoading(true)
    setExitPrice('')
    const d = await api<any>('/admin-trades/' + id)
    if (req !== detailReqRef.current) return
    setDetailLoading(false)
    if (!d || !d.Status) {
      if (d && d.message) toast(d.message, 'error')
      setDetailOpen(false)
      return
    }
    setDetail(d.Data)
  }

  function squareOff(id: number) {
    const price = Math.max(0, Number(exitPrice) || 0)
    const run = async () => {
      setClosing(true)
      const d = await api<any>('/admin-trades/close', 'POST', { id, price: price > 0 ? price : undefined })
      setClosing(false)
      if (d && d.Status) {
        toast(d.message || 'Squared off', 'success')
        await loadList(false)
        if (d.Data) {
          ++detailReqRef.current
          setDetail(d.Data)
          setDetailId(d.Data.id ?? id)
          setDetailLoading(false)
          setDetailOpen(true)
          setExitPrice('')
        } else if (detailOpenRef.current) {
          setDetailOpen(false)
        }
      } else {
        toast((d && d.message) || 'Square off failed', 'error')
      }
    }
    if (price > 0) {
      confirmDialog(
        'Square off all open positions?',
        <>
          Close every open client position of <b>Admin Trade #{id}</b> at manual exit price <b>₹{fmtNum(price)}</b>? Exit responses will
          be recorded in Trade Response.
        </>,
        run,
        'Yes, square off',
      )
    } else {
      confirmDialog(
        'Square off at live price?',
        <>
          Close every open client position of <b>Admin Trade #{id}</b> at the current live price? Results &amp; P&amp;L will be reported
          back here and in Trade Response.
        </>,
        run,
        'Yes, square off',
      )
    }
  }

  const elig = Number(summary.eligible_clients || 0)

  // Derived values for the Send Trade modal.
  const isOpt = send.instrument === 'OPTION'
  const lot = Number((chain && chain.lot_size) || 1)
  const lotsNum = Math.max(1, Math.min(100, parseInt(send.lots, 10) || 1))
  const qtyPerClient = lotsNum * lot
  const strikes: any[] = (chain && chain.strikes) || []
  const expiries: string[] = (chain && chain.expiries) || (send.expiry ? [send.expiry] : [])
  const strikeRow = isOpt ? findStrike(chain, send.strike) : null
  const leg = strikeRow ? (send.option_type === 'CE' ? strikeRow.ce : strikeRow.pe) : null
  const isNseLive = !!(chain && (chain.live || String(chain.source || '').toUpperCase() === 'NSE'))

  const baseSymbols: any[] = symbols.length ? symbols : [{ name: 'NIFTY', label: 'NIFTY' }]
  const symbolOpts: any[] = baseSymbols.some((x) => x.name === send.symbol)
    ? baseSymbols
    : [{ name: send.symbol, label: send.symbol }, ...baseSymbols]

  const candidates = useMemo(() => {
    if (send.universe === 'selected') {
      const set = new Set((send.selected || []).map((x) => String(x).toLowerCase()))
      return clients.filter((c) => set.has(String(c.username).toLowerCase()))
    }
    return clients
  }, [clients, send.universe, send.selected])

  if (!authorized) {
    return (
      <>
        <PageHeader title="Admin Trades" crumb="Admin Trades" sub="Send a trade to clients whose Trading is ON" />
        <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">
          Admin access required.
        </div>
      </>
    )
  }

  if (!loaded) {
    return (
      <>
        <PageHeader
          title="Admin Trades"
          crumb="Admin Trades"
          sub="Send a trade to every client whose Trading is ON — clients with Trading OFF are skipped, and when the trade closes the result & P&L are reported back here"
        />
        <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">
          Loading admin trades…
        </div>
      </>
    )
  }

  const sum = summary || {}
  const list = data || []
  const t = detail as any

  // Send modal preview
  const previewElig = candidates.filter((c) => c.eligible)
  const byHint: Record<string, number> = {}
  candidates
    .filter((c) => !c.eligible)
    .forEach((c) => {
      const h = c.hint || 'Skipped'
      byHint[h] = (byHint[h] || 0) + 1
    })
  const skipTxt = Object.keys(byHint)
    .map((k) => `${k}: ${byHint[k]}`)
    .join(' · ')

  return (
    <>
      <PageHeader
        title="Admin Trades"
        crumb="Admin Trades"
        sub="Send a trade to every client whose Trading is ON — clients with Trading OFF are skipped, and when the trade closes the result & P&L are reported back here"
        actions={
          <>
            <Button variant="teal" size="sm" onClick={openSend}>
              <Send className="size-3.5" /> Send Trade to Clients
            </Button>
            <Button variant="outline" size="sm" onClick={() => loadList(false)}>
              <RefreshCw className="size-3.5" /> Refresh
            </Button>
          </>
        }
      />

      {elig > 0 ? (
        <div className="mb-3 flex items-start gap-2 rounded-xl border border-teal/25 bg-teal/8 px-3.5 py-2.5 text-[12.8px] font-semibold leading-relaxed text-ink2">
          <CircleCheck className="mt-0.5 size-4 shrink-0 text-teal-d" />
          <span>
            <b>{elig} client{elig === 1 ? '' : 's'}</b> currently have <b>Trading ON</b> and will receive an admin trade automatically.
            Clients with Trading OFF, expired subscription or a full RunningTrade limit are skipped and listed with the reason. Entry &amp;
            exit broker responses are logged to <b>Trade Response</b>.
          </span>
        </div>
      ) : (
        <div className="mb-3 flex items-start gap-2 rounded-xl border border-amber/30 bg-amber/10 px-3.5 py-2.5 text-[12.8px] font-semibold leading-relaxed text-ink2">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber" />
          <span>
            <b>No client currently has Trading ON.</b> Turn ON Trading Status for a client's panel (Panel Track → Edit) — trades sent while
            Trading is OFF are skipped.
          </span>
        </div>
      )}

      <KpiGrid className="lg:grid-cols-5">
        <KpiCard label="Trades Sent" value={sum.sent || 0} tone="blue" sub="Admin-sent trades" />
        <KpiCard label="Open Now" value={sum.open_trades || 0} tone="amber" sub={`${sum.open_positions || 0} open client position(s)`} />
        <KpiCard label="Executions" value={sum.executed || 0} tone="green" sub="Position opened for client" />
        <KpiCard label="Skipped" value={sum.skipped || 0} sub="Trading OFF / limit / expired" />
        <KpiCard
          label="Total P&L"
          value={fmtMoney(sum.total_pnl || 0)}
          tone={Number(sum.total_pnl || 0) >= 0 ? 'green' : 'red'}
          sub="Realised + open live"
        />
      </KpiGrid>

      <div className="overflow-hidden rounded-xl border border-line bg-card shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div className="text-[12.5px] font-extrabold text-ink">
            Sent Admin Trades{' '}
            <span className="text-[11.5px] font-medium text-muted">
              · {list.length} trade{list.length === 1 ? '' : 's'} · auto-refresh 8s
            </span>
          </div>
          <span className="text-[11.5px] text-muted">
            Send Trade → Trading-ON clients get the position → Square Off / Target / SL → result reported back
          </span>
        </div>

        {list.length ? (
          <TableWrap className="thin-scrollbar rounded-none border-0 shadow-none">
            <Table className="min-w-[1280px]">
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>TRADE</TH>
                  <TH>SENT</TH>
                  <TH>CONTRACT</TH>
                  <TH>SIDE</TH>
                  <TH className="text-right">LOTS / QTY</TH>
                  <TH className="text-right">ENTRY</TH>
                  <TH className="text-right">LIVE / EXIT</TH>
                  <TH className="text-right">TARGET / SL</TH>
                  <TH>CLIENTS</TH>
                  <TH className="text-right">P&amp;L</TH>
                  <TH>STATUS</TH>
                  <TH>ACTIONS</TH>
                </TR>
              </THead>
              <TBody>
                {list.map((row) => {
                  const pnl = Number(row.total_pnl || 0)
                  const isOpen = row.status === 'OPEN'
                  const liveCell = isOpen ? (
                    row.live_price != null ? (
                      <>
                        <b className="text-ink">{fmtNum(row.live_price)}</b>
                        <div className="text-[11px] text-muted">live</div>
                      </>
                    ) : (
                      <>
                        —
                        <div className="text-[11px] text-muted">entry {fmtNum(row.entry_price)}</div>
                      </>
                    )
                  ) : (
                    <>
                      {fmtNum(row.close_price || row.entry_price)}
                      <div className="text-[11px] text-muted">{String(row.exit_reason || 'closed').replace(/_/g, ' ')}</div>
                    </>
                  )
                  return (
                    <TR key={row.id} className="align-middle">
                      <TD>
                        <b className="text-ink">#{row.id}</b>
                        <div className="text-[11px] text-muted">by {row.created_by || 'admin'}</div>
                      </TD>
                      <TD className="whitespace-nowrap text-[11.5px] text-muted">{shortDT(row.created_at)}</TD>
                      <TD>
                        <b className="text-ink">{atrContractLabel(row)}</b>
                        <div className="text-[11px] text-muted">
                          {row.contract || ''}
                          {row.note ? ' · ' + row.note : ''}
                        </div>
                      </TD>
                      <TD>
                        <SideBadge side={row.side} />
                      </TD>
                      <TD className="text-right">
                        {fmtNum(row.lots, 0)} lot{Number(row.lots) === 1 ? '' : 's'}
                        <div className="text-[11px] text-muted">
                          {fmtNum(row.qty, 0)} qty · lot {fmtNum(row.lot_size, 0)}
                        </div>
                      </TD>
                      <TD className="text-right tabular-nums">{fmtNum(row.entry_price)}</TD>
                      <TD className="text-right tabular-nums">{liveCell}</TD>
                      <TD className="text-right text-[11.5px]">
                        T {row.target ? fmtNum(row.target) : '—'}
                        <br />S {row.sl ? fmtNum(row.sl) : '—'}
                      </TD>
                      <TD>
                        <b className="text-green">{row.executed_count || 0}</b> executed
                        <div className="text-[11px] text-muted">{row.skipped_count || 0} skipped</div>
                      </TD>
                      <TD className={cn('text-right tabular-nums', pnlCls(pnl))}>
                        <b>{fmtMoney(pnl)}</b>
                        {row.open_count ? (
                          <div className={cn('text-[11px]', pnlCls(row.open_pnl))}>open {fmtMoney(row.open_pnl)}</div>
                        ) : null}
                      </TD>
                      <TD>
                        <StatusBadge status={row.status} />
                      </TD>
                      <TD className="whitespace-nowrap">
                        <Button variant="outline" size="xs" onClick={() => openDetail(row.id)}>
                          View
                        </Button>
                        {row.status === 'OPEN' && Number(row.open_count || 0) > 0 ? (
                          <>
                            {' '}
                            <Button variant="dangerSoft" size="xs" onClick={() => openDetail(row.id)}>
                              Square Off
                            </Button>
                          </>
                        ) : null}
                      </TD>
                    </TR>
                  )
                })}
              </TBody>
            </Table>
          </TableWrap>
        ) : (
          <EmptyState
            icon={<Radio />}
            title="No admin trades sent yet"
            sub="Click “Send Trade to Clients” to send a trade. Every client whose Trading is ON gets the position automatically; Trading-OFF clients are skipped."
          />
        )}
      </div>

      {/* Send Trade modal */}
      <Modal
        open={sendOpen}
        onClose={() => {
          if (!sending) {
            ++chainReqRef.current
            setSendOpen(false)
          }
        }}
        size="lg"
        title={
          <span className="inline-flex items-center gap-2">
            <Send className="size-4 text-teal-d" /> Send Trade to Clients
          </span>
        }
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={sending}
              onClick={() => {
                ++chainReqRef.current
                setSendOpen(false)
              }}
            >
              Cancel
            </Button>
            <Button variant="teal" size="sm" disabled={sending || chainLoading} onClick={submitSend}>
              <Send className="size-3.5" /> {sending ? 'Sending…' : 'Send Trade'}
            </Button>
          </>
        }
      >
        {chainLoading && !chain ? (
          <div className="py-6">
            <EmptyState icon={<Loader2 className="animate-spin" />} title="Loading live option chain…" />
          </div>
        ) : (
          <>
            <div className="mb-2.5 flex items-start gap-2 rounded-[10px] border border-teal/25 bg-teal/8 px-3 py-2.5 text-[12.5px] font-medium leading-relaxed text-ink2">
              <Send className="mt-0.5 size-3.5 shrink-0 text-teal-d" />
              <span>
                The trade opens for <b>every client whose Trading is ON</b> (subject to subscription &amp; RunningTrade limit).
                Trading-OFF clients are skipped and listed with the reason. When the trade closes, results &amp; P&amp;L are reported back to
                Admin Trades &amp; Trade Response.
              </span>
            </div>

            <FormGrid>
              <FormSectionTitle>Trade details</FormSectionTitle>

              <Field label="Underlying" required>
                <NativeSelect value={send.symbol} disabled={chainLoading} onChange={(e) => handleSymbolChange(e.target.value)}>
                  {symbolOpts.map((x) => (
                    <option key={x.name} value={x.name}>
                      {x.label} ({x.name})
                    </option>
                  ))}
                </NativeSelect>
              </Field>

              <Field label="Instrument" required>
                <NativeSelect value={send.instrument} disabled={chainLoading} onChange={(e) => handleInstrumentChange(e.target.value)}>
                  <option value="OPTION">Option (CE / PE)</option>
                  <option value="INDEX">Index / Cash</option>
                  <option value="FUTURE">Futures</option>
                </NativeSelect>
              </Field>

              <Field label="Side">
                <PillTabs
                  className="mb-0"
                  items={[
                    { key: 'BUY', label: 'BUY' },
                    { key: 'SELL', label: 'SELL' },
                  ]}
                  value={send.side}
                  onChange={(v) => setSend((m) => ({ ...m, side: v }))}
                />
              </Field>

              {isOpt ? (
                <Field label="Option Type">
                  <PillTabs
                    className="mb-0"
                    items={[
                      { key: 'CE', label: 'CALL (CE)' },
                      { key: 'PE', label: 'PUT (PE)' },
                    ]}
                    value={send.option_type}
                    onChange={handleOptionTypeChange}
                  />
                </Field>
              ) : (
                <Field label="Exchange / Product">
                  <Input
                    disabled
                    value={`${send.symbol === 'SENSEX' ? 'BSE' : 'NSE / NFO'} · ${send.instrument === 'FUTURE' ? 'FUTURES' : 'INDEX / CASH'}`}
                  />
                </Field>
              )}

              {isOpt && (
                <Field label="Expiry">
                  <NativeSelect value={send.expiry || ''} disabled={chainLoading} onChange={(e) => handleExpiryChange(e.target.value)}>
                    {expiries.length ? (
                      expiries.map((e) => (
                        <option key={e} value={e}>
                          {e}
                        </option>
                      ))
                    ) : (
                      <option value="">—</option>
                    )}
                  </NativeSelect>
                </Field>
              )}

              {isOpt && (
                <Field label="Strike" required>
                  <NativeSelect
                    value={send.strike != null ? String(send.strike) : ''}
                    disabled={chainLoading}
                    onChange={(e) => handleStrikeChange(e.target.value)}
                  >
                    {strikes.length ? (
                      strikes.map((x: any) => {
                        const sv = String(Number(x.strike))
                        return (
                          <option key={sv} value={sv}>
                            {Number(x.strike).toLocaleString('en-IN')}
                            {x.atm ? ' · ATM' : ''} — CE {fmtNum((x.ce || {}).ltp)} / PE {fmtNum((x.pe || {}).ltp)}
                          </option>
                        )
                      })
                    ) : (
                      <option value="">— no strikes —</option>
                    )}
                  </NativeSelect>
                </Field>
              )}

              <Field label="Lots (base — multiplied by each client's Lot)" required>
                <Input
                  type="number"
                  min={1}
                  max={100}
                  step={1}
                  value={send.lots}
                  onChange={(e) => setSend((m) => ({ ...m, lots: e.target.value }))}
                />
              </Field>

              <Field label="Lot Size">
                <Input disabled value={fmtNum(lot, 0)} />
              </Field>

              <Field label="Entry Price (auto — editable)">
                <Input
                  type="number"
                  min={0}
                  step="0.05"
                  placeholder="Auto from live price"
                  value={send.entry_price}
                  onChange={(e) => setSend((m) => ({ ...m, entry_price: e.target.value }))}
                />
              </Field>

              <Field label="Target (points, optional)">
                <Input
                  type="number"
                  min={0}
                  step="0.05"
                  value={send.target}
                  onChange={(e) => setSend((m) => ({ ...m, target: e.target.value }))}
                />
              </Field>

              <Field label="Stop Loss (points, optional)">
                <Input
                  type="number"
                  min={0}
                  step="0.05"
                  value={send.sl}
                  onChange={(e) => setSend((m) => ({ ...m, sl: e.target.value }))}
                />
              </Field>

              <Field label="Quantity per client" className="md:col-span-2">
                <div className="py-2 text-[11.5px] text-ink2">
                  <b>
                    {fmtNum(lotsNum, 0)} lot × {fmtNum(lot, 0)} = {fmtNum(qtyPerClient, 0)} qty
                  </b>{' '}
                  × each client&apos;s own Lot (set in Clients / Panel Track)
                </div>
              </Field>

              <Field label="Note to clients (optional)" className="md:col-span-2">
                <Input
                  maxLength={240}
                  placeholder="e.g. Admin Signal — buy on breakout, exit at target"
                  value={send.note}
                  onChange={(e) => setSend((m) => ({ ...m, note: e.target.value }))}
                />
              </Field>
            </FormGrid>

            <div className="mt-2.5 rounded-[10px] border border-line bg-soft px-3 py-2.5 text-[12.5px] leading-relaxed text-ink2">
              {chain ? (
                <>
                  {send.symbol} spot <b>{fmtNum(chain.spot)}</b>{' '}
                  <Badge variant={isNseLive ? 'green' : 'amber'}>{isNseLive ? 'NSE live' : 'Simulated'}</Badge>{' '}
                  <span className="text-muted">·</span> Expiry <b>{chain.expiry || send.expiry || '—'}</b>
                  {isOpt && leg && strikeRow ? (
                    <>
                      {' '}
                      <span className="text-muted">·</span> {send.option_type} {Number(strikeRow.strike).toLocaleString('en-IN')} LTP{' '}
                      <b>{fmtNum(leg.ltp)}</b>
                    </>
                  ) : null}{' '}
                  <span className="text-muted">·</span> Lot size <b>{fmtNum(lot, 0)}</b>
                  {chainLoading ? (
                    <span className="ml-2 inline-flex items-center gap-1 text-[11px] text-muted">
                      <Loader2 className="size-3 animate-spin" /> updating…
                    </span>
                  ) : null}
                </>
              ) : (
                <span className="text-muted">No live chain loaded — enter the entry price manually.</span>
              )}
            </div>

            <div className="mt-3 mb-2">
              <FormSectionTitle>Send to</FormSectionTitle>
            </div>
            <PillTabs
              className="mb-2"
              items={[
                { key: 'all', label: 'All clients', count: clients.length },
                { key: 'selected', label: 'Selected clients only', count: send.selected.length },
              ]}
              value={send.universe}
              onChange={(v) => setSend((m) => ({ ...m, universe: v }))}
            />

            {send.universe === 'selected' ? (
              <div className="thin-scrollbar flex max-h-[210px] flex-col gap-1 overflow-auto rounded-[10px] border border-line px-2 py-1.5">
                {clients.length ? (
                  clients.map((cl) => {
                    const checked = send.selected.includes(cl.username)
                    return (
                      <label
                        key={cl.username}
                        className="flex cursor-pointer flex-wrap items-center gap-2 rounded-lg px-1.5 py-1.5 hover:bg-teal/6"
                      >
                        <Checkbox checked={checked} onCheckedChange={(v) => toggleUser(cl.username, v === true)} />
                        <span className="min-w-[150px] flex-1 text-[12px]">
                          <b className="text-ink">{cl.name || cl.username}</b> <span className="text-muted">@{cl.username}</span>
                          <span className="text-muted"> · Lot {cl.lot ?? 1}</span>
                        </span>
                        <Badge variant={cl.trading_on ? 'green' : 'gray'}>{cl.trading_on ? 'Trading ON' : 'Trading OFF'}</Badge>
                        {cl.hint ? (
                          <span className="text-[11px] text-muted">will be skipped — {cl.hint}</span>
                        ) : (
                          <span className="text-[11px] font-semibold text-green">eligible</span>
                        )}
                      </label>
                    )
                  })
                ) : (
                  <div className="py-2 text-[11.5px] text-muted">No clients found</div>
                )}
              </div>
            ) : null}

            <div className="mt-2.5 rounded-[10px] border border-dashed border-teal bg-teal/6 px-3 py-2.5 text-[12.5px] leading-relaxed text-ink2">
              {send.universe === 'selected' && !candidates.length ? (
                <span className="text-muted">Select at least one client below.</span>
              ) : (
                <>
                  <b className={previewElig.length ? 'text-green' : 'text-muted'}>{previewElig.length}</b> client
                  {previewElig.length === 1 ? '' : 's'} will execute <span className="text-muted">(Trading ON)</span> ·{' '}
                  <b>{candidates.length - previewElig.length}</b> skipped
                  {skipTxt ? <span className="text-muted"> ({skipTxt})</span> : null}
                </>
              )}
            </div>

            <div className="mt-2 text-[11.5px] leading-relaxed text-muted">
              Broker routing: LIVE only when Admin Live Order Routing is ON, the client's Live Trading is ON and their broker is connected —
              otherwise the position is a Paper (Mock Trade) fill. Clients see it under <b className="font-bold text-ink2">Admin Trades</b>,{' '}
              <b className="font-bold text-ink2">Positions</b> and <b className="font-bold text-ink2">Trade History</b>.
            </div>
          </>
        )}
      </Modal>

      {/* Detail modal */}
      <Modal
        open={detailOpen}
        onClose={() => {
          ++detailReqRef.current
          setDetailOpen(false)
        }}
        size="lg"
        title={
          <span className="inline-flex items-center gap-2">
            <Send className="size-4 text-teal-d" />
            {t ? `Admin Trade #${t.id} — ${atrContractLabel(t)}` : `Admin Trade #${detailId ?? ''}`}
          </span>
        }
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                ++detailReqRef.current
                setDetailOpen(false)
              }}
            >
              Close
            </Button>
            {t ? (
              <Button variant="outline" size="sm" onClick={() => openDetail(Number(t.id))}>
                <RefreshCw className="size-3.5" /> Refresh Report
              </Button>
            ) : null}
            {t && t.status === 'OPEN' && Number(t.open_count || 0) > 0 ? (
              <Button variant="teal" size="sm" disabled={closing} onClick={() => squareOff(Number(t.id))}>
                <Square className="size-3.5" /> Square Off All
              </Button>
            ) : null}
          </>
        }
      >
        {detailLoading || !t ? (
          <div className="py-6">
            <EmptyState icon={<Loader2 className="animate-spin" />} title="Loading execution report…" />
          </div>
        ) : (
          <>
            <div className="mb-2.5 flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <b className="text-[15px] font-extrabold text-ink">{atrContractLabel(t)}</b>
                  <SideBadge side={t.side} />
                  <StatusBadge status={t.status} />
                </div>
                <div className="mt-1 text-[11.5px] text-muted">
                  {t.contract || ''} · {fmtNum(t.lots, 0)} lot × {fmtNum(t.lot_size, 0)} = {fmtNum(t.qty, 0)} base qty · each client&apos;s own
                  Lot applies · sent {shortDT(t.created_at)} by {t.created_by || 'admin'}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[11.5px] text-muted">Total P&amp;L (realised + open)</div>
                <div className={cn('text-[20px] font-extrabold', pnlCls(t.total_pnl))}>{fmtMoney(t.total_pnl || 0)}</div>
              </div>
            </div>

            {t.note ? (
              <div className="mb-2.5 rounded-[10px] border border-teal/25 bg-teal/8 px-3 py-2.5 text-[12.5px] font-medium text-ink2">
                <b>Note to clients:</b> {t.note}
              </div>
            ) : null}

            <div className="mb-3 grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-2">
              {[
                { label: 'Entry', value: fmtNum(t.entry_price), cls: '' },
                {
                  label: t.status === 'OPEN' ? 'Live price' : 'Exit price',
                  value: t.status === 'OPEN' ? (t.live_price != null ? fmtNum(t.live_price) : '—') : fmtNum(t.close_price || 0),
                  cls: '',
                },
                {
                  label: 'Target / SL (pts)',
                  value: `${t.target ? fmtNum(t.target) : '—'} / ${t.sl ? fmtNum(t.sl) : '—'}`,
                  cls: '',
                },
                { label: 'Executed', value: t.executed_count || 0, cls: 'text-green' },
                { label: 'Open', value: t.open_count || 0, cls: '' },
                { label: 'Closed', value: t.closed_count || 0, cls: '' },
                { label: 'Skipped', value: t.skipped_count || 0, cls: '' },
                {
                  label: 'Realised / Open P&L',
                  value: `${fmtMoney(t.realized_pnl || 0)} / ${fmtMoney(t.open_pnl || 0)}`,
                  cls: '',
                },
              ].map((s) => (
                <div key={s.label} className="rounded-[10px] border border-line bg-soft px-2.5 py-[7px]">
                  <span className="block text-[10px] font-extrabold uppercase tracking-[.5px] text-muted">{s.label}</span>
                  <b className={cn('text-[13px] text-ink', s.cls)}>{s.value}</b>
                </div>
              ))}
            </div>

            <div className="mb-2">
              <FormSectionTitle>Per-client execution &amp; response</FormSectionTitle>
            </div>
            <TableWrap className="thin-scrollbar">
              <Table className="min-w-[1040px]">
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>CLIENT</TH>
                    <TH>STATUS</TH>
                    <TH className="text-right">QTY</TH>
                    <TH className="text-right">ENTRY</TH>
                    <TH className="text-right">LIVE / EXIT</TH>
                    <TH className="text-right">P&amp;L</TH>
                    <TH>MODE</TH>
                    <TH>ORDER</TH>
                    <TH>UPDATED / CLOSED</TH>
                  </TR>
                </THead>
                <TBody>
                  {(t.recipients || []).length ? (
                    (t.recipients || []).map((r: any, i: number) => {
                      const isSkip = r.status === 'SKIPPED'
                      const pnl = r.status === 'CLOSED' ? Number(r.pnl || 0) : Number(r.live_pnl || 0)
                      const px =
                        r.status === 'CLOSED'
                          ? Number(r.exit_price || 0)
                          : Number(r.live_price != null ? r.live_price : r.entry_price || 0)
                      const mode = String(r.mode || 'PAPER')
                      return (
                        <TR key={r.id ?? r.username ?? i} className="align-middle">
                          <TD>
                            <b className="text-ink">@{r.username}</b>
                          </TD>
                          <TD>
                            <RecipientStatus r={r} />
                          </TD>
                          <TD className="text-right tabular-nums">{isSkip ? '—' : fmtNum(r.qty, 0)}</TD>
                          <TD className="text-right tabular-nums">{isSkip ? '—' : fmtNum(r.entry_price)}</TD>
                          <TD className="text-right tabular-nums">
                            {isSkip ? (
                              '—'
                            ) : (
                              <>
                                <b className="text-ink">{fmtNum(px)}</b>
                                <div className="text-[11px] text-muted">{r.status === 'CLOSED' ? 'exit' : 'live'}</div>
                              </>
                            )}
                          </TD>
                          <TD className={cn('text-right tabular-nums', isSkip ? '' : pnlCls(pnl))}>
                            {isSkip ? '—' : <b>{fmtMoney(pnl)}</b>}
                          </TD>
                          <TD>
                            {isSkip ? (
                              '—'
                            ) : (
                              <Badge variant={mode.toUpperCase() === 'LIVE' ? 'green' : 'indigo'}>{mode}</Badge>
                            )}
                          </TD>
                          <TD className="text-[11.5px] text-muted">
                            {isSkip ? (
                              '—'
                            ) : (
                              <>
                                {r.order_id || '—'}
                                {r.broker_name ? <div className="text-[11px] text-muted">{r.broker_name}</div> : null}
                              </>
                            )}
                          </TD>
                          <TD className="whitespace-nowrap text-[11.5px] text-muted">{shortDT(r.closed_at || r.created_at)}</TD>
                        </TR>
                      )
                    })
                  ) : (
                    <tr>
                      <td colSpan={9}>
                        <EmptyState title="No recipients" />
                      </td>
                    </tr>
                  )}
                </TBody>
              </Table>
            </TableWrap>

            {t.status === 'OPEN' && Number(t.open_count || 0) > 0 ? (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 rounded-[10px] border border-line bg-soft px-3 py-2.5">
                <div>
                  <b className="text-[12.5px] text-ink">Square off all open positions</b>
                  <div className="text-[11.5px] text-muted">
                    Leave price blank to close at live LTP, or enter a manual exit price. Exit orders &amp; responses are sent to Trade
                    Response.
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    type="number"
                    min={0}
                    step="0.05"
                    placeholder="Manual exit price (optional)"
                    value={exitPrice}
                    onChange={(e) => setExitPrice(e.target.value)}
                    className="w-[200px]"
                  />
                  <Button variant="dangerSoft" size="sm" disabled={closing} onClick={() => squareOff(Number(t.id))}>
                    <Square className="size-3.5" /> Square Off All ({t.open_count})
                  </Button>
                </div>
              </div>
            ) : null}

            {t.closed_at && t.status === 'CLOSED' ? (
              <div className="mt-2 text-[11.5px] text-muted">
                Closed {shortDT(t.closed_at)} by {t.closed_by || 'auto'} · reason {String(t.exit_reason || '—').replace(/_/g, ' ')} · full
                broker responses are on the <b className="font-bold text-ink2">Trade Response</b> page.
              </div>
            ) : null}
          </>
        )}
      </Modal>
    </>
  )
}

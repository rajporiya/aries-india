import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Ban,
  CheckCircle2,
  Loader2,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Send,
  Trash2,
  UserPlus,
  Zap,
} from 'lucide-react'
import { api } from '@/lib/api'
import { cn, fmtMoney, fmtNum } from '@/lib/utils'
import { toast } from '@/stores/ui'
import { EmptyState, PageHeader } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid, TagChip } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect } from '@/components/ui/input'
import { Table, TableWrap, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { PillTabs } from '@/components/ui/tabs'

/* ==========================================================================
   Admin: Signal Copy — Increnzo-style research desk signals (LE/SE/LX/SX),
   client allocations, FIFO tranches, paper order intents and PnL / win rate.
   ========================================================================== */

const TYPE_META: Record<string, { label: string; action: string; variant: any }> = {
  LE: { label: 'LE · Buy Entry', action: 'BUY', variant: 'green' },
  SE: { label: 'SE · Sell Entry', action: 'SELL', variant: 'red' },
  LX: { label: 'LX · Buy Exit', action: 'SELL', variant: 'amber' },
  SX: { label: 'SX · Sell Exit', action: 'BUY', variant: 'indigo' },
}

const STRATEGY_COLORS = ['teal', 'indigo', 'blue', 'amber', 'green', 'red'] as const

function todayStr() {
  const d = new Date(Date.now() + 5.5 * 3600 * 1000)
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
}

export function SignalCopyPage() {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [tab, setTab] = useState<'signals' | 'allocations' | 'setup' | 'trades'>('signals')
  const [busy, setBusy] = useState('')

  // Send signal form
  const [sig, setSig] = useState<any>({
    strategy: 'INDEX PLUS', symbol: 'NIFTY', type: 'LE', price: '', trade_symbol: '', qty_percent: '100',
    target: '', stop_loss: '', tsl: '', option_type: 'PUT', strike: '', expiry: '', segment: 'O', note: '',
  })
  const [lastSent, setLastSent] = useState<any>(null)

  // Allocation form
  const [alloc, setAlloc] = useState<any>({
    username: '', service_name: 'NIFTY', strategy_names: ['INDEX PLUS'], lot_size: '1',
    order_type: '2', product_type: '2', active_status: '1', group_qty: '0', segment: 'O',
  })

  // Setup forms
  const [newStrategy, setNewStrategy] = useState<any>({ name: '', description: '', max_lots: '2' })
  const [newService, setNewService] = useState<any>({ name: '', exchange: 'NFO', lotsize: '65', instrument_token: '' })

  const load = useCallback(async (silent = false) => {
    if (!silent) setRefreshing(true)
    try {
      const d = await api<any>('/inc/overview')
      if (d && d.Status) setData(d)
      else if (d?.message && !silent) toast(d.message, 'error')
    } finally {
      setRefreshing(false)
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load(false)
    const id = window.setInterval(() => {
      if (localStorage.getItem('ap_token')) void load(true)
    }, 10000)
    return () => window.clearInterval(id)
  }, [load])

  const strategies: any[] = data?.strategies || []
  const services: any[] = data?.services || []
  const allocations: any[] = data?.allocations || []
  const signals: any[] = data?.signals || []
  const results: any[] = data?.results || []
  const tranches: any[] = data?.tranches || []
  const trades: any[] = data?.trades || []
  const users: any[] = data?.users || []
  const rules: any[] = data?.rules || []
  const ov = data?.overview || {}

  useEffect(() => {
    if (!alloc.username && users.length) setAlloc((a: any) => ({ ...a, username: users[0].username }))
    if (!strategies.some((s) => s.name === sig.strategy) && strategies.length) {
      setSig((s: any) => ({ ...s, strategy: strategies[0].name }))
    }
    if (!services.some((s) => s.name === alloc.service_name) && services.length) {
      setAlloc((a: any) => ({ ...a, service_name: services[0].name }))
    }
  }, [users, strategies, services, alloc.username, alloc.service_name, sig.strategy])

  async function sendSignal() {
    if (busy) return
    setBusy('signal')
    try {
      const body = { ...sig, price: Number(sig.price) }
      const d = await api<any>('/inc/signals', 'POST', body)
      if (d && d.Status) {
        setLastSent(d)
        toast(d.message || 'Signal sent', 'success')
        setSig((s: any) => ({ ...s, price: '', target: '', stop_loss: '', tsl: '', note: '' }))
        await load(true)
      } else toast((d && d.message) || 'Could not send signal', 'error')
    } finally {
      setBusy('')
    }
  }

  async function saveAllocation() {
    if (busy) return
    setBusy('alloc')
    try {
      const names = alloc.strategy_names || []
      if (!names.length) {
        toast('Select at least one strategy', 'warn')
        return
      }
      const d = await api<any>('/inc/allocations', 'POST', {
        username: alloc.username, service_name: alloc.service_name, strategy_names: names,
        lot_size: Number(alloc.lot_size) || 1, order_type: alloc.order_type, product_type: alloc.product_type,
        active_status: alloc.active_status, group_qty: Number(alloc.group_qty) || 0, segment: alloc.segment,
      })
      if (d && d.Status) {
        toast(d.message || 'Allocation saved', 'success')
        await load(true)
      } else toast((d && d.message) || 'Could not save allocation', 'error')
    } finally {
      setBusy('')
    }
  }

  async function deleteAllocation(id: number) {
    setBusy('del-' + id)
    try {
      const d = await api<any>(`/inc/allocations/${id}`, 'DELETE')
      if (d && d.Status) {
        toast('Allocation deleted', 'success')
        await load(true)
      } else toast((d && d.message) || 'Delete failed', 'error')
    } finally {
      setBusy('')
    }
  }

  async function addStrategy() {
    if (!newStrategy.name.trim()) {
      toast('Enter strategy name', 'warn')
      return
    }
    setBusy('strategy')
    try {
      const d = await api<any>('/inc/strategies', 'POST', { ...newStrategy, max_lots: Number(newStrategy.max_lots) || 0 })
      if (d && d.Status) {
        toast('Strategy added', 'success')
        setNewStrategy({ name: '', description: '', max_lots: '2' })
        await load(true)
      } else toast((d && d.message) || 'Failed', 'error')
    } finally {
      setBusy('')
    }
  }

  async function addService() {
    if (!newService.name.trim()) {
      toast('Enter service/symbol name', 'warn')
      return
    }
    setBusy('service')
    try {
      const d = await api<any>('/inc/services', 'POST', { ...newService, lotsize: Number(newService.lotsize) || 1 })
      if (d && d.Status) {
        toast('Service added', 'success')
        setNewService({ name: '', exchange: 'NFO', lotsize: '65', instrument_token: '' })
        await load(true)
      } else toast((d && d.message) || 'Failed', 'error')
    } finally {
      setBusy('')
    }
  }

  const strategyNames = useMemo(() => strategies.map((s) => s.name), [strategies])
  const symbolOptions = useMemo(() => {
    const names = services.map((s) => s.name)
    for (const x of ['NIFTY', 'BANKNIFTY', 'SENSEX', 'FINNIFTY', 'MIDCPNIFTY', 'CRUDEOIL', 'GOLD', 'SILVER']) {
      if (!names.includes(x)) names.push(x)
    }
    return names
  }, [services])

  const toggleAllocStrategy = (name: string) => {
    setAlloc((a: any) => {
      const cur: string[] = a.strategy_names || []
      return { ...a, strategy_names: cur.includes(name) ? cur.filter((n) => n !== name) : [...cur, name] }
    })
  }

  if (loading) {
    return (
      <>
        <PageHeader title="Signal Copy" crumb="Signal Copy" sub="Research desk signals → client allocations → FIFO tranches, paper order intents, PnL & win rate" />
        <div className="flex items-center justify-center gap-2 rounded-[14px] border border-line bg-card p-10 text-xs text-muted shadow-card">
          <RefreshCw className="size-4 animate-spin-slow" /> Loading Signal Copy engine…
        </div>
      </>
    )
  }

  const winRate = Number(ov.win_rate || 0)
  const pnl = Number(ov.gross_pnl || 0)

  return (
    <>
      <PageHeader
        title="Signal Copy"
        crumb="Signal Copy"
        sub="Increnzo-style research desk signals (LE / SE / LX / SX) matched to active client allocations with FIFO tranche accounting, paper order intents and PnL / win rate"
        actions={
          <>
            <Badge variant="teal" className="gap-1">
              <Radio className="size-3" /> Signal Engine
            </Badge>
            <Button variant="outline" size="sm" disabled={refreshing} onClick={() => void load(false)}>
              {refreshing ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />} Refresh
            </Button>
          </>
        }
      />

      <KpiGrid>
        <KpiCard label="Signals" value={ov.signals || 0} tone="blue" sub={`${signals.length} recent loaded`} />
        <KpiCard label="Order Intents" value={ov.results || 0} tone="indigo" sub="Paper LIMIT / MARKET intents" />
        <KpiCard label="Closed Trades" value={ov.trades || 0} tone="teal" sub={`${ov.wins || 0} W · ${ov.losses || 0} L · ${ov.breakeven || 0} BE`} />
        <KpiCard
          label="Win Rate"
          value={ov.trades ? `${winRate.toFixed(1)}%` : '—'}
          tone={winRate >= 55 ? 'green' : winRate >= 45 ? 'amber' : 'red'}
          sub="Wins ÷ (Wins + Losses)"
        />
        <KpiCard
          label="Gross P&L"
          value={fmtMoney(pnl)}
          tone={pnl >= 0 ? 'green' : 'red'}
          sub="Before brokerage / STT / GST"
        />
        <KpiCard label="Open Tranches" value={ov.open_tranches || 0} tone="amber" sub={`${ov.open_qty || 0} qty open`} />
      </KpiGrid>

      <PillTabs
        className="mb-3.5 gap-2"
        size="lg"
        value={tab}
        onChange={(k) => setTab(k as any)}
        items={[
          { key: 'signals', label: `Send Signal & Signals` },
          { key: 'allocations', label: `Client Allocations (${allocations.length})` },
          { key: 'setup', label: `Strategies & Services (${strategies.length}/${services.length})` },
          { key: 'trades', label: `Trades, Intents & PnL` },
        ]}
      />

      {tab === 'signals' && (
        <>
          <div className="mb-3 rounded-[14px] border border-line bg-card px-4 py-4 shadow-card">
            <div className="mb-2.5 flex items-center gap-2">
              <Send className="size-4 text-teal" />
              <b className="text-[13px] text-ink">Send Research Desk Signal</b>
              <span className="text-[11.5px] text-muted">LE / SE = entry, LX / SX = exit · matched to active allocations by strategy + symbol + segment</span>
            </div>
            <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4 xl:grid-cols-6">
              <Field label="Strategy Tag *">
                <NativeSelect value={sig.strategy} onChange={(e) => setSig({ ...sig, strategy: e.target.value })}>
                  {strategyNames.map((n) => <option key={n} value={n}>{n}</option>)}
                </NativeSelect>
              </Field>
              <Field label="Symbol / Service *">
                <NativeSelect value={sig.symbol} onChange={(e) => setSig({ ...sig, symbol: e.target.value })}>
                  {symbolOptions.map((n) => <option key={n} value={n}>{n}</option>)}
                </NativeSelect>
              </Field>
              <Field label="Signal Type *">
                <NativeSelect value={sig.type} onChange={(e) => setSig({ ...sig, type: e.target.value })}>
                  <option value="LE">LE — BUY entry (LONG)</option>
                  <option value="SE">SE — SELL entry (SHORT)</option>
                  <option value="LX">LX — SELL exit (close LONG)</option>
                  <option value="SX">SX — BUY exit (close SHORT)</option>
                </NativeSelect>
              </Field>
              <Field label="Price *">
                <Input type="number" step="0.05" value={sig.price} onChange={(e) => setSig({ ...sig, price: e.target.value })} placeholder="e.g. 152.40" />
              </Field>
              <Field label="Trade Symbol">
                <Input value={sig.trade_symbol} onChange={(e) => setSig({ ...sig, trade_symbol: e.target.value })} placeholder="NIFTY22DEC2625500PE" />
              </Field>
              <Field label="Qty %">
                <Input type="number" value={sig.qty_percent} onChange={(e) => setSig({ ...sig, qty_percent: e.target.value })} placeholder="100" />
              </Field>
              <Field label="Option Type">
                <NativeSelect value={sig.option_type} onChange={(e) => setSig({ ...sig, option_type: e.target.value })}>
                  <option value="">—</option>
                  <option value="CE">CE</option>
                  <option value="PE">PE</option>
                  <option value="PUT">PUT</option>
                  <option value="CALL">CALL</option>
                </NativeSelect>
              </Field>
              <Field label="Strike">
                <Input value={sig.strike} onChange={(e) => setSig({ ...sig, strike: e.target.value })} placeholder="25500" />
              </Field>
              <Field label="Expiry (DDMMYYYY)">
                <Input value={sig.expiry} onChange={(e) => setSig({ ...sig, expiry: e.target.value })} placeholder="22122026" />
              </Field>
              <Field label="Target (pts)">
                <Input type="number" value={sig.target} onChange={(e) => setSig({ ...sig, target: e.target.value })} placeholder="0" />
              </Field>
              <Field label="Stop Loss (pts)">
                <Input type="number" value={sig.stop_loss} onChange={(e) => setSig({ ...sig, stop_loss: e.target.value })} placeholder="0" />
              </Field>
              <Field label="TSL (pts)">
                <Input type="number" value={sig.tsl} onChange={(e) => setSig({ ...sig, tsl: e.target.value })} placeholder="0" />
              </Field>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11.5px] text-muted">
                Type badge: <Badge variant={TYPE_META[sig.type]?.variant || 'gray'}>{sig.type} → {TYPE_META[sig.type]?.action}</Badge>{' '}
                · Order type comes from each client allocation (MARKET / LIMIT, MIS / CNC)
              </span>
              <Button variant="teal" size="sm" disabled={busy === 'signal' || !sig.price} onClick={() => void sendSignal()}>
                {busy === 'signal' ? <Loader2 className="size-3.5 animate-spin" /> : <Zap className="size-3.5" />} Send Signal
              </Button>
            </div>
            {lastSent?.signal && (
              <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11.5px] text-emerald-800">
                <b>{lastSent.signal.sig_uid}</b> · {lastSent.signal.strategy} · {lastSent.signal.type} {lastSent.signal.symbol} @ {fmtNum(lastSent.signal.price, 2)}
                {' · '}<b>{lastSent.results?.length || 0}</b> matched intent{lastSent.results?.length === 1 ? '' : 's'}
                {!!lastSent.results?.length && (
                  <span className="ml-1">
                    ({lastSent.results.map((r: any) => `${r.username} ${r.action} ${r.qty}`).join(', ')})
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <b className="text-[13px] text-ink">Recent Signals</b>
              <span className="text-[11.5px] text-muted">{signals.length} signals · newest first</span>
            </div>
            <TableWrap className="max-h-[520px] rounded-none border-0 shadow-none">
              <Table className="min-w-[1100px]">
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH className="sticky top-0 z-[2]">TIME</TH>
                    <TH className="sticky top-0 z-[2]">TYPE</TH>
                    <TH className="sticky top-0 z-[2]">STRATEGY</TH>
                    <TH className="sticky top-0 z-[2]">SYMBOL / CONTRACT</TH>
                    <TH className="sticky top-0 z-[2] text-right">PRICE</TH>
                    <TH className="sticky top-0 z-[2] text-right">QTY %</TH>
                    <TH className="sticky top-0 z-[2] text-right">TARGET / SL / TSL</TH>
                    <TH className="sticky top-0 z-[2]">SOURCE</TH>
                    <TH className="sticky top-0 z-[2]">STATUS</TH>
                  </TR>
                </THead>
                <TBody>
                  {signals.length === 0 ? (
                    <tr><td colSpan={9}><EmptyState icon={<Radio />} title="No signals yet" sub="Send a signal above to see the engine match client allocations." /></td></tr>
                  ) : signals.map((s) => {
                    const tm = TYPE_META[String(s.type || '').toUpperCase()] || { label: s.type, variant: 'gray' }
                    return (
                      <TR key={s.id}>
                        <TD className="whitespace-nowrap text-[11.5px]">{s.time} <div className="text-muted">{String(s.created_at || '').slice(0, 10)}</div></TD>
                        <TD><Badge variant={tm.variant}>{tm.label}</Badge></TD>
                        <TD><b className="text-ink">{s.strategy}</b></TD>
                        <TD>
                          <b className="text-ink">{s.symbol}</b>
                          <div className="text-[11px] text-muted">{s.trade_symbol}</div>
                        </TD>
                        <TD className="text-right font-bold tabular-nums">{fmtNum(s.price, 2)}</TD>
                        <TD className="text-right tabular-nums">{fmtNum(s.qty_percent, 0)}%</TD>
                        <TD className="text-right tabular-nums text-[12px]">{fmtNum(s.target, 2)} / {fmtNum(s.stop_loss, 2)} / {fmtNum(s.tsl, 2)}</TD>
                        <TD><span className="text-[11.5px] text-muted">{s.source || 'Desk'}{s.rule_name ? ` · ${s.rule_name}` : ''}</span></TD>
                        <TD>{s.processed ? <Badge variant="green"><CheckCircle2 className="mr-1 size-3" />Processed</Badge> : <Badge variant="amber">Pending</Badge>}</TD>
                      </TR>
                    )
                  })}
                </TBody>
              </Table>
            </TableWrap>
          </div>
        </>
      )}

      {tab === 'allocations' && (
        <>
          <div className="mb-3 rounded-[14px] border border-line bg-card px-4 py-4 shadow-card">
            <div className="mb-2.5 flex items-center gap-2">
              <UserPlus className="size-4 text-teal" />
              <b className="text-[13px] text-ink">Add Client Allocation</b>
              <span className="text-[11.5px] text-muted">Client receives signals for selected strategies + symbol; quantity = lots × service lot size</span>
            </div>
            <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4 xl:grid-cols-6">
              <Field label="User *">
                <NativeSelect value={alloc.username} onChange={(e) => setAlloc({ ...alloc, username: e.target.value })}>
                  <option value="">Select user</option>
                  {users.map((u) => <option key={u.username} value={u.username}>{u.name ? `${u.name} (@${u.username})` : u.username}</option>)}
                </NativeSelect>
              </Field>
              <Field label="Service / Symbol *">
                <NativeSelect value={alloc.service_name} onChange={(e) => setAlloc({ ...alloc, service_name: e.target.value })}>
                  {services.map((s) => <option key={s.name} value={s.name}>{s.name} · lot {s.lotsize}</option>)}
                </NativeSelect>
              </Field>
              <Field label="Lots *">
                <Input type="number" min={1} value={alloc.lot_size} onChange={(e) => setAlloc({ ...alloc, lot_size: e.target.value })} />
              </Field>
              <Field label="Order Type">
                <NativeSelect value={alloc.order_type} onChange={(e) => setAlloc({ ...alloc, order_type: e.target.value })}>
                  <option value="1">MARKET</option>
                  <option value="2">LIMIT</option>
                </NativeSelect>
              </Field>
              <Field label="Product">
                <NativeSelect value={alloc.product_type} onChange={(e) => setAlloc({ ...alloc, product_type: e.target.value })}>
                  <option value="1">CNC</option>
                  <option value="2">MIS</option>
                  <option value="3">BO</option>
                  <option value="4">CO</option>
                </NativeSelect>
              </Field>
              <Field label="Group Max Qty">
                <Input type="number" min={0} value={alloc.group_qty} onChange={(e) => setAlloc({ ...alloc, group_qty: e.target.value })} placeholder="0 = no cap" />
              </Field>
              <Field label="Active">
                <NativeSelect value={alloc.active_status} onChange={(e) => setAlloc({ ...alloc, active_status: e.target.value })}>
                  <option value="1">Active</option>
                  <option value="0">Off</option>
                </NativeSelect>
              </Field>
              <Field label="Segment">
                <NativeSelect value={alloc.segment} onChange={(e) => setAlloc({ ...alloc, segment: e.target.value })}>
                  <option value="O">O — Options</option>
                  <option value="F">F — Futures</option>
                </NativeSelect>
              </Field>
            </div>
            <div className="mt-3 rounded-xl border border-line bg-soft px-3 py-2.5">
              <div className="mb-1.5 text-[11.5px] font-bold text-ink2">Strategies *</div>
              <div className="flex flex-wrap gap-2">
                {strategies.map((s, i) => {
                  const active = (alloc.strategy_names || []).includes(s.name)
                  return (
                    <button
                      key={s.name}
                      type="button"
                      onClick={() => toggleAllocStrategy(s.name)}
                      className={cn(
                        'cursor-pointer rounded-full border px-3 py-1 text-[11.5px] font-bold transition',
                        active
                          ? 'border-teal bg-teal text-white'
                          : 'border-line bg-card text-ink2 hover:border-teal/40',
                      )}
                    >
                      {s.name} {s.max_lots ? <span className="opacity-75">· max {s.max_lots} lot</span> : null}
                    </button>
                  )
                })}
              </div>
            </div>
            <div className="mt-3 flex justify-end">
              <Button variant="teal" size="sm" disabled={busy === 'alloc' || !alloc.username} onClick={() => void saveAllocation()}>
                {busy === 'alloc' ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />} Save Allocation
              </Button>
            </div>
          </div>

          <div className="overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <b className="text-[13px] text-ink">Active & Saved Allocations</b>
              <span className="text-[11.5px] text-muted">{allocations.length} allocations</span>
            </div>
            <TableWrap className="rounded-none border-0 shadow-none">
              <Table className="min-w-[1000px]">
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>USER</TH>
                    <TH>SERVICE</TH>
                    <TH>STRATEGIES</TH>
                    <TH className="text-right">LOTS</TH>
                    <TH>ORDER</TH>
                    <TH>PRODUCT</TH>
                    <TH className="text-right">GROUP QTY</TH>
                    <TH>ACTIVE</TH>
                    <TH className="text-right">ACTION</TH>
                  </TR>
                </THead>
                <TBody>
                  {allocations.length === 0 ? (
                    <tr><td colSpan={9}><EmptyState icon={<UserPlus />} title="No allocations yet" sub="Add a client allocation above so desk signals can reach the client." /></td></tr>
                  ) : allocations.map((a) => {
                    let names: string[] = []
                    try { names = JSON.parse(a.strategy_names || '[]') } catch { names = [] }
                    return (
                      <TR key={a.id}>
                        <TD><b className="text-ink">@{a.username}</b><div className="text-[11px] text-muted">{a.user_name || ''}</div></TD>
                        <TD><b>{a.service_name}</b></TD>
                        <TD><div className="flex flex-wrap gap-1">{names.map((n) => <TagChip key={n}>{n}</TagChip>)}</div></TD>
                        <TD className="text-right font-bold">{a.lot_size}</TD>
                        <TD>{a.order_type === '1' ? 'MARKET' : 'LIMIT'}</TD>
                        <TD>{{ '1': 'CNC', '2': 'MIS', '3': 'BO', '4': 'CO' }[String(a.product_type)] || a.product_type}</TD>
                        <TD className="text-right">{a.group_qty || '—'}</TD>
                        <TD>{String(a.active_status) === '1' ? <Badge variant="green">Active</Badge> : <Badge variant="gray">Off</Badge>}</TD>
                        <TD className="text-right">
                          <Button variant="dangerSoft" size="xs" disabled={busy === 'del-' + a.id} onClick={() => void deleteAllocation(a.id)}>
                            {busy === 'del-' + a.id ? <Loader2 className="size-3 animate-spin" /> : <Trash2 className="size-3" />} Delete
                          </Button>
                        </TD>
                      </TR>
                    )
                  })}
                </TBody>
              </Table>
            </TableWrap>
          </div>
        </>
      )}

      {tab === 'setup' && (
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="rounded-[14px] border border-line bg-card p-4 shadow-card">
            <div className="mb-2 flex items-center gap-2">
              <Radio className="size-4 text-teal" />
              <b className="text-[13px] text-ink">Strategy Tiers</b>
            </div>
            <div className="space-y-2">
              {strategies.map((s, i) => (
                <div key={s.id} className="rounded-xl border border-line2 bg-soft px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <b className="text-ink">{s.name}</b>
                    <Badge variant={STRATEGY_COLORS[i % STRATEGY_COLORS.length] as any}>Max {s.max_lots || '—'} lot</Badge>
                  </div>
                  <div className="mt-0.5 text-[11.5px] text-muted">{s.description}</div>
                </div>
              ))}
            </div>
            <div className="mt-3 border-t border-line2 pt-3">
              <div className="mb-2 text-[12px] font-bold text-ink2">Add Strategy Tier</div>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Name *"><Input value={newStrategy.name} onChange={(e) => setNewStrategy({ ...newStrategy, name: e.target.value.toUpperCase() })} placeholder="INDEX SUPER" /></Field>
                <Field label="Max Lots"><Input type="number" value={newStrategy.max_lots} onChange={(e) => setNewStrategy({ ...newStrategy, max_lots: e.target.value })} /></Field>
              </div>
              <Field label="Description"><Input className="mt-2" value={newStrategy.description} onChange={(e) => setNewStrategy({ ...newStrategy, description: e.target.value })} placeholder="Service description / max lot note" /></Field>
              <Button className="mt-2" variant="teal" size="sm" disabled={busy === 'strategy'} onClick={() => void addStrategy()}>
                {busy === 'strategy' ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />} Add Strategy
              </Button>
            </div>
          </div>

          <div className="rounded-[14px] border border-line bg-card p-4 shadow-card">
            <div className="mb-2 flex items-center gap-2">
              <Play className="size-4 text-teal" />
              <b className="text-[13px] text-ink">Instrument Services (Symbols)</b>
            </div>
            <div className="space-y-2">
              {services.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-2 rounded-xl border border-line2 bg-soft px-3 py-2 text-[12px]">
                  <b className="text-ink">{s.name}</b>
                  <span className="text-muted">{s.exch_seg} · lot size {s.lotsize} {s.instrument_token ? `· token ${s.instrument_token}` : ''}</span>
                </div>
              ))}
            </div>
            <div className="mt-3 border-t border-line2 pt-3">
              <div className="mb-2 text-[12px] font-bold text-ink2">Add Service / Symbol</div>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Symbol *"><Input value={newService.name} onChange={(e) => setNewService({ ...newService, name: e.target.value.toUpperCase() })} placeholder="NIFTY / CRUDEOIL" /></Field>
                <Field label="Lotsize *"><Input type="number" value={newService.lotsize} onChange={(e) => setNewService({ ...newService, lotsize: e.target.value })} /></Field>
                <Field label="Exchange">
                  <NativeSelect value={newService.exchange} onChange={(e) => setNewService({ ...newService, exchange: e.target.value })}>
                    <option value="NFO">NFO</option><option value="BFO">BFO</option><option value="MCX">MCX</option><option value="NSE">NSE</option>
                  </NativeSelect>
                </Field>
                <Field label="Token"><Input value={newService.instrument_token} onChange={(e) => setNewService({ ...newService, instrument_token: e.target.value })} placeholder="optional" /></Field>
              </div>
              <Button className="mt-2" variant="teal" size="sm" disabled={busy === 'service'} onClick={() => void addService()}>
                {busy === 'service' ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />} Add Service
              </Button>
            </div>
          </div>
        </div>
      )}

      {tab === 'trades' && (
        <>
          <div className="mb-3 grid gap-3 lg:grid-cols-2">
            <div className="overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
              <div className="border-b border-line px-4 py-3"><b className="text-[13px] text-ink">By Strategy — Win Rate &amp; P&amp;L</b></div>
              <TableWrap className="rounded-none border-0 shadow-none">
                <Table className="min-w-[560px]">
                  <THead>
                    <TR className="hover:bg-transparent">
                      <TH>STRATEGY</TH><TH className="text-right">TRADES</TH><TH className="text-right">WINS</TH>
                      <TH className="text-right">LOSSES</TH><TH className="text-right">BE</TH><TH className="text-right">WIN RATE</TH><TH className="text-right">P&amp;L</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {(ov.by_strategy || []).length === 0 ? (
                      <tr><td colSpan={7}><EmptyState title="No closed Signal Copy trades yet" /></td></tr>
                    ) : (ov.by_strategy || []).map((s: any) => (
                      <TR key={s.strategy}>
                        <TD><b className="text-ink">{s.strategy}</b></TD>
                        <TD className="text-right font-bold">{s.trades}</TD>
                        <TD className="text-right text-green">{s.wins}</TD>
                        <TD className="text-right text-red">{s.losses}</TD>
                        <TD className="text-right text-muted">{s.be}</TD>
                        <TD className="text-right font-bold">{s.win_rate.toFixed(1)}%</TD>
                        <TD className={cn('text-right font-bold', s.pnl >= 0 ? 'text-green' : 'text-red')}>{fmtMoney(s.pnl)}</TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </TableWrap>
            </div>

            <div className="overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
              <div className="border-b border-line px-4 py-3"><b className="text-[13px] text-ink">Open Tranches (FIFO)</b></div>
              <TableWrap className="max-h-[300px] rounded-none border-0 shadow-none">
                <Table className="min-w-[620px]">
                  <THead>
                    <TR className="hover:bg-transparent">
                      <TH>USER</TH><TH>STRATEGY</TH><TH>CONTRACT</TH><TH>SIDE</TH><TH className="text-right">QTY REM</TH><TH className="text-right">ENTRY</TH><TH>OPENED</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {tranches.filter((t) => t.status === 'OPEN').length === 0 ? (
                      <tr><td colSpan={7}><EmptyState icon={<Ban />} title="No open tranches" sub="Open allocations appear here after an LE/SE entry signal." /></td></tr>
                    ) : tranches.filter((t) => t.status === 'OPEN').map((t) => (
                      <TR key={t.id}>
                        <TD><b>@{t.username}</b></TD>
                        <TD>{t.strategy}</TD>
                        <TD className="font-mono text-[11.5px]">{t.trade_symbol}</TD>
                        <TD><Badge variant={t.side === 'LONG' ? 'green' : 'red'}>{t.side}</Badge></TD>
                        <TD className="text-right font-bold">{t.qty_remaining} <span className="text-[11px] font-normal text-muted">/ {t.qty}</span></TD>
                        <TD className="text-right">{fmtNum(t.price, 2)}</TD>
                        <TD className="whitespace-nowrap text-[11.5px]">{t.entry_time}</TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </TableWrap>
            </div>
          </div>

          <div className="overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <b className="text-[13px] text-ink">Order Intents &amp; Engine Results</b>
              <span className="text-[11.5px] text-muted">{results.length} recent · {trades.length} closed trades</span>
            </div>
            <TableWrap className="max-h-[420px] rounded-none border-0 shadow-none">
              <Table className="min-w-[1000px]">
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>TIME</TH><TH>USER</TH><TH>STRATEGY</TH><TH>CONTRACT</TH><TH>SIGNAL</TH><TH>ACTION</TH>
                    <TH className="text-right">QTY</TH><TH className="text-right">LOTS</TH><TH className="text-right">PRICE</TH><TH>ORDER</TH><TH>STATUS</TH><TH>REASON</TH>
                  </TR>
                </THead>
                <TBody>
                  {results.length === 0 ? (
                    <tr><td colSpan={12}><EmptyState title="No order intents yet" /></td></tr>
                  ) : results.map((r) => (
                    <TR key={r.id}>
                      <TD className="whitespace-nowrap text-[11.5px]">{String(r.created_at || '').slice(11, 19)}</TD>
                      <TD>{r.username ? `@${r.username}` : '—'}</TD>
                      <TD>{r.strategy}</TD>
                      <TD className="font-mono text-[11.5px]">{r.trade_symbol}</TD>
                      <TD><Badge variant={TYPE_META[String(r.signal_type || '').toUpperCase()]?.variant || 'gray'}>{r.signal_type}</Badge></TD>
                      <TD>{r.action}</TD>
                      <TD className="text-right font-bold">{r.qty || '—'}</TD>
                      <TD className="text-right">{r.lots || '—'}</TD>
                      <TD className="text-right">{fmtNum(r.price, 2)}</TD>
                      <TD>{r.order_type} {r.product_type}</TD>
                      <TD>{r.status === 'REJECTED' ? <Badge variant="red">Rejected</Badge> : <Badge variant="green">{r.status}</Badge>}</TD>
                      <TD className="text-[11.5px] text-muted">{r.reason}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableWrap>
          </div>
        </>
      )}
    </>
  )
}

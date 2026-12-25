import { useCallback, useEffect, useState } from 'react'
import {
  Bot,
  FlaskConical,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  X,
} from 'lucide-react'
import { api } from '@/lib/api'
import { cn, fmtNum } from '@/lib/utils'
import { toast } from '@/stores/ui'
import { EmptyState, PageHeader } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid, TagChip } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect } from '@/components/ui/input'
import { Table, TableWrap, TBody, TD, TH, THead, TR } from '@/components/ui/table'

/* ==========================================================================
   Admin: Rule Strategies — Increnzo-style condition builder
   (EMA/SMA/RSI/ATR + OHLCV, AND/OR, comparators) with target/SL/TSL,
   entry/exit/no-trade times, max trades / max profit / max loss.
   Saved rules emit LE/SE/LX/SX signals into the Signal Copy engine.
   ========================================================================== */

const SOURCES = [
  'close', 'open', 'high', 'low', 'volume',
  'ema9', 'ema20', 'ema21', 'ema50',
  'sma10', 'sma20', 'sma50', 'sma100', 'sma200',
  'rsi9', 'rsi14', 'atr14',
]
const SYMBOLS = ['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY', 'SENSEX', 'BANKEX', 'CRUDEOIL', 'GOLD', 'SILVER', 'NATURALGAS', 'COPPER', 'ZINC']
const TIMEFRAMES = ['1M', '3M', '5M', '15M', '30M', '1H', '1D']

interface CondRow {
  first: string
  comparator: string
  secondMode: 'indicator' | 'number'
  secondSource: string
  secondNumber: string
  join: 'AND' | 'OR'
}

const defaultRow = (): CondRow => ({
  first: 'close', comparator: '>', secondMode: 'indicator', secondSource: 'ema20', secondNumber: '50', join: 'AND',
})

const emptyForm = () => ({
  name: '', strategy_name: 'INDEX PLUS', symbol: 'NIFTY', exchange: 'NFO', timeframe: '5M', side: 'BUY',
  target: '24', stoploss: '12', tsl: '8', entry_time: '09:15', exit_time: '15:15', notrade_time: '14:45',
  number_of_trade: '3', max_profit: '800', max_loss: '400', active: true,
})

function rowsToArray(rows: CondRow[]) {
  return rows.map((r, i) => ({
    start_bracket: [],
    first_element: { source: r.first, offset: '0' },
    comparators: r.comparator,
    second_element: r.secondMode === 'number'
      ? { source: 'number', offset: r.secondNumber || '0' }
      : { source: r.secondSource, offset: '0' },
    and_or_operator: i < rows.length - 1 ? r.join.toLowerCase() : '',
    end_bracket: [],
  }))
}

function ruleDisplay(cond: string): string {
  return String(cond || '')
    .replace(/data\./g, '')
    .replace(/&&/g, ' AND ')
    .replace(/\|\|/g, ' OR ')
}

export function RuleStrategiesPage() {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [form, setForm] = useState<any>(emptyForm())
  const [rows, setRows] = useState<CondRow[]>([defaultRow(), { ...defaultRow(), first: 'rsi14', comparator: '>', secondMode: 'number', secondNumber: '52', join: 'AND' }])
  const [testResult, setTestResult] = useState<any>(null)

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
    }, 12000)
    return () => window.clearInterval(id)
  }, [load])

  const rules: any[] = data?.rules || []
  const signals: any[] = data?.signals || []
  const strategies: any[] = data?.strategies || []
  const services: any[] = data?.services || []

  const payload = () => ({
    ...form,
    target: Number(form.target) || 0,
    stoploss: Number(form.stoploss) || 0,
    tsl: Number(form.tsl) || 0,
    number_of_trade: Number(form.number_of_trade) || 0,
    max_profit: Number(form.max_profit) || 0,
    max_loss: Number(form.max_loss) || 0,
    condition_array: rowsToArray(rows),
    active: form.active ? 1 : 0,
  })

  async function saveRule() {
    if (saving) return
    if (!form.name.trim()) {
      toast('Enter rule name', 'warn')
      return
    }
    if (!rows.length) {
      toast('Add at least one condition row', 'warn')
      return
    }
    setSaving(true)
    try {
      const d = await api<any>('/inc/rules', 'POST', payload())
      if (d && d.Status) {
        toast('Rule strategy saved' + (d.condition ? ` · ${ruleDisplay(d.condition)}` : ''), 'success')
        setForm(emptyForm())
        setRows([defaultRow(), { ...defaultRow(), first: 'rsi14', comparator: '>', secondMode: 'number', secondNumber: '52', join: 'AND' }])
        setTestResult(null)
        await load(true)
      } else toast((d && d.message) || 'Could not save rule', 'error')
    } finally {
      setSaving(false)
    }
  }

  async function testRule() {
    if (testing) return
    if (!rows.length) {
      toast('Add at least one condition row', 'warn')
      return
    }
    setTesting(true)
    try {
      const d = await api<any>('/inc/rules/test', 'POST', payload())
      if (d && d.Status) {
        setTestResult(d)
        toast(`Tested on 45 demo candles · ${(d.signals || []).length} signals`, 'success')
      } else toast((d && d.message) || 'Rule test failed', 'error')
    } finally {
      setTesting(false)
    }
  }

  async function toggleRule(r: any) {
    setBusyId(r.id)
    try {
      const d = await api<any>('/inc/rules/update', 'POST', { id: r.id, active: r.active ? 0 : 1 })
      if (d && d.Status) {
        toast(d.message || 'Updated', 'success')
        await load(true)
      } else toast((d && d.message) || 'Failed', 'error')
    } finally {
      setBusyId(null)
    }
  }

  async function deleteRule(r: any) {
    setBusyId(r.id)
    try {
      const d = await api<any>('/inc/rules/update', 'POST', { id: r.id, delete: true })
      if (d && d.Status) {
        toast('Rule deleted', 'success')
        await load(true)
      } else toast((d && d.message) || 'Failed', 'error')
    } finally {
      setBusyId(null)
    }
  }

  const updateRow = (i: number, patch: Partial<CondRow>) => {
    setRows((cur) => cur.map((r, idx) => (idx === i ? { ...r, ...patch } : r)))
  }

  if (loading) {
    return (
      <>
        <PageHeader title="Rule Strategies" crumb="Rule Strategies" sub="Increnzo-style indicator rules that emit LE/SE/LX/SX signals" />
        <div className="flex items-center justify-center gap-2 rounded-[14px] border border-line bg-card p-10 text-xs text-muted shadow-card">
          <RefreshCw className="size-4 animate-spin-slow" /> Loading rule strategies…
        </div>
      </>
    )
  }

  const ruleSignals = signals.filter((s) => s.source === 'Rule')
  const activeRules = rules.filter((r) => r.active).length

  return (
    <>
      <PageHeader
        title="Rule Strategies"
        crumb="Rule Strategies"
        sub="Build indicator rules (EMA/SMA/RSI/ATR + OHLCV) with AND/OR conditions, target/SL/TSL, entry/exit/no-trade times, max trades, max profit/loss — emitted LE/SE/LX/SX signals flow into Signal Copy"
        actions={
          <Button variant="outline" size="sm" disabled={refreshing} onClick={() => void load(false)}>
            {refreshing ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />} Refresh
          </Button>
        }
      />

      <KpiGrid>
        <KpiCard label="Rule Strategies" value={rules.length} tone="blue" sub="Saved condition strategies" />
        <KpiCard label="Active Rules" value={activeRules} tone="green" sub="Running on live candles" />
        <KpiCard label="Rule Signals" value={signals.filter((s) => s.source === 'Rule').length} tone="teal" sub="LE / SE / LX / SX emitted" />
        <KpiCard label="Configured Tiers" value={strategies.length} tone="indigo" sub={strategies.map((s) => s.name).slice(0, 3).join(' · ')} />
      </KpiGrid>

      <div className="mb-4 grid gap-3 xl:grid-cols-[1.35fr_0.65fr]">
        <div className="rounded-[14px] border border-line bg-card p-4 shadow-card">
          <div className="mb-3 flex items-center gap-2">
            <Bot className="size-4 text-teal" />
            <b className="text-[13px] text-ink">Create Rule Strategy</b>
            <span className="text-[11.5px] text-muted">Condition expression is generated exactly like the Increnzo MakeStrategy payload</span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
            <Field label="Rule Name *">
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="EMA-20 + RSI Momentum" />
            </Field>
            <Field label="Strategy Tag">
              <NativeSelect value={form.strategy_name} onChange={(e) => setForm({ ...form, strategy_name: e.target.value })}>
                {strategies.length === 0 && <option value="INDEX PLUS">INDEX PLUS</option>}
                {strategies.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Symbol">
              <NativeSelect value={form.symbol} onChange={(e) => setForm({ ...form, symbol: e.target.value })}>
                {Array.from(new Set([...services.map((s) => s.name), ...SYMBOLS])).map((s) => <option key={s} value={s}>{s}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Timeframe">
              <NativeSelect value={form.timeframe} onChange={(e) => setForm({ ...form, timeframe: e.target.value })}>
                {TIMEFRAMES.map((t) => <option key={t} value={t}>{t}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Side">
              <NativeSelect value={form.side} onChange={(e) => setForm({ ...form, side: e.target.value })}>
                <option value="BUY">BUY (LONG)</option>
                <option value="SELL">SELL (SHORT)</option>
              </NativeSelect>
            </Field>
            <Field label="Target (pts)"><Input type="number" value={form.target} onChange={(e) => setForm({ ...form, target: e.target.value })} /></Field>
            <Field label="Stop Loss (pts)"><Input type="number" value={form.stoploss} onChange={(e) => setForm({ ...form, stoploss: e.target.value })} /></Field>
            <Field label="Trailing SL (pts)"><Input type="number" value={form.tsl} onChange={(e) => setForm({ ...form, tsl: e.target.value })} /></Field>
            <Field label="Entry From"><Input type="time" value={form.entry_time} onChange={(e) => setForm({ ...form, entry_time: e.target.value })} /></Field>
            <Field label="Exit Time"><Input type="time" value={form.exit_time} onChange={(e) => setForm({ ...form, exit_time: e.target.value })} /></Field>
            <Field label="No Trade After"><Input type="time" value={form.notrade_time} onChange={(e) => setForm({ ...form, notrade_time: e.target.value })} /></Field>
            <Field label="Max Trades/Day"><Input type="number" value={form.number_of_trade} onChange={(e) => setForm({ ...form, number_of_trade: e.target.value })} /></Field>
            <Field label="Max Profit (₹)"><Input type="number" value={form.max_profit} onChange={(e) => setForm({ ...form, max_profit: e.target.value })} /></Field>
            <Field label="Max Loss (₹)"><Input type="number" value={form.max_loss} onChange={(e) => setForm({ ...form, max_loss: e.target.value })} /></Field>
            <Field label="Exchange">
              <NativeSelect value={form.exchange} onChange={(e) => setForm({ ...form, exchange: e.target.value })}>
                <option value="NFO">NFO</option><option value="BFO">BFO</option><option value="MCX">MCX</option><option value="NSE">NSE</option>
              </NativeSelect>
            </Field>
            <Field label="Activate">
              <NativeSelect value={form.active ? '1' : '0'} onChange={(e) => setForm({ ...form, active: e.target.value === '1' })}>
                <option value="0">Paused (save only)</option>
                <option value="1">Active (run on live candles)</option>
              </NativeSelect>
            </Field>
          </div>

          <div className="mt-3 rounded-xl border border-line bg-soft p-3">
            <div className="mb-2 flex items-center justify-between">
              <b className="text-[12px] text-ink2">Entry Conditions</b>
              <Button variant="outline" size="xs" onClick={() => setRows((r) => [...r, defaultRow()])}>
                <Plus className="size-3" /> Add Condition
              </Button>
            </div>
            <div className="space-y-2">
              {rows.map((r, i) => (
                <div key={i} className="grid grid-cols-12 items-center gap-1.5 rounded-lg border border-line2 bg-card p-2">
                  <div className="col-span-11 md:col-span-3">
                    <NativeSelect value={r.first} onChange={(e) => updateRow(i, { first: e.target.value })}>
                      {SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
                    </NativeSelect>
                  </div>
                  <div className="col-span-4 md:col-span-1">
                    <NativeSelect value={r.comparator} onChange={(e) => updateRow(i, { comparator: e.target.value })}>
                      {['>', '<', '>=', '<=', '==', '!='].map((c) => <option key={c} value={c}>{c}</option>)}
                    </NativeSelect>
                  </div>
                  <div className="col-span-4 md:col-span-2">
                    <NativeSelect value={r.secondMode} onChange={(e) => updateRow(i, { secondMode: e.target.value as any })}>
                      <option value="indicator">Indicator</option>
                      <option value="number">Number</option>
                    </NativeSelect>
                  </div>
                  {r.secondMode === 'indicator' ? (
                    <div className="col-span-8 md:col-span-2">
                      <NativeSelect value={r.secondSource} onChange={(e) => updateRow(i, { secondSource: e.target.value })}>
                        {SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
                      </NativeSelect>
                    </div>
                  ) : (
                    <div className="col-span-8 md:col-span-2">
                      <Input type="number" value={r.secondNumber} onChange={(e) => updateRow(i, { secondNumber: e.target.value })} placeholder="52" />
                    </div>
                  )}
                  {i < rows.length - 1 ? (
                    <div className="col-span-4 md:col-span-1">
                      <NativeSelect value={r.join} onChange={(e) => updateRow(i, { join: e.target.value as any })}>
                        <option value="AND">AND</option>
                        <option value="OR">OR</option>
                      </NativeSelect>
                    </div>
                  ) : (
                    <div className="col-span-4 md:col-span-1" />
                  )}
                  <div className="col-span-12 flex justify-end md:col-span-2">
                    <Button variant="dangerSoft" size="xs" disabled={rows.length <= 1} onClick={() => setRows((cur) => cur.filter((_, idx) => idx !== i))}>
                      <X className="size-3" /> Remove
                    </Button>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-2 text-[11.5px] text-muted">
              Example: <code className="rounded bg-card px-1.5 py-0.5 text-ink2">(close[0] &gt; ema20[0]) AND (rsi14[0] &gt; 52)</code>
              {' '}· Supported indicators: EMA, SMA, RSI, ATR + OHLCV; offsets are latest candle [0].
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
            <Button variant="outline" size="sm" disabled={testing} onClick={() => void testRule()}>
              {testing ? <Loader2 className="size-3.5 animate-spin" /> : <FlaskConical className="size-3.5" />} Test on Demo Candles
            </Button>
            <Button variant="teal" size="sm" disabled={saving} onClick={() => void saveRule()}>
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />} Save Rule Strategy
            </Button>
          </div>
        </div>

        <div className="rounded-[14px] border border-line bg-card p-4 shadow-card">
          <b className="text-[13px] text-ink">Test Result</b>
          {!testResult ? (
            <div className="mt-3 rounded-xl border border-line bg-soft p-4 text-[11.5px] text-muted">
              Click <b>Test on Demo Candles</b> to run this rule on the same 45-candle 5-minute NIFTY demo session used by the
              Increnzo engine (09:15 → 12:55, 65 qty per lot).
            </div>
          ) : (
            <div className="mt-2.5">
              <div className="text-[11.5px] text-muted">Generated condition</div>
              <div className="mt-1 break-all rounded-lg border border-line2 bg-soft px-2.5 py-2 font-mono text-[11.5px] text-ink2">
                {testResult.condition}
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <TagChip>{testResult.candles} candles</TagChip>
                <TagChip>{(testResult.signals || []).length} signals</TagChip>
                <TagChip>Realised ₹{fmtNum(testResult.realized_pnl, 2)}</TagChip>
              </div>
              <div className="mt-2.5 space-y-1.5">
                {(testResult.signals || []).length === 0 ? (
                  <div className="rounded-lg border border-line2 bg-soft p-3 text-[11.5px] text-muted">No signal triggered on demo candles.</div>
                ) : (testResult.signals || []).map((s: any, i: number) => (
                  <div key={i} className="flex items-center justify-between gap-2 rounded-lg border border-line2 bg-soft px-2.5 py-2 text-[12px]">
                    <span className="flex items-center gap-2">
                      <Badge variant={s.type === 'LE' ? 'green' : s.type === 'SE' ? 'red' : s.type === 'LX' ? 'amber' : 'indigo'}>{s.type}</Badge>
                      <b>{s.time}</b>
                    </span>
                    <span className="font-mono">{fmtNum(s.price, 2)}</span>
                    <Badge variant={s.exit_status === 'TARGET' ? 'green' : s.exit_status === 'STOPLOSS' ? 'red' : 'gray'}>{s.exit_status}</Badge>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="mb-4 overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div>
            <b className="text-[13px] text-ink">Saved Rule Strategies</b>
            <span className="ml-2 text-[11.5px] text-muted">{rules.length} rules · {activeRules} active</span>
          </div>
          <span className="text-[11.5px] text-muted">Active rules evaluate live candles during market hours and send LE/SE/LX/SX to Signal Copy</span>
        </div>
        <TableWrap className="rounded-none border-0 shadow-none">
          <Table className="min-w-[1350px]">
            <THead>
              <TR className="hover:bg-transparent">
                <TH>RULE</TH>
                <TH>TAG</TH>
                <TH>SYMBOL / TF</TH>
                <TH>SIDE</TH>
                <TH>CONDITION</TH>
                <TH className="text-right">TARGET / SL / TSL</TH>
                <TH>TIME WINDOW</TH>
                <TH className="text-right">MAX TRADES</TH>
                <TH className="text-right">MAX P / L</TH>
                <TH className="text-right">SIGNALS</TH>
                <TH>STATUS</TH>
                <TH className="text-right">ACTIONS</TH>
              </TR>
            </THead>
            <TBody>
              {rules.length === 0 ? (
                <tr><td colSpan={12}><EmptyState icon={<Bot />} title="No rule strategies yet" sub="Create your first indicator rule above." /></td></tr>
              ) : rules.map((r) => (
                <TR key={r.id}>
                  <TD><b className="text-ink">{r.name}</b><div className="text-[11px] text-muted">{r.created_by || ''} · {String(r.created_at || '').slice(0, 16)}</div></TD>
                  <TD><TagChip>{r.strategy_name}</TagChip></TD>
                  <TD className="whitespace-nowrap"><b>{r.symbol}</b> · {r.timeframe}</TD>
                  <TD><Badge variant={r.side === 'BUY' ? 'green' : 'red'}>{r.side}</Badge></TD>
                  <TD className="max-w-[280px]"><span className="font-mono text-[11px] text-ink2">{ruleDisplay(r.condition)}</span></TD>
                  <TD className="whitespace-nowrap text-right tabular-nums">{fmtNum(r.target, 0)} / {fmtNum(r.stoploss, 0)} / {fmtNum(r.tsl, 0)}</TD>
                  <TD className="whitespace-nowrap text-[11.5px]">{r.entry_time || '—'} → {r.exit_time || '—'}<div className="text-muted">no trade ≥ {r.notrade_time || '—'}</div></TD>
                  <TD className="text-right">{r.number_of_trade || '—'}</TD>
                  <TD className="whitespace-nowrap text-right text-[11.5px]">{r.max_profit ? `₹${r.max_profit}` : '—'} / {r.max_loss ? `₹${r.max_loss}` : '—'}</TD>
                  <TD className="text-right font-bold tabular-nums">{r.signal_count || 0}</TD>
                  <TD>
                    {r.active ? <Badge variant="green">Active</Badge> : <Badge variant="gray">Paused</Badge>}
                    {r.last_signal_at && <div className="mt-0.5 text-[10.5px] text-muted">last {String(r.last_signal_at).slice(11, 19)}</div>}
                  </TD>
                  <TD className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button variant="outline" size="xs" disabled={busyId === r.id} onClick={() => void toggleRule(r)}>
                        {busyId === r.id ? <Loader2 className="size-3 animate-spin" /> : r.active ? <Pause className="size-3" /> : <Play className="size-3" />}
                        {r.active ? 'Pause' : 'Activate'}
                      </Button>
                      <Button variant="dangerSoft" size="xs" disabled={busyId === r.id} onClick={() => void deleteRule(r)}>
                        <Trash2 className="size-3" />
                      </Button>
                    </div>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </TableWrap>
      </div>

      <div className="overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <b className="text-[13px] text-ink">Recent Rule-Generated Signals</b>
          <span className="text-[11.5px] text-muted">{ruleSignals.length} rule signals</span>
        </div>
        <TableWrap className="max-h-[360px] rounded-none border-0 shadow-none">
          <Table className="min-w-[920px]">
            <THead>
              <TR className="hover:bg-transparent">
                <TH>TIME</TH><TH>RULE</TH><TH>TAG</TH><TH>TYPE</TH><TH>SYMBOL</TH><TH className="text-right">PRICE</TH><TH>EXIT STATUS</TH><TH>PROCESSED</TH>
              </TR>
            </THead>
            <TBody>
              {ruleSignals.length === 0 ? (
                <tr><td colSpan={8}><EmptyState icon={<FlaskConical />} title="No rule signals yet" sub="Activate a rule above; live candle evaluation will emit LE/SE/LX/SX signals here." /></td></tr>
              ) : ruleSignals.slice(0, 100).map((s) => (
                <TR key={s.id}>
                  <TD className="whitespace-nowrap text-[11.5px]">{s.time} <span className="text-muted">{String(s.created_at || '').slice(0, 10)}</span></TD>
                  <TD><b className="text-ink">{s.rule_name}</b></TD>
                  <TD><TagChip>{s.strategy}</TagChip></TD>
                  <TD><Badge variant={s.type === 'LE' ? 'green' : s.type === 'SE' ? 'red' : s.type === 'LX' ? 'amber' : 'indigo'}>{s.type}</Badge></TD>
                  <TD><b>{s.symbol}</b></TD>
                  <TD className="text-right font-bold tabular-nums">{fmtNum(s.price, 2)}</TD>
                  <TD>{s.exit_status || '—'}</TD>
                  <TD>{s.processed ? <Badge variant="green">Processed</Badge> : <Badge variant="amber">Pending</Badge>}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </TableWrap>
      </div>
    </>
  )
}

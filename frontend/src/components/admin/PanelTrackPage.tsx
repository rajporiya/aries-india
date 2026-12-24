import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { KeyRound, LayoutGrid, Pencil, Play, Plus, RefreshCw, Square, Trash2, Wifi, Zap } from 'lucide-react'
import { api } from '@/lib/api'
import { cn, fmtMoney, shortDT } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth'
import { canManageBrokerKeys, toggleLiveTrading, useBrokerStore } from '@/stores/broker'
import { useMarketStore } from '@/stores/market'
import { confirmDialog, toast, useUiStore } from '@/stores/ui'
import { EmptyState, PageHeader } from '@/components/shared/PageHeader'
import { FormGrid, FormSectionTitle, KpiCard, KpiGrid, SearchBar, SearchInput, TagChip } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect } from '@/components/ui/input'
import { Modal } from '@/components/ui/dialog'
import { Table, TableWrap, TBody, TD, TH, THead, TR } from '@/components/ui/table'

const PANEL_SEGMENTS = ['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY', 'RELIANCE', 'HDFCBANK', 'TCS', 'SENSEX']
const PANEL_SUB =
  'Per-segment trading panels with Cash Fund, Lot, Trade Count, RunningTrade limit, Max Profit/Loss, Exit Day, AS Status & Strategy Tag — plus Add Panel, Start/Stop Data and live WebSocket panel push'

interface PanelForm {
  trading_status: string
  admin_status: string
  segment: string
  strategy_tag: string
  cash_fund: string
  lot: string
  trade_count: string
  trade_per_day: string
  running_trade_limit: string
  as_status: string
  max_profit: string
  max_loss: string
  exit_day: string
  notes: string
}

const DEFAULT_FORM: PanelForm = {
  trading_status: 'On',
  admin_status: 'On',
  segment: 'NIFTY',
  strategy_tag: '',
  cash_fund: '100000',
  lot: '1',
  trade_count: '5',
  trade_per_day: '5',
  running_trade_limit: '1',
  as_status: 'On',
  max_profit: '2500',
  max_loss: '1500',
  exit_day: '15:15:00',
  notes: 'Panel created',
}

function panelToForm(p: any): PanelForm {
  return {
    trading_status: p?.trading_status || 'On',
    admin_status: p?.admin_status || 'On',
    segment: p?.segment || 'NIFTY',
    strategy_tag: p?.strategy_tag || '',
    cash_fund: String(p?.cash_fund ?? 100000),
    lot: String(p?.lot ?? 1),
    trade_count: String(p?.trade_count ?? 5),
    trade_per_day: String(p?.trade_per_day ?? 5),
    running_trade_limit: String(p?.running_trade_limit ?? 1),
    as_status: p?.as_status || 'On',
    max_profit: String(p?.max_profit ?? 2500),
    max_loss: String(p?.max_loss ?? 1500),
    exit_day: p?.exit_day || '15:15:00',
    notes: p?.notes || '',
  }
}

function panelPayload(f: PanelForm) {
  return {
    trading_status: f.trading_status,
    admin_status: f.admin_status,
    segment: f.segment,
    strategy_tag: f.strategy_tag,
    cash_fund: Number(f.cash_fund),
    lot: Number(f.lot),
    trade_count: Number(f.trade_count),
    trade_per_day: Number(f.trade_per_day),
    running_trade_limit: Number(f.running_trade_limit),
    as_status: f.as_status,
    max_profit: Number(f.max_profit),
    max_loss: Number(f.max_loss),
    exit_day: f.exit_day || '15:15:00',
    notes: f.notes,
  }
}

function optionsWith(current: string, options: string[]): string[] {
  return current && !options.includes(current) ? [current, ...options] : options
}

function PanelFormFields({ form, onChange }: { form: PanelForm; onChange: (f: PanelForm) => void }) {
  const set = (key: keyof PanelForm, value: string) => onChange({ ...form, [key]: value })
  return (
    <FormGrid>
      <FormSectionTitle>Status &amp; Routing</FormSectionTitle>
      <Field label="Trading Status">
        <NativeSelect value={form.trading_status} onChange={(e) => set('trading_status', e.target.value)}>
          {optionsWith(form.trading_status, ['On', 'Off']).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Admin Signal (AdminStatus)">
        <NativeSelect value={form.admin_status} onChange={(e) => set('admin_status', e.target.value)}>
          {optionsWith(form.admin_status, ['On', 'Off']).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Segment">
        <NativeSelect value={form.segment} onChange={(e) => set('segment', e.target.value)}>
          {optionsWith(form.segment, PANEL_SEGMENTS).map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Strategy Tag">
        <Input value={form.strategy_tag} onChange={(e) => set('strategy_tag', e.target.value)} placeholder="e.g. nifty-scalper" />
      </Field>
      <Field label="AS Status">
        <NativeSelect value={form.as_status} onChange={(e) => set('as_status', e.target.value)}>
          {optionsWith(form.as_status, ['On', 'Off']).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Exit Day / Time">
        <Input type="time" step={1} value={form.exit_day} onChange={(e) => set('exit_day', e.target.value)} />
      </Field>

      <FormSectionTitle>Limits &amp; Risk</FormSectionTitle>
      <Field label="Cash Fund (₹)">
        <Input type="number" step={1000} value={form.cash_fund} onChange={(e) => set('cash_fund', e.target.value)} />
      </Field>
      <Field label="Lot (lots per trade)" hint="Per-client lot — applied to every trade for this client in both admin and user panels.">
        <Input type="number" min={1} max={100} value={form.lot} onChange={(e) => set('lot', e.target.value)} />
      </Field>
      <Field label="Trade Count (per day cap)">
        <Input type="number" min={0} value={form.trade_count} onChange={(e) => set('trade_count', e.target.value)} />
      </Field>
      <Field label="Trade Per Day (legacy)">
        <Input type="number" min={0} value={form.trade_per_day} onChange={(e) => set('trade_per_day', e.target.value)} />
      </Field>
      <Field label="RunningTrade Limit">
        <Input type="number" min={0} value={form.running_trade_limit} onChange={(e) => set('running_trade_limit', e.target.value)} />
      </Field>
      <Field label="Max Profit (₹)">
        <Input type="number" step={100} value={form.max_profit} onChange={(e) => set('max_profit', e.target.value)} />
      </Field>
      <Field label="Max Loss (₹)">
        <Input type="number" step={100} value={form.max_loss} onChange={(e) => set('max_loss', e.target.value)} />
      </Field>
      <Field label="Notes" className="md:col-span-2">
        <Input value={form.notes} onChange={(e) => set('notes', e.target.value)} />
      </Field>
    </FormGrid>
  )
}

export function PanelTrackPage() {
  const user = useAuthStore((s) => s.user)
  const role = user?.role || 'user'
  const isAdmin = role === 'admin' || role === 'superadmin'
  const canManageKeys = canManageBrokerKeys()

  const brokerLoaded = useBrokerStore((s) => s.loaded)
  const brokerInfo = useBrokerStore((s) => s.info)
  const brokerVersion = useBrokerStore((s) => s.version)
  const refreshBroker = useBrokerStore((s) => s.refresh)
  const openBroker = useBrokerStore((s) => s.openBroker)

  const wsStatus = useMarketStore((s) => s.wsStatus)
  const wsLastMsg = useMarketStore((s) => s.wsLastMsg)
  const wsPanelVersion = useMarketStore((s) => s.panelVersion)
  const wsDataFeed = useMarketStore((s) => s.dataFeed)
  const [clock, setClock] = useState(() => Date.now())

  const [panels, setPanels] = useState<any[]>([])
  const [clients, setClients] = useState<any[]>([])
  const [feed, setFeed] = useState('Active')
  const [panelVersion, setPanelVersion] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [busyFeed, setBusyFeed] = useState(false)
  const [togglingLive, setTogglingLive] = useState(false)
  const [search, setSearch] = useState('')

  const [editing, setEditing] = useState<any | null>(null)
  const [editForm, setEditForm] = useState<PanelForm>(DEFAULT_FORM)
  const [savingEdit, setSavingEdit] = useState(false)

  const [addOpen, setAddOpen] = useState(false)
  const [addForm, setAddForm] = useState<PanelForm>(DEFAULT_FORM)
  const [addUsername, setAddUsername] = useState('')
  const [availableClients, setAvailableClients] = useState<any[]>([])
  const [savingAdd, setSavingAdd] = useState(false)

  const modalOpenRef = useRef(false)
  const globalDialogOpen = useUiStore((s) => !!s.dialog)
  modalOpenRef.current = !!editing || addOpen || globalDialogOpen
  const pollSkipRef = useRef(0)
  const brokerVerRef = useRef(brokerVersion)

  const loadPanels = useCallback(
    async (mode: 'initial' | 'manual' | 'silent' = 'manual') => {
      if (mode === 'initial') setLoading(true)
      if (mode === 'manual') setRefreshing(true)
      try {
        const [d, cl] = await Promise.all([
          api('/panels'),
          isAdmin && mode !== 'silent' ? api('/clients') : Promise.resolve(null),
        ])
        if (d && d.Status) {
          const rows: any[] = Array.isArray(d.Data) ? d.Data : []
          const scoped =
            role === 'user' && user?.username
              ? rows.filter((p: any) => String(p.username || '').toLowerCase() === String(user.username).toLowerCase())
              : rows
          setPanels(scoped)
          setFeed(d.data_feed || 'Active')
          setPanelVersion(Number(d.panel_version || 0))
          setError('')
        } else if (mode !== 'silent') {
          setError(d?.message || 'Unable to load panels.')
          if (mode === 'manual') toast(d?.message || 'Unable to refresh panels', 'error')
        } else {
          pollSkipRef.current = Date.now() + 15000
        }
        if (cl && cl.Status && Array.isArray(cl.Data)) setClients(cl.Data)
      } catch {
        if (mode !== 'silent') setError('Unable to load panels.')
        else pollSkipRef.current = Date.now() + 15000
      } finally {
        if (mode === 'initial') setLoading(false)
        if (mode === 'manual') setRefreshing(false)
      }
    },
    [isAdmin, role, user?.username],
  )

  useEffect(() => {
    void loadPanels('initial')
    void refreshBroker()
  }, [loadPanels, refreshBroker])

  // Re-fetch whenever the broker store is bumped (API key saved, live trading toggled).
  useEffect(() => {
    if (brokerVerRef.current === brokerVersion) return
    brokerVerRef.current = brokerVersion
    void loadPanels('silent')
  }, [brokerVersion, loadPanels])

  // Keep the WS "live push" badge fresh even if no new frame arrives.
  useEffect(() => {
    const t = window.setInterval(() => setClock(Date.now()), 2500)
    return () => window.clearInterval(t)
  }, [])

  // 5s polling fallback (skipped while a modal is open or the tab is hidden).
  useEffect(() => {
    const t = window.setInterval(() => {
      if (document.hidden || modalOpenRef.current) return
      if (Date.now() < pollSkipRef.current) return
      void loadPanels('silent')
    }, 5000)
    return () => window.clearInterval(t)
  }, [loadPanels])

  const feedOn = feed === 'Active'
  const wsLive = wsStatus === 'open' && clock - wsLastMsg < 6000

  // Legacy panelPushCheck(): refresh immediately when the WebSocket frame reports a
  // changed panel_version or data_feed (unless a panel modal is already open).
  useEffect(() => {
    if (!wsLive || modalOpenRef.current) return
    const versionChanged = wsPanelVersion != null && Number(wsPanelVersion) !== Number(panelVersion)
    const feedChanged = wsDataFeed != null && String(wsDataFeed) !== String(feed)
    if (versionChanged || feedChanged) void loadPanels('silent')
  }, [wsLive, wsPanelVersion, wsDataFeed, panelVersion, feed, loadPanels])

  const brokerOn = !!brokerInfo.connected
  const hasBroker = !!brokerInfo.has_broker
  const brokerLabel = String(brokerInfo.broker_label || brokerInfo.Brokername || '') || 'No broker connected'

  const tradingOn = panels.filter((p) => p.trading_status === 'On').length
  const adminOn = panels.filter((p) => p.admin_status === 'On').length
  const running = panels.reduce((a, p) => a + (Number(p.running_trade) || 0), 0)
  const limits = panels.reduce((a, p) => a + (Number(p.running_trade_limit) || 0), 0)

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return panels
    return panels.filter((p) =>
      [p.username, p.plan, p.segment, p.strategy_tag, p.notes].some((v) => String(v || '').toLowerCase().includes(q)),
    )
  }, [panels, search])

  async function handleToggleLive() {
    setTogglingLive(true)
    try {
      await toggleLiveTrading()
    } finally {
      setTogglingLive(false)
    }
  }

  function handleToggleData() {
    const next = feedOn ? 'Stopped' : 'Active'
    confirmDialog(
      next === 'Stopped' ? 'Stop Data feed?' : 'Start Data feed?',
      next === 'Stopped' ? (
        <>
          Stopping the data feed marks the platform feed as <b>Stopped</b> for all panels (visible in the topbar Data Start dialog and
          pushed live over WebSocket). Engine auto-entries are not started by this switch alone.
        </>
      ) : (
        <>Start the data feed again? Panels and topbar Data Start status update live for all connected users.</>
      ),
      async () => {
        setBusyFeed(true)
        try {
          const d = await api('/panels/data-feed', 'POST', { state: next })
          if (d && d.Status) {
            toast(d.message || `Data feed ${d.data_feed || next}`, 'success')
            await loadPanels('manual')
          } else {
            toast(d?.message || 'Failed to update data feed', 'error')
          }
        } finally {
          setBusyFeed(false)
        }
      },
      next === 'Stopped' ? 'Stop Data' : 'Start Data',
    )
  }

  function openEdit(p: any) {
    setEditing(p)
    setEditForm(panelToForm(p))
  }

  async function saveEdit() {
    if (!editing) return
    setSavingEdit(true)
    try {
      const d = await api('/panels/update', 'PUT', { id: editing.id, ...panelPayload(editForm) })
      if (d && d.Status) {
        toast(d.message || 'Panel updated', 'success')
        setEditing(null)
        await loadPanels('manual')
      } else {
        toast(d?.message || 'Failed to update panel', 'error')
      }
    } finally {
      setSavingEdit(false)
    }
  }

  function handleDelete(id: unknown, username: unknown) {
    confirmDialog(
      'Delete panel?',
      <>
        Remove the trading panel for <b>@{String(username || '')}</b>? The client login remains, but panel limits &amp; tracking are
        removed.
      </>,
      async () => {
        const d = await api('/panels/delete', 'POST', { id })
        if (d && d.Status) {
          toast(d.message || 'Panel deleted', 'success')
          await loadPanels('manual')
        } else {
          toast(d?.message || 'Delete failed', 'error')
        }
      },
      'Delete Panel',
    )
  }

  async function openAddPanel() {
    let list = clients
    const cl = await api('/clients')
    if (cl && cl.Status && Array.isArray(cl.Data)) {
      list = cl.Data
      setClients(cl.Data)
    }
    const existing = new Set(panels.map((p) => String(p.username || '').toLowerCase()))
    const avail = (Array.isArray(list) ? list : []).filter((c: any) => c && c.username && !existing.has(String(c.username).toLowerCase()))
    if (!avail.length) {
      toast('Every client already has a panel — add a new client first', 'warn')
      return
    }
    setAvailableClients(avail)
    setAddUsername(avail[0].username)
    setAddForm({ ...DEFAULT_FORM })
    setAddOpen(true)
  }

  async function saveNewPanel() {
    if (!addUsername) {
      toast('Please select a client', 'error')
      return
    }
    setSavingAdd(true)
    try {
      const d = await api('/panels/create', 'POST', { username: addUsername, ...panelPayload(addForm) })
      if (d && d.Status) {
        toast(d.message || 'Panel added', 'success')
        setAddOpen(false)
        await loadPanels('manual')
      } else {
        toast(d?.message || 'Failed to add panel', 'error')
      }
    } finally {
      setSavingAdd(false)
    }
  }

  if (loading && panels.length === 0) {
    return (
      <>
        <PageHeader title="Panel Track" crumb="Panel Track" sub={PANEL_SUB} />
        <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">Loading Panel Track…</div>
      </>
    )
  }

  if (error && panels.length === 0) {
    return (
      <>
        <PageHeader title="Panel Track" crumb="Panel Track" sub={PANEL_SUB} />
        <div className="rounded-[14px] border border-line bg-card p-10 text-center shadow-card">
          <div className="text-[13.5px] font-bold text-ink2">{error}</div>
          <div className="mt-1 text-xs text-muted">Could not load Panel Track data from the server.</div>
          <Button variant="teal" size="sm" className="mt-3" onClick={() => void loadPanels('initial')}>
            <RefreshCw className="size-3.5" /> Retry
          </Button>
        </div>
      </>
    )
  }

  const colCount = isAdmin ? 18 : 17

  return (
    <>
      <PageHeader
        title="Panel Track"
        crumb="Panel Track"
        sub={PANEL_SUB}
        actions={
          <>
            <Badge variant={feedOn ? 'green' : 'red'} className="px-2.5 py-1.5">
              <span className={cn('inline-block size-1.5 rounded-full bg-current', feedOn && 'animate-live-dot')} /> Data Feed:{' '}
              {feed || 'Active'}
            </Badge>
            {isAdmin && (
              <>
                <Button variant={feedOn ? 'dangerSoft' : 'teal'} size="sm" disabled={busyFeed} onClick={handleToggleData}>
                  {feedOn ? (
                    <>
                      <Square className="size-3" /> Stop Data
                    </>
                  ) : (
                    <>
                      <Play className="size-3" /> Start Data
                    </>
                  )}
                </Button>
                <Button variant="teal" size="sm" onClick={() => void openAddPanel()}>
                  <Plus className="size-3.5" /> Add Panel
                </Button>
              </>
            )}
            <Button variant="outline" size="sm" disabled={refreshing} onClick={() => void loadPanels('manual')}>
              <RefreshCw className={cn('size-3.5', refreshing && 'animate-spin')} /> Refresh
            </Button>
          </>
        }
      />

      {/* Demat / Broker Connection card (hidden until broker info resolves, like legacy) */}
      {brokerLoaded && (
      <div className="mb-4 rounded-[14px] border border-line border-l-4 border-l-teal bg-card px-[18px] py-4 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[10.5px] font-extrabold uppercase tracking-[.6px] text-muted">Demat / Broker Connection</div>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <b className="text-[15px] font-extrabold text-ink">{brokerLabel}</b>
              {brokerOn ? (
                <Badge variant="green">
                  <span className="inline-block size-1.5 rounded-full bg-current" /> Live Trading ON
                </Badge>
              ) : (
                <Badge variant="gray">Live Trading Off</Badge>
              )}
            </div>
            <div className="mt-[3px] text-[11.5px] text-muted">
              {brokerOn
                ? 'Connected — live trading is active for your account.'
                : hasBroker
                  ? 'API key saved — turn ON Live Trading to connect.'
                  : canManageKeys
                    ? 'Save your broker API key to connect your demat account for live trading.'
                    : 'No broker API key assigned — contact your Admin or SubAdmin.'}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canManageKeys && (
              <Button variant="outline" size="sm" onClick={() => openBroker()}>
                <KeyRound className="size-3.5" /> Set API Key
              </Button>
            )}
            {hasBroker && (
              <Button
                variant={brokerOn ? 'dangerSoft' : 'teal'}
                size="sm"
                disabled={togglingLive}
                onClick={() => void handleToggleLive()}
              >
                {brokerOn ? (
                  <>
                    <Square className="size-3" /> Turn OFF Live Trading
                  </>
                ) : (
                  <>
                    <Play className="size-3" /> Turn ON Live Trading
                  </>
                )}
              </Button>
            )}
          </div>
        </div>
      </div>
      )}

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={feedOn ? 'green' : 'red'}>Data Feed: {feed || 'Active'}</Badge>
          <Badge variant={wsLive ? 'green' : 'gray'}>
            {wsLive ? <Zap className="size-3" /> : <Wifi className="size-3" />}
            {wsLive ? 'Live panel push ON (WebSocket)' : 'Live push reconnecting…'}
          </Badge>
          <span className="text-[11.5px] text-muted">
            v{panelVersion || 1} · {isAdmin ? 'Edits are pushed to all connected panels live' : 'Read-only view'}
          </span>
        </div>
        <span className="text-[11.5px] text-muted">Auto-refresh fallback every 5s</span>
      </div>

      {error && (
        <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.5px] font-semibold text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200">
          {error} — showing the last loaded panels.
        </div>
      )}

      <KpiGrid>
        <KpiCard label="Total Panels" value={panels.length} sub="Client panels" tone="blue" />
        <KpiCard label="Trading On" value={tradingOn} sub="Client trading enabled" tone="green" />
        <KpiCard label="Admin Signal On" value={adminOn} sub="Admin signals active" tone="teal" />
        <KpiCard label="Running Trades" value={`${running} / ${limits}`} sub="Open now / RunningTrade limits" tone="amber" />
      </KpiGrid>

      <SearchBar>
        <SearchInput value={search} onChange={setSearch} placeholder="Search user, plan, segment, strategy tag..." />
      </SearchBar>

      <TableWrap>
        <Table className="min-w-[1700px]">
          <THead>
            <TR className="hover:bg-transparent">
              <TH>#</TH>
              <TH>USERNAME</TH>
              <TH>PLAN</TH>
              <TH>SEGMENT</TH>
              <TH>TRADING</TH>
              <TH>ADMIN SIGNAL</TH>
              <TH className="text-right">RUNNING/LIMIT</TH>
              <TH className="text-right">TRADE COUNT</TH>
              <TH className="text-right">CASH FUND</TH>
              <TH className="text-right">LOT</TH>
              <TH className="text-right">MAX PROFIT</TH>
              <TH className="text-right">MAX LOSS</TH>
              <TH>EXIT DAY</TH>
              <TH>AS STATUS</TH>
              <TH>STRATEGY TAG</TH>
              <TH>NOTES</TH>
              <TH>UPDATED</TH>
              {isAdmin && <TH>ACTION</TH>}
            </TR>
          </THead>
          <TBody>
            {filtered.length ? (
              filtered.map((p, i) => (
                <TR key={p.id ?? i}>
                  <TD>{i + 1}</TD>
                  <TD>
                    <b className="text-ink">@{p.username}</b>
                  </TD>
                  <TD>{p.plan || '—'}</TD>
                  <TD>
                    <TagChip>{p.segment || 'NIFTY'}</TagChip>
                  </TD>
                  <TD>
                    <Badge variant={p.trading_status === 'On' ? 'green' : 'gray'}>{p.trading_status || '—'}</Badge>
                  </TD>
                  <TD>
                    <Badge variant={p.admin_status === 'On' ? 'blue' : 'gray'}>{p.admin_status || '—'}</Badge>
                  </TD>
                  <TD className="whitespace-nowrap text-right">
                    <b className="text-ink">{Number(p.running_trade) || 0}</b> / {Number(p.running_trade_limit) || 0}
                  </TD>
                  <TD className="whitespace-nowrap text-right">
                    {Number(p.trade_count) || 0}
                    <div className="text-[11.5px] text-muted">/day cap {Number(p.trade_per_day) || 0}</div>
                  </TD>
                  <TD className="whitespace-nowrap text-right">{fmtMoney(p.cash_fund || 0)}</TD>
                  <TD className="text-right">{Number(p.lot) || 1}</TD>
                  <TD className="whitespace-nowrap text-right font-semibold text-green">{fmtMoney(p.max_profit || 0)}</TD>
                  <TD className="whitespace-nowrap text-right font-semibold text-red">{fmtMoney(p.max_loss || 0)}</TD>
                  <TD className="whitespace-nowrap text-[11.5px]">{p.exit_day || '15:15:00'}</TD>
                  <TD>
                    <Badge variant={p.as_status === 'On' ? 'green' : 'gray'}>{p.as_status || '—'}</Badge>
                  </TD>
                  <TD className="text-[11.5px]">{p.strategy_tag || '—'}</TD>
                  <TD className="max-w-[200px] truncate text-[11.5px] text-muted" title={p.notes || ''}>
                    {p.notes || '—'}
                  </TD>
                  <TD className="whitespace-nowrap text-[11.5px] text-muted">{shortDT(p.updated_at)}</TD>
                  {isAdmin && (
                    <TD className="whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <Button variant="outline" size="xs" onClick={() => openEdit(p)}>
                          <Pencil className="size-3" /> Edit
                        </Button>
                        <Button variant="dangerSoft" size="xs" onClick={() => handleDelete(p.id, p.username)}>
                          <Trash2 className="size-3" /> Delete
                        </Button>
                      </div>
                    </TD>
                  )}
                </TR>
              ))
            ) : (
              <TR className="hover:bg-transparent">
                <TD colSpan={colCount} className="px-0 py-0">
                  <EmptyState
                    icon={<LayoutGrid />}
                    title={panels.length ? 'No panels match your search' : 'No panels yet'}
                    sub={
                      panels.length
                        ? 'Try a different search term.'
                        : isAdmin
                          ? 'Add a client and create a panel to start tracking trading limits.'
                          : 'No trading panel has been assigned yet.'
                    }
                  />
                </TD>
              </TR>
            )}
          </TBody>
        </Table>
      </TableWrap>

      {/* Edit Panel modal (admin / superadmin) */}
      <Modal
        open={!!editing}
        onClose={() => {
          if (!savingEdit) setEditing(null)
        }}
        size="lg"
        title={
          <>
            <Pencil className="size-4 text-teal" /> Edit Panel — @{editing?.username || ''}
          </>
        }
        footer={
          <>
            <Button
              variant="dangerSoft"
              size="sm"
              disabled={savingEdit}
              onClick={() => {
                const id = editing?.id
                const uname = editing?.username || ''
                setEditing(null)
                handleDelete(id, uname)
              }}
            >
              <Trash2 className="size-3.5" /> Delete Panel
            </Button>
            <span className="flex-1" />
            <Button variant="outline" size="sm" disabled={savingEdit} onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button variant="teal" size="sm" disabled={savingEdit} onClick={() => void saveEdit()}>
              {savingEdit ? 'Saving…' : 'Save Panel'}
            </Button>
          </>
        }
      >
        <PanelFormFields form={editForm} onChange={setEditForm} />
        <div className="mt-3 text-[11.5px] leading-relaxed text-muted">
          Lot is the client&apos;s lots per trade (different clients can have different lots) and syncs with the user&apos;s ChartingPlatform
          settings. RunningTrade Limit caps simultaneous open positions for this client during engine cycles; Trade Count caps new entries per day.
          Changes are pushed live to connected panels.
        </div>
      </Modal>

      {/* Add Panel modal (admin / superadmin) */}
      <Modal
        open={addOpen}
        onClose={() => {
          if (!savingAdd) setAddOpen(false)
        }}
        size="lg"
        title={
          <>
            <Plus className="size-4 text-teal" /> Add Panel
          </>
        }
        footer={
          <>
            <Button variant="outline" size="sm" disabled={savingAdd} onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button variant="teal" size="sm" disabled={savingAdd || !addUsername} onClick={() => void saveNewPanel()}>
              {savingAdd ? 'Adding…' : 'Add Panel'}
            </Button>
          </>
        }
      >
        <FormGrid className="mb-3">
          <Field label="Client" required className="md:col-span-2">
            <NativeSelect value={addUsername} onChange={(e) => setAddUsername(e.target.value)}>
              {availableClients.map((c: any) => (
                <option key={c.username} value={c.username}>
                  {`${c.name || c.username} (@${c.username})${c.plan_name ? ` — ${c.plan_name}` : ''}`}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </FormGrid>
        <div className="mb-3 h-px bg-line2" />
        <PanelFormFields form={addForm} onChange={setAddForm} />
        <div className="mt-3 text-[11.5px] leading-relaxed text-muted">
          A client can have one panel. The panel inherits the client's current plan name.
        </div>
      </Modal>
    </>
  )
}

import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import {
  Copy,
  ExternalLink,
  Link2,
  LockKeyhole,
  Pencil,
  Plus,
  RefreshCw,
  UserPlus,
  Users,
} from 'lucide-react'
import { api } from '@/lib/api'
import { addDaysStr, cn, copyText, fmtMoney, istTodayStr, shortDate } from '@/lib/utils'
import {
  buildBrokerPayload,
  clientBrokerRedirectUrls,
  type BrokerDef,
  type BrokerDetail,
} from '@/lib/broker'
import { useAuthStore } from '@/stores/auth'
import { confirmDialog, toast } from '@/stores/ui'
import { EmptyState, PageHeader } from '@/components/shared/PageHeader'
import { FormGrid, FormSectionTitle, SearchInput, TagChip } from '@/components/shared/Primitives'
import { adapterBadge } from '@/components/layout/BrokerHost'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Table, TableWrap, TBody, TD, TH, THead, TR } from '@/components/ui/table'

const VALIDITY_CYCLE_DAYS: Record<string, number> = { Monthly: 30, Quarterly: 90, Yearly: 365 }
const STAFF_ROLES = ['admin', 'subadmin', 'superadmin']

const OK_BANNER =
  'rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-200'
const WARN_BANNER =
  'rounded-xl border border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200'

function validityEndDate(cycle: string): string {
  const days = VALIDITY_CYCLE_DAYS[cycle]
  if (!days) return ''
  return addDaysStr(istTodayStr(), days)
}

function cycleHintText(cycle: string, endDate: string): ReactNode {
  const days = VALIDITY_CYCLE_DAYS[cycle]
  if (days) {
    return (
      <>
        <b>{cycle}</b> validity → Service End auto-set to <b>{endDate}</b> ({days} days from {istTodayStr()}). When this period completes the account
        automatically deactivates if the switch below is ON.
      </>
    )
  }
  return (
    <>
      <b>Custom</b> validity — pick any Service End date. When that date passes the account automatically deactivates if the switch below is ON.
    </>
  )
}

function clientAutoText(on: boolean): string {
  return on
    ? 'ON — account automatically deactivates (login blocked) when the Service End date passes.'
    : 'OFF — account stays active even after Service End date (no auto-deactivation).'
}

function accountTypeLabel(t?: string): string {
  return t === 'live' ? 'Live' : t === 'demo' ? 'Demo' : '3-Day Live'
}

interface ClientFormState {
  username: string
  name: string
  email: string
  phone: string
  password: string
  plan_id: string
  account_type: string
  validity_cycle: string
  service_end: string
  auto_deactivate: boolean
  live_trading: string
  wallet: string
  lot: string
  subadmin_id: string
}

function initialClientForm(cl: any | null, plans: any[]): ClientFormState {
  const today = istTodayStr()
  const cycle = cl ? cl.validity_cycle || 'Custom' : 'Monthly'
  const serviceEnd = cl ? String(cl.service_end || today).slice(0, 10) || today : validityEndDate('Monthly') || addDaysStr(today, 30)
  return {
    username: cl?.username || '',
    name: cl?.name || '',
    email: cl?.email || '',
    phone: cl?.phone || '',
    password: '',
    plan_id: String(cl ? cl.plan_id : plans[0]?.id ?? 1),
    account_type: cl?.account_type || 'live',
    validity_cycle: cycle,
    service_end: serviceEnd,
    auto_deactivate: cl ? cl.auto_deactivate !== false : true,
    live_trading: cl ? (cl.live_trading ? '1' : '0') : '0',
    wallet: String(cl ? cl.wallet ?? 0 : 0),
    lot: String(cl?.lot ?? 1),
    subadmin_id: cl && cl.subadmin_id != null ? String(cl.subadmin_id) : '',
  }
}

function brokerFieldsFor(
  def: BrokerDef | undefined,
  detail: BrokerDetail | null,
  secretValues: Record<string, string>,
  staff: boolean,
): Record<string, string> {
  const out: Record<string, string> = {}
  for (const f of def?.fields || []) {
    const revealDhan = staff && def?.name === 'DHAN' && (f.key === 'pwd' || f.key === 'api_key')
    const revVal = revealDhan && secretValues[f.key] != null ? String(secretValues[f.key]) : ''
    const hasReveal = revealDhan && revVal !== ''
    out[f.key] = hasReveal ? revVal : f.secret ? '' : detail?.values?.[f.key] || ''
  }
  return out
}

async function copyUrl(text: string) {
  const ok = await copyText(text)
  if (ok) toast('Redirect URL copied', 'success')
  else toast('Could not copy — please select and copy the URL manually', 'error')
}

function CycleBadge({ cl }: { cl: any }) {
  const cyc = cl.validity_cycle || 'Custom'
  const variant = cyc === 'Monthly' ? 'blue' : cyc === 'Quarterly' ? 'indigo' : cyc === 'Yearly' ? 'teal' : 'gray'
  const left = cl.days_left == null ? '' : cl.days_left >= 0 ? `${cl.days_left}d left` : `${Math.abs(cl.days_left)}d ago`
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Badge variant={variant} className="px-1.5 py-[2px] text-[9.5px]">
        {cyc}
      </Badge>
      {left && <span className="text-[11.5px] text-muted">{left}</span>}
    </span>
  )
}

interface RedirectInfo {
  username: string
  name?: string
  primary: string
  callback: string
}

function RedirectUrlModal({ info, onClose }: { info: RedirectInfo | null; onClose: () => void }) {
  const codeCls = 'min-w-0 flex-1 break-all rounded-lg border border-line bg-page px-2 py-1.5 font-mono text-xs font-bold text-ink'
  return (
    <Modal
      open={!!info}
      onClose={onClose}
      size="sm"
      title={
        <>
          <Link2 className="size-4 text-teal" /> Broker API Redirect URL{info ? ` — @${info.username}` : ''}
        </>
      }
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
          <Button variant="teal" size="sm" onClick={() => info && void copyUrl(info.primary)}>
            <Copy className="size-3.5" /> Copy Redirect URL
          </Button>
        </>
      }
    >
      {info && (
        <>
          <div className={cn('mb-2.5 px-3.5 py-2.5 text-[12.8px] font-semibold leading-relaxed', OK_BANNER)}>
            <LockKeyhole className="mr-1 inline size-3.5" /> Visible only to <b>Admin / Sub Admin</b>. Paste this URL in the broker developer portal's{' '}
            <b>Redirect URL</b> field for <b>@{info.username}</b>
            {info.name ? ` (${info.name})` : ''}. It identifies the client automatically when the broker redirects back.
          </div>

          <div className="mb-2 rounded-[10px] border border-line bg-soft px-2.5 py-2.5">
            <div className="text-[11.5px] font-bold text-muted">PERSONAL REDIRECT URL (Aries style — paste in broker API app)</div>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <code className={codeCls}>{info.primary}</code>
              <Button variant="teal" size="xs" className="whitespace-nowrap" title="Copy & paste this URL in broker portal" onClick={() => void copyUrl(info.primary)}>
                <Copy className="size-3" /> Copy
              </Button>
            </div>
          </div>

          <div className="mb-2 rounded-[10px] border border-line bg-soft px-2.5 py-2.5">
            <div className="text-[11.5px] font-bold text-muted">ALTERNATE CALLBACK URL (same username identification)</div>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <code className={codeCls}>{info.callback}</code>
              <Button variant="outline" size="xs" className="whitespace-nowrap" title="Copy alternate URL" onClick={() => void copyUrl(info.callback)}>
                <Copy className="size-3" /> Copy
              </Button>
            </div>
          </div>

          <ul className="mt-2.5 list-disc space-y-1 pl-4 text-[11.5px] leading-[1.65] text-muted">
            <li>
              Use the <b>first URL</b> (Aries style <code className="font-mono">/{info.username}</code>) as Redirect URL.{' '}
              <code className="font-mono">{'{username}'}</code> is already replaced with <b>{info.username}</b>.
            </li>
            <li>
              On live broker apps use your <b>HTTPS domain</b> (open the panel via https://yourdomain.com) and create the app as Redirect URL = the first URL
              above.
            </li>
            <li>
              When the broker redirects (e.g. <code className="font-mono">/{info.username}?request_token=…</code>), the page shows the token and identifies{' '}
              <b>@{info.username}</b>.
            </li>
            <li>Clients cannot see this URL anywhere in their own panel.</li>
          </ul>
        </>
      )}
    </Modal>
  )
}

export function ClientsPage() {
  const role = useAuthStore((s) => s.user?.role)
  const isAdmin = role === 'admin'
  const staff = STAFF_ROLES.includes(role || '')

  const [clients, setClients] = useState<any[]>([])
  const [plans, setPlans] = useState<any[]>([])
  const [subs, setSubs] = useState<any[]>([])
  const [tagOptions, setTagOptions] = useState<string[]>([])
  const [allScripts, setAllScripts] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [search, setSearch] = useState('')

  const [redirect, setRedirect] = useState<RedirectInfo | null>(null)

  const [modalOpen, setModalOpen] = useState(false)
  const [editClient, setEditClient] = useState<any | null>(null)
  const [form, setForm] = useState<ClientFormState | null>(null)
  const [selectedTags, setSelectedTags] = useState<string[]>([])
  const [selectedScriptIds, setSelectedScriptIds] = useState<number[]>([])
  const [brokers, setBrokers] = useState<BrokerDef[]>([])
  const [brokerDetail, setBrokerDetail] = useState<BrokerDetail | null>(null)
  const [secretValues, setSecretValues] = useState<Record<string, string>>({})
  const [brokerName, setBrokerName] = useState('')
  const [brokerFields, setBrokerFields] = useState<Record<string, string>>({})
  const [brokerDirty, setBrokerDirty] = useState(false)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError('')
    const currentRole = useAuthStore.getState().user?.role
    let c: any = null
    let p: any = null
    let s: any = null
    let t: any = null
    let allScr: any = null
    try {
      ;[c, p, s, t, allScr] = await Promise.all([
        api('/clients'),
        api('/plans'),
        currentRole === 'admin' ? api('/subadmins') : Promise.resolve({ Data: [] }),
        api('/StrategyTag'),
        api('/scripts/all').catch(() => ({ Data: [] })),
      ])
    } catch {
      setLoadError('Network error — could not load clients.')
      setLoading(false)
      return
    }
    if (!c || c.Status === false) {
      setLoadError(c?.message || 'Unable to load clients.')
      setLoading(false)
      return
    }
    setClients(c.Data || [])
    setPlans(p?.Status !== false ? p?.Data || [] : [])
    setSubs(s?.Status !== false ? s?.Data || [] : [])
    setTagOptions(((t?.Status !== false && t?.Data) || []).map((x: any) => x.name).filter(Boolean))
    setAllScripts((allScr && allScr.Data) || [])
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const openBrokerRedirectModal = useCallback(async (username: string) => {
    const currentRole = useAuthStore.getState().user?.role
    if (!STAFF_ROLES.includes(currentRole || '')) {
      toast('Only Admin / Sub Admin can view redirect URLs', 'error')
      return
    }
    let d: any = null
    try {
      d = await api('/broker/redirect-url/' + encodeURIComponent(username))
    } catch {
      d = null
    }
    const fallback = clientBrokerRedirectUrls(username)
    const u = d?.username || username
    const primary = d?.primary_url || fallback.primary
    const callback = d?.callback_url || fallback.callback
    if (!d || !d.Status) {
      if (d?.message) {
        toast(d.message, 'error')
        return
      }
    }
    setRedirect({ username: u, name: d?.name || '', primary, callback })
  }, [])

  async function openClientModal(cl: any | null) {
    const [brokerList, brokerResponse] = await Promise.all([
      api('/Brokernamelist'),
      cl ? api('/Broker/' + encodeURIComponent(cl.username)) : Promise.resolve(null),
    ])
    if (!brokerList || !brokerList.Status) {
      toast('Could not load broker list', 'error')
      return
    }
    if (cl && (!brokerResponse || !brokerResponse.Status)) {
      toast(brokerResponse?.message || "Could not load this client's broker details", 'error')
      return
    }
    const detail: BrokerDetail | null = brokerResponse?.BrokerDetail?.[0] || null
    const currentRole = useAuthStore.getState().user?.role || ''
    // Dhan: saved API Key & API Secret stay visible to authorized Admin / SubAdmin / SuperAdmin.
    let secrets: Record<string, string> = {}
    if (cl && detail && detail.broker_name === 'DHAN' && STAFF_ROLES.includes(currentRole)) {
      try {
        const dc = await api('/BrokerDhanCredentials/' + encodeURIComponent(cl.username))
        if (dc?.Status && dc.has_dhan) secrets = { api_key: dc.api_key || '', pwd: dc.pwd || '' }
      } catch {
        /* ignore */
      }
    }
    const list: BrokerDef[] = brokerList.brokers || []
    const selected = detail ? detail.broker_name : list[0]?.name || ''
    const matchedDetail = detail && detail.broker_name === selected ? detail : null
    const def = list.find((b) => b.name === selected)

    setEditClient(cl)
    setForm(initialClientForm(cl, plans))
    setSelectedTags(cl?.tags ? [...cl.tags] : [])
    setSelectedScriptIds(cl?.script_ids ? cl.script_ids.map((x: any) => Number(x)) : [])
    setBrokers(list)
    setBrokerDetail(detail)
    setSecretValues(secrets)
    setBrokerName(selected)
    setBrokerFields(brokerFieldsFor(def, matchedDetail, secrets, STAFF_ROLES.includes(currentRole)))
    setBrokerDirty(false)
    setSaving(false)
    setModalOpen(true)
  }

  function setField<K extends keyof ClientFormState>(key: K, value: ClientFormState[K]) {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev))
  }

  function changeCycle(cycle: string) {
    setForm((prev) => {
      if (!prev) return prev
      const next = { ...prev, validity_cycle: cycle }
      const end = validityEndDate(cycle)
      if (end) next.service_end = end
      return next
    })
  }

  function changeBroker(name: string) {
    setBrokerName(name)
    setBrokerDirty(true)
    const def = brokers.find((b) => b.name === name)
    const matchedDetail = brokerDetail && brokerDetail.broker_name === name ? brokerDetail : null
    setBrokerFields(brokerFieldsFor(def, matchedDetail, secretValues, staff))
  }

  function changeBrokerField(key: string, value: string) {
    setBrokerDirty(true)
    setBrokerFields((prev) => ({ ...prev, [key]: value }))
  }

  function buildBrokerSaveRequest(): { payload?: Record<string, string>; error?: string } {
    if (!brokerDirty) return {}
    const def = brokers.find((b) => b.name === brokerName)
    if (!def) return { error: 'Please choose a broker.' }
    const matchedDetail = brokerDetail && brokerDetail.broker_name === brokerName ? brokerDetail : null
    const cleaned: Record<string, string> = {}
    for (const f of def.fields || []) cleaned[f.key] = (brokerFields[f.key] || '').trim()
    return buildBrokerPayload(def, cleaned, matchedDetail)
  }

  async function saveClient() {
    if (!form || saving) return
    const brokerSave = buildBrokerSaveRequest()
    if (brokerSave.error) {
      toast(brokerSave.error, 'error')
      return
    }
    setSaving(true)
    const wallet = Number(form.wallet || 0)
    const autoDeact = form.auto_deactivate ? 1 : 0
    const lotCount = Math.max(1, Math.min(100, Math.round(Number(form.lot) || 1)))
    const id = editClient?.id
    let d: any
    if (id) {
      const payload: Record<string, any> = {
        id,
        name: form.name,
        email: form.email,
        phone: form.phone,
        plan_id: Number(form.plan_id),
        account_type: form.account_type,
        service_end: form.service_end,
        live_trading: Number(form.live_trading),
        wallet,
        lot: lotCount,
        script_ids: selectedScriptIds,
        tags: selectedTags,
        validity_cycle: form.validity_cycle,
        auto_deactivate: autoDeact,
      }
      if (role === 'admin') payload.subadmin_id = form.subadmin_id || null
      if (form.password) payload.password = form.password
      d = await api('/updateclient', 'PUT', payload)
    } else {
      d = await api('/addnewclient', 'POST', {
        username: form.username,
        name: form.name,
        email: form.email,
        phone: form.phone,
        password: form.password,
        plan_id: Number(form.plan_id),
        account_type: form.account_type,
        service_end: form.service_end,
        live_trading: Number(form.live_trading),
        wallet,
        lot: lotCount,
        script_ids: selectedScriptIds,
        tags: selectedTags,
        subadmin_id: form.subadmin_id ? Number(form.subadmin_id) : null,
        validity_cycle: form.validity_cycle,
        auto_deactivate: autoDeact,
      })
    }
    if (d && d.Status) {
      if (brokerSave.payload) {
        const username = String(d.username || form.username || '').trim()
        const brokerResult = await api('/Broker', 'POST', { ...brokerSave.payload, Username: username })
        if (!brokerResult || !brokerResult.Status) {
          setSaving(false)
          toast(`Client details saved, but broker credentials could not be saved: ${brokerResult?.message || 'Please try again.'}`, 'error')
          return
        }
      }
      toast(d.message || 'Saved', 'success')
      setSaving(false)
      setModalOpen(false)
      await load()
      if (!id) {
        const newUser = String(d.username || form.username || '').trim()
        if (newUser) await openBrokerRedirectModal(newUser)
      }
    } else {
      setSaving(false)
      toast(d?.message || 'Failed', 'error')
    }
  }

  async function toggleAuto(cl: any, checked: boolean) {
    const d = await api('/updateclient', 'PUT', { id: cl.id, auto_deactivate: checked ? 1 : 0 })
    if (d && d.Status) {
      toast(`Auto-deactivate ${checked ? 'ON' : 'OFF'} for @${cl.username}`, checked ? 'success' : 'warn')
      await load()
    } else {
      toast(d?.message || 'Failed to update auto-deactivate', 'error')
    }
  }

  function deleteClient(cl: any) {
    confirmDialog(
      'Delete client?',
      <>
        Delete <b>{cl.name}</b> (@{cl.username}) permanently? This also removes their allotted strategies and panel.
      </>,
      async () => {
        const d = await api('/deleteclient', 'DELETE', { id: cl.id })
        if (d && d.Status) {
          toast('Client deleted', 'success')
          await load()
        } else {
          toast(d?.message || 'Failed', 'error')
        }
      },
      'Yes, delete',
    )
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return clients
    return clients.filter((cl) =>
      `${cl.name || ''} ${cl.username || ''} ${cl.plan_name || ''} ${cl.email || ''} ${cl.status || ''} ${cl.validity_cycle || ''}`
        .toLowerCase()
        .includes(q),
    )
  }, [clients, search])

  const activeCount = clients.filter((x) => x.status === 'active').length
  const totalCols = isAdmin ? 10 : 9

  const selectedDef = brokers.find((b) => b.name === brokerName)
  const selectedDetail = brokerDetail && brokerDetail.broker_name === brokerName ? brokerDetail : null
  const savedSecrets = selectedDetail?.saved_secrets || []
  const [adVariant, adLabel] = adapterBadge(selectedDef?.adapter)
  const editUrls = editClient ? clientBrokerRedirectUrls(editClient.username) : null

  let brokerStatus: ReactNode
  let brokerStatusOk = false
  if (!brokerDetail) {
    brokerStatus = 'No broker credentials saved yet. Choose a broker and enter the credentials below.'
  } else if (!selectedDetail) {
    brokerStatus = (
      <>
        Currently saved broker: <b>{brokerDetail.broker_label || brokerDetail.broker_name}</b>. Saving {selectedDef?.label || brokerName} credentials will
        replace it.
      </>
    )
  } else if (selectedDetail.connected) {
    brokerStatusOk = true
    brokerStatus = (
      <>
        Connected to <b>{selectedDetail.broker_label}</b> — Live Trading is ON.
      </>
    )
  } else {
    brokerStatus = (
      <>
        Saved broker: <b>{selectedDetail.broker_label}</b> — not connected.
      </>
    )
  }

  const headerSub = loading && !clients.length && !loadError ? 'Loading clients…' : `Total ${clients.length} clients · ${activeCount} active`

  return (
    <>
      <PageHeader
        title="Clients"
        crumb="Clients"
        sub={headerSub}
        actions={
          <Button variant="primary" size="sm" onClick={() => void openClientModal(null)} disabled={loading && !clients.length}>
            <Plus className="size-3.5" /> Add Client
          </Button>
        }
      />

      {loading && !clients.length && !loadError ? (
        <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">Loading clients…</div>
      ) : loadError && !clients.length ? (
        <div className="rounded-[14px] border border-line bg-card p-10 text-center shadow-card">
          <div className="text-[13.5px] font-bold text-ink2">Unable to load clients</div>
          <div className="mt-1 text-xs text-muted">{loadError}</div>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => void load()}>
            <RefreshCw className="size-3.5" /> Retry
          </Button>
        </div>
      ) : (
        <>
          <div className="mb-4 rounded-[14px] border border-line bg-card px-3.5 py-3 shadow-card">
            <div className="flex flex-wrap items-center gap-3">
              <SearchInput value={search} onChange={setSearch} placeholder="Search by name, username, plan, status..." />
              <span className="text-[11.5px] text-muted">
                {search.trim() ? `Showing ${filtered.length} of ${clients.length} clients` : 'Showing all clients'}
              </span>
            </div>
          </div>

          <TableWrap>
            <Table className="min-w-[1080px]">
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>#</TH>
                  <TH>CLIENT</TH>
                  <TH>PLAN</TH>
                  {isAdmin && <TH>SUBADMIN</TH>}
                  <TH>STRATEGY TAGS</TH>
                  <TH>SERVICE END</TH>
                  <TH>STATUS</TH>
                  <TH>LIVE</TH>
                  <TH>AUTO DEACTIVATE</TH>
                  <TH>ACTIONS</TH>
                </TR>
              </THead>
              <TBody>
                {filtered.length ? (
                  filtered.map((cl, i) => (
                    <TR key={cl.id}>
                      <TD>{i + 1}</TD>
                      <TD>
                        <b className="text-ink">{cl.name}</b>
                        <div className="mt-px flex items-center gap-1.5 text-[11.5px] text-muted">
                          <span>@{cl.username}</span>
                          <button
                            type="button"
                            className="inline-flex size-5 cursor-pointer items-center justify-center rounded-md border border-line bg-card text-muted transition-colors hover:border-teal hover:bg-teal/10 hover:text-teal-d"
                            title="Broker API Redirect URL — Admin/SubAdmin only (click to view & copy)"
                            onClick={() => void openBrokerRedirectModal(cl.username)}
                          >
                            <Link2 className="size-3" />
                          </button>
                        </div>
                      </TD>
                      <TD>
                        <div>{cl.plan_name}</div>
                        <div className="text-[11.5px] text-muted">{accountTypeLabel(cl.account_type)}</div>
                        <div className="text-[11.5px] text-muted">Wallet {fmtMoney(cl.wallet || 0)}</div>
                        <div className="text-[11.5px] text-muted">Lot {cl.lot ?? 1}</div>
                      </TD>
                      {isAdmin && <TD>{cl.subadmin_name}</TD>}
                      <TD>
                        {cl.tags && cl.tags.length ? (
                          <span className="inline-flex flex-wrap gap-1">
                            {cl.tags.slice(0, 2).map((x: string) => (
                              <TagChip key={x} className="text-[10px]">
                                {x}
                              </TagChip>
                            ))}
                          </span>
                        ) : (
                          <span className="text-muted">-</span>
                        )}
                      </TD>
                      <TD className="whitespace-nowrap">
                        {shortDate(cl.service_end)}
                        <div className="mt-0.5">
                          <CycleBadge cl={cl} />
                        </div>
                      </TD>
                      <TD>
                        <Badge variant={cl.status === 'active' ? 'green' : 'red'}>{cl.status === 'active' ? 'Active' : 'Expired'}</Badge>
                        {cl.auto_deactivate === false && cl.days_left != null && cl.days_left < 0 && (
                          <div className="mt-1 text-[11.5px] text-muted">auto-deact off</div>
                        )}
                      </TD>
                      <TD>{cl.live_trading ? <Badge variant="green">Live</Badge> : <Badge variant="gray">Off</Badge>}</TD>
                      <TD className="whitespace-nowrap">
                        <Switch
                          checked={cl.auto_deactivate !== false}
                          onCheckedChange={(checked) => void toggleAuto(cl, checked)}
                          title="Auto deactivate account when Service End passes"
                          aria-label={`Auto deactivate @${cl.username}`}
                        />
                        <div className="mt-0.5 text-[11.5px] text-muted">{cl.auto_deactivate !== false ? 'ON' : 'OFF'}</div>
                      </TD>
                      <TD className="whitespace-nowrap">
                        <div className="flex items-center gap-1">
                          <Button variant="outline" size="xs" onClick={() => void openClientModal(cl)}>
                            Edit
                          </Button>
                          <Button
                            variant="outline"
                            size="xs"
                            title="Show & copy broker API Redirect URL"
                            onClick={() => void openBrokerRedirectModal(cl.username)}
                          >
                            <Link2 className="size-3" /> URL
                          </Button>
                          {isAdmin && (
                            <Button variant="dangerSoft" size="xs" onClick={() => deleteClient(cl)}>
                              Delete
                            </Button>
                          )}
                        </div>
                      </TD>
                    </TR>
                  ))
                ) : (
                  <TR className="hover:bg-transparent">
                    <TD colSpan={totalCols} className="border-b-0 px-3 py-4">
                      <EmptyState
                        icon={<Users />}
                        title={search.trim() ? 'No clients match your search' : 'No clients yet'}
                        sub={search.trim() ? 'Try a different search term.' : undefined}
                      />
                    </TD>
                  </TR>
                )}
              </TBody>
            </Table>
          </TableWrap>
        </>
      )}

      <RedirectUrlModal info={redirect} onClose={() => setRedirect(null)} />

      <Modal
        open={modalOpen}
        onClose={() => {
          if (!saving) setModalOpen(false)
        }}
        size="lg"
        title={
          editClient ? (
            <>
              <Pencil className="size-4 text-teal" /> Edit Client — {editClient.username}
            </>
          ) : (
            <>
              <UserPlus className="size-4 text-teal" /> Add Client
            </>
          )
        }
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setModalOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button variant="teal" size="sm" onClick={() => void saveClient()} disabled={saving || !form}>
              {saving ? 'Saving…' : editClient ? 'Update Client' : 'Create Client'}
            </Button>
          </>
        }
      >
        {form && (
          <FormGrid>
            {editClient && editUrls && (
              <>
                <FormSectionTitle>
                  Broker API Redirect URL{' '}
                  <span className="font-medium normal-case tracking-normal text-muted">— only Admin / SubAdmin can see this</span>
                </FormSectionTitle>
                <div className="col-span-full flex flex-wrap items-center gap-2 rounded-[10px] border border-dashed border-teal bg-teal/5 px-2.5 py-2">
                  <code className="min-w-[200px] flex-1 break-all font-mono text-[12.5px] font-bold text-ink">{editUrls.primary}</code>
                  <Button variant="teal" size="xs" title="Copy Redirect URL" onClick={() => void copyUrl(editUrls.primary)}>
                    <Copy className="size-3" /> Copy URL
                  </Button>
                </div>
              </>
            )}

            <FormSectionTitle>Client details</FormSectionTitle>
            <Field label="Username" required>
              <Input
                value={form.username}
                readOnly={!!editClient}
                placeholder={editClient ? undefined : 'e.g. new_client'}
                autoComplete="off"
                onChange={(e) => setField('username', e.target.value)}
              />
            </Field>
            <Field label="Full Name">
              <Input value={form.name} placeholder="Client name" autoComplete="off" onChange={(e) => setField('name', e.target.value)} />
            </Field>
            <Field label="Email">
              <Input type="email" value={form.email} placeholder="client@email.com" autoComplete="off" onChange={(e) => setField('email', e.target.value)} />
            </Field>
            <Field label="Phone">
              <Input value={form.phone} placeholder="98XXXXXXXX" autoComplete="off" onChange={(e) => setField('phone', e.target.value)} />
            </Field>
            <Field label="Password">
              <Input
                type="text"
                value={form.password}
                placeholder={editClient ? 'Leave blank to keep same' : 'Leave blank to auto-generate'}
                autoComplete="off"
                onChange={(e) => setField('password', e.target.value)}
              />
            </Field>

            <FormSectionTitle>Plan &amp; account</FormSectionTitle>
            <Field label="Plan">
              <NativeSelect value={form.plan_id} onChange={(e) => setField('plan_id', e.target.value)}>
                {plans.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.name} (₹{p.price})
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Account Type">
              <NativeSelect value={form.account_type} onChange={(e) => setField('account_type', e.target.value)}>
                <option value="live">Live Account</option>
                <option value="demo">Free Demo Account</option>
                <option value="trial3">Three Days Live Account</option>
              </NativeSelect>
            </Field>
            <Field label="Account Validity Option">
              <NativeSelect value={form.validity_cycle} onChange={(e) => changeCycle(e.target.value)}>
                <option value="Monthly">Monthly (30 days)</option>
                <option value="Quarterly">Quarterly (90 days)</option>
                <option value="Yearly">Yearly (365 days)</option>
                <option value="Custom">Custom — pick date</option>
              </NativeSelect>
            </Field>
            <Field label="Service End Date">
              <Input type="date" value={form.service_end} onChange={(e) => setField('service_end', e.target.value)} />
            </Field>
            <div className="col-span-full rounded-[10px] border border-dashed border-teal bg-teal/5 px-2.5 py-2 text-xs leading-[1.5] text-ink2">
              {cycleHintText(form.validity_cycle, form.service_end)}
            </div>

            <Field label="Auto Deactivate Account" className="col-span-full">
              <div className="flex flex-wrap items-center gap-2.5">
                <Switch
                  checked={form.auto_deactivate}
                  onCheckedChange={(checked) => setField('auto_deactivate', checked)}
                  aria-label="Auto Deactivate Account"
                />
                <span className="text-[11.5px] text-muted">{clientAutoText(form.auto_deactivate)}</span>
              </div>
            </Field>
            <Field label="Live Trading">
              <NativeSelect value={form.live_trading} onChange={(e) => setField('live_trading', e.target.value)}>
                <option value="1">Enabled</option>
                <option value="0">Disabled</option>
              </NativeSelect>
            </Field>
            <Field label="Wallet Balance (₹)">
              <Input type="number" value={form.wallet} onChange={(e) => setField('wallet', e.target.value)} />
            </Field>
            <Field label="Lot (lots per trade)">
              <Input
                type="number"
                min={1}
                max={100}
                step={1}
                value={form.lot}
                onChange={(e) => setField('lot', e.target.value)}
              />
              <div className="mt-1 text-[11px] leading-snug text-muted">
                Lot for this client — applies to all trades (admin &amp; user panels) and syncs with ChartingPlatform settings.
              </div>
            </Field>
            {role === 'admin' && (
              <Field label="SubAdmin">
                <NativeSelect value={form.subadmin_id} onChange={(e) => setField('subadmin_id', e.target.value)}>
                  <option value="">— None —</option>
                  {subs.map((s) => (
                    <option key={s.id} value={String(s.id)}>
                      {s.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            )}

            <FormSectionTitle>Client Broker Connection</FormSectionTitle>
            <Field label="Broker" className="col-span-full">
              <NativeSelect value={brokerName} onChange={(e) => changeBroker(e.target.value)}>
                {brokers.map((b) => (
                  <option key={b.name} value={b.name}>
                    {b.label} ({b.name})
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <div
              className={cn(
                'col-span-full px-3.5 py-2.5 text-[12.8px] font-semibold leading-relaxed',
                brokerStatusOk ? OK_BANNER : WARN_BANNER,
              )}
            >
              {brokerStatus}
            </div>
            {selectedDef && (
              <div className="col-span-full rounded-xl border border-line2 bg-soft px-3 py-2.5">
                <div>
                  <b className="text-[12.5px] text-ink">{selectedDef.label}</b>{' '}
                  <Badge variant={adVariant}>{adLabel}</Badge>
                  <div className="mt-1 text-[11.5px] text-muted">
                    Fields marked * are required.
                    {selectedDef.docs && (
                      <>
                        {' '}
                        <a
                          className="font-bold text-cyan hover:underline"
                          href={selectedDef.docs}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Broker API guide <ExternalLink className="inline size-3" />
                        </a>
                      </>
                    )}
                  </div>
                  {selectedDef.name === 'DHAN' && (
                    <div className="mt-1.5 text-[11.5px] leading-relaxed text-teal-d">
                      <b>Dhan login with API Key &amp; API Secret:</b> create an API key on web.dhan.co → My Profile → Trading &amp; Data APIs (toggle
                      to <b>API key</b>) using this client's Redirect URL shown above, then enter the Client ID, API Key and API Secret here. When the
                      client turns ON Live Trading, Dhan's secure login page opens and the 24-hour access token is generated and saved automatically.
                    </div>
                  )}
                </div>
              </div>
            )}
            <div className="col-span-full grid grid-cols-1 gap-x-3.5 gap-y-3 md:grid-cols-2">
              {(selectedDef?.fields || []).map((f) => {
                const revealDhan = staff && selectedDef?.name === 'DHAN' && (f.key === 'pwd' || f.key === 'api_key')
                const hasReveal = revealDhan && (secretValues[f.key] || '') !== ''
                const savedMark = f.secret && savedSecrets.includes(f.key) && !hasReveal
                return (
                  <Field
                    key={`${selectedDef?.name}-${f.key}`}
                    label={
                      <>
                        {f.label}
                        {f.required ? ' *' : ''}
                        {savedMark && <span className="font-medium text-muted">(saved — leave blank to keep)</span>}
                        {hasReveal && f.secret && <span className="font-medium text-muted">(visible to Admin / SubAdmin)</span>}
                      </>
                    }
                  >
                    <Input
                      value={brokerFields[f.key] || ''}
                      onChange={(e) => changeBrokerField(f.key, e.target.value)}
                      placeholder={f.ph || f.label}
                      autoComplete="off"
                      autoCapitalize="off"
                      spellCheck={false}
                    />
                  </Field>
                )
              })}
            </div>
            <div className="col-span-full text-[11.5px] leading-relaxed text-muted">
              Enter credentials here and click {editClient ? 'Update Client' : 'Create Client'} to save everything. For Dhan, the saved API Key and API
              Secret are always shown here to authorized Admin / SubAdmins; other saved secrets stay hidden — leave them blank to keep the saved value.
              Changing credentials will require Live Trading to be enabled again.
            </div>

            <FormSectionTitle>Strategy Tags</FormSectionTitle>
            <div className="col-span-full flex flex-wrap gap-2">
              {tagOptions.length ? (
                tagOptions.map((t) => {
                  const checked = selectedTags.includes(t)
                  return (
                    <label
                      key={t}
                      className={cn(
                        'inline-flex cursor-pointer items-center gap-[5px] rounded-lg border px-[9px] py-[5px] text-xs transition-colors',
                        checked
                          ? 'border-teal-300 bg-teal-50 font-semibold text-teal-d dark:border-teal/40 dark:bg-teal/15 dark:text-teal'
                          : 'border-line bg-soft text-ink2 hover:border-teal/40',
                      )}
                    >
                      <input
                        type="checkbox"
                        className="size-3.5 accent-teal"
                        checked={checked}
                        onChange={(e) => setSelectedTags(e.target.checked ? [...selectedTags, t] : selectedTags.filter((x) => x !== t))}
                      />
                      {t}
                    </label>
                  )
                })
              ) : (
                <span className="text-[11.5px] text-muted">No tags yet</span>
              )}
            </div>

            <FormSectionTitle>
              Allotted Strategy Scripts{' '}
              <span className="font-medium normal-case tracking-normal text-muted">— shown dynamically in the User panel</span>
            </FormSectionTitle>
            <div className="col-span-full flex flex-wrap gap-2">
              {allScripts.length ? (
                allScripts.map((sc) => {
                  const sid = Number(sc.id)
                  const checked = selectedScriptIds.includes(sid)
                  return (
                    <label
                      key={sc.id}
                      className={cn(
                        'inline-flex cursor-pointer items-center gap-[5px] rounded-lg border px-[9px] py-[5px] text-xs transition-colors',
                        checked
                          ? 'border-teal-300 bg-teal-50 font-semibold text-teal-d dark:border-teal/40 dark:bg-teal/15 dark:text-teal'
                          : 'border-line bg-soft text-ink2 hover:border-teal/40',
                      )}
                    >
                      <input
                        type="checkbox"
                        className="size-3.5 accent-teal"
                        checked={checked}
                        onChange={(e) =>
                          setSelectedScriptIds(e.target.checked ? [...selectedScriptIds, sid] : selectedScriptIds.filter((x) => x !== sid))
                        }
                      />
                      {sc.strategy}{' '}
                      <span className="text-[10px] font-normal text-muted">
                        · {sc.main_strategy === 'Golden Strategy' ? 'Golden Strategy' : sc.main_strategy} · {sc.owner || ''}
                      </span>
                    </label>
                  )
                })
              ) : (
                <span className="text-[11.5px] text-muted">No scripts yet — add scripts from Strategy Bot first</span>
              )}
            </div>
          </FormGrid>
        )}
      </Modal>
    </>
  )
}

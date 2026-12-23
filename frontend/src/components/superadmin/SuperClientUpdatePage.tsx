import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Pencil, UserPen, Users } from 'lucide-react'
import { api } from '@/lib/api'
import { badgeToneForStatus, fmtMoney } from '@/lib/utils'
import { toast } from '@/stores/ui'
import { PageHeader } from '@/components/shared/PageHeader'
import { FormGrid, KpiCard, KpiGrid, SearchBar, SearchInput } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect } from '@/components/ui/input'
import { Modal } from '@/components/ui/dialog'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { EmptyRow, LoadingCard, NUM_TD, NUM_TH } from './shared'

function ClientModal({
  client,
  plans,
  subs,
  onClose,
  onSaved,
}: {
  client: any
  plans: any[]
  subs: any[]
  onClose: () => void
  onSaved: () => void
}) {
  const planOpts: Array<[string, string]> = plans.length
    ? plans.map((p) => [String(p.id), `${p.name} — ${fmtMoney(p.price)} / ${p.duration_days}d`])
    : [[String(client.plan_id || 1), `Plan #${client.plan_id || 1}`]]
  const clientPlan = client.plan_id != null ? String(client.plan_id) : ''
  const defaultPlan = planOpts.some(([v]) => v === clientPlan) ? clientPlan : planOpts[0][0]
  const clientSub = client.subadmin_id != null ? String(client.subadmin_id) : ''
  const defaultSub = subs.some((s) => String(s.id) === clientSub) ? clientSub : ''

  const [name, setName] = useState<string>(client.name || '')
  const [accountType, setAccountType] = useState<string>(client.account_type || 'live')
  const [email, setEmail] = useState<string>(client.email || '')
  const [phone, setPhone] = useState<string>(client.phone || '')
  const [planId, setPlanId] = useState<string>(defaultPlan)
  const [serviceEnd, setServiceEnd] = useState<string>(
    client.service_end ? String(client.service_end).slice(0, 10) : '',
  )
  const [subadminId, setSubadminId] = useState<string>(defaultSub)
  const [wallet, setWallet] = useState<string>(client.wallet != null ? String(client.wallet) : '0')
  const [liveTrading, setLiveTrading] = useState<string>(client.live_trading ? '1' : '0')
  const [password, setPassword] = useState<string>('')
  const [saving, setSaving] = useState(false)

  async function submit(e?: FormEvent) {
    e?.preventDefault()
    if (saving) return
    setSaving(true)
    const body: Record<string, unknown> = {
      id: client.id,
      name,
      account_type: accountType,
      email,
      phone,
      plan_id: Number(planId) || null,
      service_end: serviceEnd,
      subadmin_id: subadminId ? Number(subadminId) : null,
      wallet: wallet === '' ? null : Number(wallet),
      live_trading: liveTrading === '1',
    }
    if (password) body.password = password
    if (!body.subadmin_id) delete body.subadmin_id
    const d = await api('/superadmin/client-update', 'POST', body)
    setSaving(false)
    if (d && d.Status) {
      toast(d.message || 'Client updated', 'success')
      onSaved()
    } else {
      toast((d && d.message) || 'Update failed', 'error')
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={
        <>
          <Pencil className="size-4 text-teal" /> Update Client — @{client.username}
        </>
      }
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="sa-cl-form" variant="teal" size="sm" disabled={saving}>
            Update Client
          </Button>
        </>
      }
    >
      <form id="sa-cl-form" onSubmit={submit}>
        <FormGrid>
          <Field label="Full Name" htmlFor="sa-cl-name">
            <Input id="sa-cl-name" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Account Type" htmlFor="sa-cl-account-type">
            <NativeSelect
              id="sa-cl-account-type"
              value={accountType}
              onChange={(e) => setAccountType(e.target.value)}
            >
              <option value="live">Live</option>
              <option value="demo">Demo</option>
              <option value="trial3">Trial 3 Days</option>
            </NativeSelect>
          </Field>
          <Field label="Email" htmlFor="sa-cl-email">
            <Input id="sa-cl-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Phone" htmlFor="sa-cl-phone">
            <Input id="sa-cl-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
          <Field label="Plan" htmlFor="sa-cl-plan">
            <NativeSelect id="sa-cl-plan" value={planId} onChange={(e) => setPlanId(e.target.value)}>
              {planOpts.map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Service End Date" htmlFor="sa-cl-service-end">
            <Input
              id="sa-cl-service-end"
              type="date"
              value={serviceEnd}
              onChange={(e) => setServiceEnd(e.target.value)}
            />
          </Field>
          <Field label="SubAdmin" htmlFor="sa-cl-subadmin">
            <NativeSelect id="sa-cl-subadmin" value={subadminId} onChange={(e) => setSubadminId(e.target.value)}>
              <option value="">No subadmin</option>
              {subs.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {s.name || s.username} (@{s.username})
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Wallet Balance (₹)" htmlFor="sa-cl-wallet">
            <Input
              id="sa-cl-wallet"
              type="number"
              step="0.01"
              value={wallet}
              onChange={(e) => setWallet(e.target.value)}
            />
          </Field>
          <Field label="Live Trading" htmlFor="sa-cl-live">
            <NativeSelect id="sa-cl-live" value={liveTrading} onChange={(e) => setLiveTrading(e.target.value)}>
              <option value="1">On</option>
              <option value="0">Off</option>
            </NativeSelect>
          </Field>
          <Field label="New Password (optional)" htmlFor="sa-cl-password">
            <Input
              id="sa-cl-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Leave blank to keep"
              autoComplete="new-password"
            />
          </Field>
          <div className="text-[11.5px] leading-relaxed text-muted md:col-span-2">
            Changing the plan can optionally extend the service end date from the current end date by the plan
            duration. Wallet changes are recorded in Wallet Transactions.
          </div>
        </FormGrid>
      </form>
    </Modal>
  )
}

export function SuperClientUpdatePage() {
  const [clients, setClients] = useState<any[] | null>(null)
  const [plans, setPlans] = useState<any[]>([])
  const [subs, setSubs] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<any | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    const [c, pl, sb] = await Promise.all([api('/clients'), api('/plans'), api('/subadmins')])
    setClients(c && c.Status ? c.Data || [] : null)
    setPlans((pl && (pl.Data || pl.plans)) || [])
    setSubs((sb && sb.Data) || [])
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const list = useMemo(() => clients || [], [clients])

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase()
    if (!term) return list
    return list.filter((u) =>
      [u.username, u.name, u.email, u.phone].some((v) => String(v || '').toLowerCase().includes(term)),
    )
  }, [list, search])

  if (!clients) {
    return (
      <>
        <PageHeader title="Update Client Details" crumb="Update Client Details" />
        <LoadingCard text={loading ? 'Loading clients…' : 'Unable to load clients.'} />
      </>
    )
  }

  const activeCount = list.filter((u) => u.status === 'active').length
  const expiredCount = list.filter((u) => u.status !== 'active').length
  const walletLiability = list.reduce((a, u) => a + Number(u.wallet || 0), 0)

  return (
    <>
      <PageHeader
        title="Update Client Details"
        crumb="Update Client Details"
        sub="SuperAdmin quick-edit for any client — plan, service end date, account type, live trading, subadmin, wallet and password"
        actions={<Badge variant="teal">SuperAdmin</Badge>}
      />

      <KpiGrid>
        <KpiCard tone="blue" label="Total Clients" value={list.length} sub="All reseller clients" />
        <KpiCard tone="green" label="Active" value={activeCount} sub="Subscription active" />
        <KpiCard tone="red" label="Expired" value={expiredCount} sub="Needs renewal" />
        <KpiCard tone="teal" label="Wallet Liability" value={fmtMoney(walletLiability)} sub="Client wallet balances" />
      </KpiGrid>

      <SearchBar>
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search client name, username, email, phone..."
          className="max-w-[420px]"
        />
      </SearchBar>

      <div className="overflow-auto rounded-xl border border-line bg-card shadow-card">
        <Table className="min-w-[1000px]">
          <THead>
            <TR className="hover:bg-transparent">
              <TH>CLIENT</TH>
              <TH>CONTACT</TH>
              <TH>PLAN</TH>
              <TH>TYPE</TH>
              <TH>SERVICE END</TH>
              <TH>STATUS</TH>
              <TH className={NUM_TH}>WALLET</TH>
              <TH>LIVE</TH>
              <TH>ACTION</TH>
            </TR>
          </THead>
          <TBody>
            {filtered.map((u) => (
              <TR key={u.id}>
                <TD>
                  <b>@{u.username}</b>
                  <div className="text-[11.5px] text-muted">{u.name || ''}</div>
                </TD>
                <TD className="text-[11.5px] text-muted">
                  {u.email || '—'}
                  <br />
                  {u.phone || '—'}
                </TD>
                <TD>{(plans.find((p) => p.id === u.plan_id) || {}).name || '—'}</TD>
                <TD>
                  <Badge variant={badgeToneForStatus(u.account_type)}>{u.account_type}</Badge>
                </TD>
                <TD className="whitespace-nowrap">{u.service_end || '—'}</TD>
                <TD>
                  <Badge variant={badgeToneForStatus(u.status)}>{u.status}</Badge>
                </TD>
                <TD className={NUM_TD}>{fmtMoney(u.wallet)}</TD>
                <TD>
                  <Badge variant={u.live_trading ? 'green' : 'gray'}>{u.live_trading ? 'On' : 'Off'}</Badge>
                </TD>
                <TD className="whitespace-nowrap">
                  <Button variant="teal" size="xs" onClick={() => setEditing(u)}>
                    <UserPen className="size-3" /> Update Details
                  </Button>
                </TD>
              </TR>
            ))}
            {filtered.length === 0 && (
              <EmptyRow
                colSpan={9}
                icon={<Users />}
                title={search.trim() ? 'No clients match your search' : 'No clients'}
              />
            )}
          </TBody>
        </Table>
      </div>

      {editing && (
        <ClientModal
          client={editing}
          plans={plans}
          subs={subs}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            void load()
          }}
        />
      )}
    </>
  )
}

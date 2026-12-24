import { useEffect, useState } from 'react'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import { Bell, BookOpen, CalendarClock, KeyRound, LifeBuoy, LogOut, Menu, Wallet } from 'lucide-react'
import { api } from '@/lib/api'
import { fmtMoney, initialOf, shortDT } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth'
import { useBrokerStore, canManageBrokerKeys, toggleLiveTrading } from '@/stores/broker'
import { toast } from '@/stores/ui'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect, Textarea } from '@/components/ui/input'
import { Modal } from '@/components/ui/dialog'
import { Ticker } from './Ticker'
import { useLogout } from '@/hooks/useLogout'

const TICKETS_PATH: Record<string, string> = {
  admin: '/admin/tickets',
  superadmin: '/admin/tickets',
  subadmin: '/subadmin/tickets',
  user: '/user/tickets',
}
const UPDATES_PATH: Record<string, string> = {
  admin: '/admin/release-updates',
  superadmin: '/admin/release-updates',
  subadmin: '/subadmin/release-updates',
  user: '/user/release-updates',
}

const topIconClass =
  'inline-flex size-[34px] shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-navy text-sky-300 shadow-none transition hover:brightness-125 focus-visible:ring-2 focus-visible:ring-teal/40'
const topIconAltClass = 'brand-gradient text-white hover:brightness-110'

function WalletModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [data, setData] = useState<any>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!open) return
    let cancelled = false
    setData(null)
    setError('')
    api('/wallet').then((d) => {
      if (cancelled) return
      if (d?.Status) setData(d)
      else setError(d?.message || 'Unable to load wallet.')
    })
    return () => {
      cancelled = true
    }
  }, [open, attempt])
  const rows = data?.transactions || []
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        <>
          <Wallet className="size-4 text-teal" /> Wallet
        </>
      }
      footer={
        <Button variant="outline" size="sm" onClick={onClose}>
          Close
        </Button>
      }
    >
      {!data ? (
        error ? (
          <div className="py-8 text-center">
            <div className="text-[12.5px] font-semibold text-red">{error}</div>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => setAttempt((a) => a + 1)}>
              Retry
            </Button>
          </div>
        ) : (
          <div className="py-8 text-center text-xs text-muted">Loading wallet…</div>
        )
      ) : (
        <>
          <div className="mb-3 flex items-center justify-between rounded-xl bg-linear-to-br from-[#07111f] to-[#0b4a63] px-3.5 py-3 text-white">
            <div>
              <div className="text-[10.5px] font-bold uppercase tracking-[1px] text-sky-300">AVAILABLE BALANCE</div>
              <div className="mt-0.5 text-[26px] font-extrabold">{fmtMoney(data.wallet)}</div>
            </div>
            <div className="flex size-[46px] items-center justify-center rounded-full bg-white/10 text-lg">
              <Wallet className="size-5" />
            </div>
          </div>
          <div className="mb-2 text-[11.5px] text-muted">Recent wallet transactions</div>
          <div className="thin-scrollbar max-h-[240px] overflow-auto">
            <table className="w-full min-w-[360px] border-collapse text-left">
              <thead>
                <tr>
                  <th className="border-b border-line bg-soft px-3 py-2.5 text-[10.5px] font-extrabold uppercase tracking-[.6px] text-muted">DATE</th>
                  <th className="border-b border-line bg-soft px-3 py-2.5 text-[10.5px] font-extrabold uppercase tracking-[.6px] text-muted">NOTE</th>
                  <th className="border-b border-line bg-soft px-3 py-2.5 text-[10.5px] font-extrabold uppercase tracking-[.6px] text-muted">AMOUNT</th>
                </tr>
              </thead>
              <tbody>
                {rows.length ? (
                  rows.map((t: any, i: number) => (
                    <tr key={i}>
                      <td className="whitespace-nowrap border-b border-line2 px-3 py-[9px] text-[12.3px] text-ink2">{shortDT(t.created_at)}</td>
                      <td className="border-b border-line2 px-3 py-[9px] text-[12.3px] text-ink2">{t.note}</td>
                      <td className={`border-b border-line2 px-3 py-[9px] text-[12.3px] font-bold ${Number(t.amount) >= 0 ? 'text-green' : 'text-red'}`}>
                        {Number(t.amount) >= 0 ? '+' : ''}
                        {fmtMoney(t.amount)}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={3} className="px-3 py-9 text-center text-[13px] font-bold text-ink2">
                      No transactions yet
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Modal>
  )
}

function DataStartModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const role = useAuthStore((s) => s.user?.role)
  const isAdmin = role === 'admin'
  const [st, setSt] = useState<Record<string, any> | null>(null)
  const [loadError, setLoadError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [form, setForm] = useState({ data_start_time: '', data_feed: 'Active', auto_login: 'Off', ip_price: '199', disclaimer: '' })
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setSt(null)
    setLoadError('')
    api('/settings').then((d) => {
      if (cancelled) return
      if (d?.Status) {
        const s = d.Data || {}
        setSt(s)
        setForm({
          data_start_time: String(s.data_start_time || '').replace(' ', 'T').slice(0, 16),
          data_feed: s.data_feed || 'Active',
          auto_login: s.auto_login || 'Off',
          ip_price: String(s.ip_price ?? '199'),
          disclaimer: s.disclaimer || '',
        })
      } else {
        setLoadError(d?.message || 'Unable to load settings.')
      }
    })
    return () => {
      cancelled = true
    }
  }, [open, attempt])

  async function save() {
    setSaving(true)
    const d = await api('/settings', 'PUT', {
      data_start_time: form.data_start_time ? form.data_start_time.replace('T', ' ') + ':00' : '',
      data_feed: form.data_feed,
      auto_login: form.auto_login,
      ip_price: form.ip_price,
      disclaimer: form.disclaimer,
    })
    setSaving(false)
    if (d?.Status) {
      toast('Settings saved', 'success')
      onClose()
    } else toast(d?.message || 'Failed', 'error')
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size={isAdmin ? 'lg' : 'sm'}
      title={
        <>
          <CalendarClock className="size-4 text-teal" /> Data Start
        </>
      }
      footer={
        isAdmin ? (
          <>
            <Button variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="teal" size="sm" onClick={() => void save()} disabled={saving}>
              {saving ? 'Saving…' : 'Save Settings'}
            </Button>
          </>
        ) : (
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
        )
      }
    >
      {!st ? (
        loadError ? (
          <div className="py-8 text-center">
            <div className="text-[12.5px] font-semibold text-red">{loadError}</div>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => setAttempt((a) => a + 1)}>
              Retry
            </Button>
          </div>
        ) : (
          <div className="py-8 text-center text-xs text-muted">Loading settings…</div>
        )
      ) : isAdmin ? (
        <div className="grid grid-cols-1 gap-x-3.5 gap-y-3 md:grid-cols-2">
          <Field label="Data Start Time">
            <Input type="datetime-local" value={form.data_start_time} onChange={(e) => setForm({ ...form, data_start_time: e.target.value })} />
          </Field>
          <Field label="Data Feed">
            <NativeSelect value={form.data_feed} onChange={(e) => setForm({ ...form, data_feed: e.target.value })}>
              {['Active', 'Paused', 'Maintenance'].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Auto Login">
            <NativeSelect value={form.auto_login} onChange={(e) => setForm({ ...form, auto_login: e.target.value })}>
              {['Off', 'On'].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="IP Billing (₹ per IP)">
            <Input type="number" value={form.ip_price} onChange={(e) => setForm({ ...form, ip_price: e.target.value })} />
          </Field>
          <Field label="Disclaimer / Description" className="md:col-span-2">
            <Textarea value={form.disclaimer} onChange={(e) => setForm({ ...form, disclaimer: e.target.value })} />
          </Field>
        </div>
      ) : (
        <>
          <div className="mb-3 rounded-xl border border-line2 bg-soft px-3.5 py-3">
            <div className="text-[11.5px] text-muted">Data Feed</div>
            <b className="text-base">{st.data_feed || 'Active'}</b>
          </div>
          <table className="w-full text-left">
            <tbody>
              <tr>
                <td className="border-b border-line2 py-2 text-[12.3px] text-muted">Data Start Time</td>
                <td className="border-b border-line2 py-2 text-[12.3px] font-bold text-ink">{st.data_start_time || '-'}</td>
              </tr>
              <tr>
                <td className="py-2 text-[12.3px] text-muted">Auto Login</td>
                <td className="py-2 text-[12.3px] font-bold text-ink">{st.auto_login || 'Off'}</td>
              </tr>
            </tbody>
          </table>
        </>
      )}
    </Modal>
  )
}

function AnnouncementsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const role = useAuthStore((s) => s.user?.role || 'user')
  const navigate = useNavigate()
  const [items, setItems] = useState<any[] | null>(null)
  useEffect(() => {
    if (!open) return
    setItems(null)
    api('/updates').then((d) => setItems(d?.Data || []))
  }, [open])
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        <>
          <Bell className="size-4 text-teal" /> Announcements &amp; Updates
        </>
      }
      footer={
        <Button
          variant="teal"
          size="sm"
          onClick={() => {
            onClose()
            void navigate({ to: UPDATES_PATH[role] || '/user/release-updates' })
          }}
        >
          View all updates
        </Button>
      }
    >
      {!items ? (
        <div className="py-8 text-center text-xs text-muted">Loading updates…</div>
      ) : items.length ? (
        items.slice(0, 6).map((u, i) => (
          <div key={i} className="mb-2 rounded-xl border border-line2 bg-soft px-3.5 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <b className="text-[12.5px] text-ink">{u.title}</b>
              <span className="rounded-md bg-teal-100 px-2 py-[3px] text-[10.8px] font-bold text-teal-700 dark:bg-teal/20 dark:text-teal">{u.version || ''}</span>
            </div>
            <div className="mt-[3px] text-[11.5px] text-muted">{shortDT(u.created_at)}</div>
            <div className="mt-[5px] text-[11.5px] text-ink2">{u.description || ''}</div>
          </div>
        ))
      ) : (
        <div className="py-9 text-center text-[13.5px] font-bold text-ink2">No updates yet</div>
      )}
    </Modal>
  )
}

export function Topbar({ onOpenMobile }: { onOpenMobile: () => void }) {
  const user = useAuthStore((s) => s.user)
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const navigate = useNavigate()
  const logout = useLogout()
  const info = useBrokerStore((s) => s.info)
  const refresh = useBrokerStore((s) => s.refresh)
  const openBroker = useBrokerStore((s) => s.openBroker)
  const [walletOpen, setWalletOpen] = useState(false)
  const [dataOpen, setDataOpen] = useState(false)
  const [annOpen, setAnnOpen] = useState(false)

  // Refresh live-trading / broker badge on every page navigation (like legacy renderShell),
  // and poll so the daily automatic 3:30 PM IST Live Trading OFF is reflected in the top bar.
  useEffect(() => {
    void refresh()
    const timer = window.setInterval(() => {
      if (localStorage.getItem('ap_token')) void refresh()
    }, 20000)
    return () => window.clearInterval(timer)
  }, [pathname, refresh])

  if (!user) return null
  const role = user.role
  const liveOn = !!info.connected
  const liveLabel = liveOn ? `${info.broker_label || 'Broker'} • Live ON` : 'Live Trading Off'
  const showKey = canManageBrokerKeys()
  // Live Trading toggle is only useful on the User panel; hide it on Admin / SubAdmin panels.
  const showLiveToggle = role !== 'admin' && role !== 'subadmin'

  return (
    <header className="sticky top-0 z-30 flex flex-nowrap items-center gap-2.5 border-b border-line bg-card px-3.5 py-2 lg:gap-3.5 lg:px-[22px] lg:py-[9px]">
      <button
        type="button"
        onClick={onOpenMobile}
        aria-label="Open menu"
        className="inline-flex size-[34px] shrink-0 items-center justify-center rounded-lg border border-line bg-card text-ink2 lg:hidden"
      >
        <Menu className="size-4" />
      </button>

      <Ticker />

      <div className="flex shrink-0 items-center gap-2">
        {showLiveToggle && (
          <button
            type="button"
            onClick={() => void toggleLiveTrading()}
            title="Live Trading (daily) — connect / disconnect your demat broker account. You must turn it ON every day; it turns OFF automatically at 11:30 PM IST day close."
            className={`inline-flex cursor-pointer items-center gap-[7px] whitespace-nowrap rounded-full border px-[10px] py-1 pl-[5px] text-[11px] font-extrabold transition-colors max-lg:p-[5px] ${
              liveOn
                ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-400/35 dark:bg-emerald-400/10 dark:text-emerald-200'
                : 'border-line bg-soft text-ink2 hover:border-teal/40'
            }`}
          >
            <span className={`relative inline-block h-[15px] w-[26px] shrink-0 rounded-full transition-colors ${liveOn ? 'bg-emerald-500' : 'bg-field'}`}>
              <span className={`absolute top-[2px] size-[11px] rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,.25)] transition-all ${liveOn ? 'left-[13px]' : 'left-[2px]'}`} />
            </span>
            <span className="max-lg:hidden">{liveLabel}</span>
          </button>
        )}

        <button type="button" className={topIconClass} title="Broker / Demat Connection Guides (PDF)" onClick={() => void navigate({ to: '/broker-guides' })}>
          <BookOpen className="size-4" />
        </button>
        {showKey && (
          <button type="button" className={topIconClass} title="Set API Key — Connect Demat / Broker" onClick={() => openBroker()}>
            <KeyRound className="size-4" />
          </button>
        )}
        <button type="button" className={topIconClass} title="Ticket" onClick={() => void navigate({ to: TICKETS_PATH[role] || '/user/tickets' })}>
          <LifeBuoy className="size-4" />
        </button>
        <button type="button" className={`${topIconClass} ${topIconAltClass}`} title="Data Start" onClick={() => setDataOpen(true)}>
          <CalendarClock className="size-4" />
        </button>
        <button type="button" className={topIconClass} title="Wallet" onClick={() => setWalletOpen(true)}>
          <Wallet className="size-4" />
        </button>
        <button type="button" className={topIconClass} title="Announcements & Updates" onClick={() => setAnnOpen(true)}>
          <Bell className="size-4" />
        </button>

        <div className="ml-1 flex items-center gap-2 border-l border-line pl-2.5 max-xl:ml-0 max-xl:border-l-0 max-xl:pl-0">
          <div className="brand-gradient flex size-[34px] shrink-0 items-center justify-center rounded-full text-[13px] font-extrabold text-white">
            {initialOf(user.name, user.username)}
          </div>
          <div className="max-xl:hidden">
            <div className="text-xs font-bold leading-tight text-ink">{user.name || user.username}</div>
            <div className="text-[10.5px] capitalize text-muted">{role}</div>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="border-line bg-card px-2.5 py-1.5 text-xs font-semibold text-ink2 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
          onClick={() => void logout()}
        >
          <LogOut className="hidden size-3.5 sm:block" />
          Logout
        </Button>
      </div>

      <WalletModal open={walletOpen} onClose={() => setWalletOpen(false)} />
      <DataStartModal open={dataOpen} onClose={() => setDataOpen(false)} />
      <AnnouncementsModal open={annOpen} onClose={() => setAnnOpen(false)} />
    </header>
  )
}

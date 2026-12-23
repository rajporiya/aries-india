import { useEffect, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { CircleCheck, CreditCard, Lock } from 'lucide-react'
import { api } from '@/lib/api'
import { cn, fmtMoney, shortDT } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth'
import { toast } from '@/stores/ui'
import { PageHeader, EmptyState } from '@/components/shared/PageHeader'
import { SoftBox, TagChip } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/dialog'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'

const RAZORPAY_SRC = 'https://checkout.razorpay.com/v1/checkout.js'

interface RazorpayResponse {
  razorpay_order_id?: string
  razorpay_payment_id?: string
  razorpay_signature?: string
}

interface RazorpayOptions {
  key: string
  amount: number | string
  currency: string
  name: string
  description: string
  order_id: string
  prefill?: { name?: string; email?: string; contact?: string }
  theme?: { color?: string }
  handler?: (resp: RazorpayResponse) => void | Promise<void>
  modal?: { ondismiss?: () => void }
}

interface RazorpayInstance {
  open: () => void
}

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => RazorpayInstance
  }
}

interface PlanRow {
  id: number
  name: string
  price: number
  duration_days: number
  categories?: string[]
  description?: string
}

interface PlanRequestRow {
  id: number
  plan_id?: number
  plan_name?: string
  note?: string
  review_note?: string
  status?: string
  created_at?: string
}

interface PaymentRow {
  id: number
  created_at?: string
  plan_name?: string
  amount?: number
  gateway?: string
  status?: string
  gateway_payment_id?: string
  gateway_order_id?: string
}

interface PaymentInfo {
  Status?: boolean
  razorpay_enabled?: boolean
  razorpay_key_id?: string
  upi_id?: string
  payment_note?: string
  company_name?: string
  today?: string
}

interface ManualOrder {
  plan_id: number
  plan_name: string
  amount: number
  upi_id: string
  payment_note: string
}

function subDaysLeft(end?: string | null, today?: string | null): number {
  if (!end) return 0
  try {
    const a = new Date(String(end).slice(0, 10) + 'T00:00:00Z')
    const b = new Date(String(today || new Date().toISOString().slice(0, 10)).slice(0, 10) + 'T00:00:00Z')
    return Math.round((a.getTime() - b.getTime()) / 86400000)
  } catch {
    return 0
  }
}

function loadRazorpayScript(): Promise<void> {
  if (typeof window !== 'undefined' && window.Razorpay) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${RAZORPAY_SRC}"]`)
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true })
      existing.addEventListener('error', () => reject(new Error('load failed')), { once: true })
      return
    }
    const s = document.createElement('script')
    s.src = RAZORPAY_SRC
    s.async = true
    s.dataset.razorpayCheckout = '1'
    s.onload = () => resolve()
    s.onerror = () => {
      s.remove()
      reject(new Error('load failed'))
    }
    document.body.appendChild(s)
  })
}

function requestBadgeVariant(status?: string): 'amber' | 'green' | 'red' {
  if (status === 'Pending') return 'amber'
  if (status === 'Approved') return 'green'
  return 'red'
}

function paymentBadgeVariant(status?: string): 'green' | 'red' | 'amber' {
  if (status === 'PAID') return 'green'
  if (status === 'FAILED') return 'red'
  return 'amber'
}

export function SubscribePage() {
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const [loading, setLoading] = useState(true)
  const [plans, setPlans] = useState<PlanRow[]>([])
  const [requests, setRequests] = useState<PlanRequestRow[]>([])
  const [info, setInfo] = useState<PaymentInfo>({})
  const [payments, setPayments] = useState<PaymentRow[]>([])
  const [errorMsg, setErrorMsg] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [busyPlan, setBusyPlan] = useState<number | null>(null)
  const [manual, setManual] = useState<ManualOrder | null>(null)
  const [manualBusy, setManualBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    void (async () => {
      const [p, rq, pinfo, ph, vd] = await Promise.all([
        api('/plans'),
        api('/plan-requests'),
        api('/payment/info'),
        api('/payment/history'),
        api('/verify_session'),
      ])
      if (cancelled) return
      if (vd && vd.user) {
        // Legacy: state.user = vd.user (keeps plan/validity in sync while on this page)
        useAuthStore.getState().updateUser(vd.user)
      }
      if (!p || !p.Status) {
        setErrorMsg(p?.message || 'Unable to load subscription plans')
        toast(p?.message || 'Unable to load subscription plans', 'error')
        setLoading(false)
        return
      }
      setErrorMsg('')
      setPlans(Array.isArray(p.Data) ? p.Data : [])
      setRequests(Array.isArray(rq?.Data) ? rq.Data : [])
      setInfo(pinfo && pinfo.Status ? pinfo : {})
      setPayments(Array.isArray(ph?.Data) ? ph.Data : [])
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  // Remove the dynamically-injected Razorpay checkout script on unmount.
  useEffect(() => {
    return () => {
      document.querySelectorAll('script[data-razorpay-checkout="1"]').forEach((el) => el.remove())
    }
  }, [])

  async function openRazorpay(d: any) {
    try {
      await loadRazorpayScript()
    } catch {
      toast('Could not load Razorpay Checkout — check internet connection', 'error')
      return
    }
    const RazorpayCtor = window.Razorpay
    if (!RazorpayCtor) {
      toast('Could not load Razorpay Checkout — check internet connection', 'error')
      return
    }
    const rzp = new RazorpayCtor({
      key: d.key_id,
      amount: d.amount,
      currency: d.currency,
      name: info.company_name || 'Aries India Research',
      description: 'Subscription — ' + d.plan_name,
      order_id: d.order_id,
      prefill: { name: d.name || '', email: d.email || '', contact: d.phone || '' },
      theme: { color: '#0d9488' },
      handler: async (resp: RazorpayResponse) => {
        const v = await api('/payment/verify', 'POST', {
          razorpay_order_id: resp.razorpay_order_id || d.order_id,
          razorpay_payment_id: resp.razorpay_payment_id,
          razorpay_signature: resp.razorpay_signature,
          plan_id: d.plan_id,
        })
        if (v && v.Status) {
          toast(v.message || 'Payment successful — subscription activated', 'success')
          if (v.user) {
            const cur = useAuthStore.getState().user
            if (cur) useAuthStore.getState().updateUser({ ...cur, ...v.user })
          }
          await navigate({ to: '/user/dashboard' })
        } else {
          toast(v?.message || 'Payment verification failed', 'error')
        }
      },
      modal: { ondismiss: () => toast('Payment cancelled', 'warn') },
    })
    rzp.open()
  }

  async function subPay(planId: number) {
    if (busyPlan !== null) return
    setBusyPlan(planId)
    try {
      const d = await api('/payment/order', 'POST', { plan_id: planId })
      if (!d) return
      if (d.Status && d.order_id) {
        await openRazorpay(d)
        return
      }
      if (d.manual) {
        setManual({
          plan_id: Number(d.plan_id ?? planId),
          plan_name: String(d.plan_name || ''),
          amount: Number(d.amount || 0),
          upi_id: String(d.upi_id || ''),
          payment_note: String(d.payment_note || ''),
        })
        return
      }
      toast(d?.message || 'Unable to start payment', 'error')
    } finally {
      setBusyPlan(null)
    }
  }

  async function subManualRequest() {
    if (!manual || manualBusy) return
    setManualBusy(true)
    try {
      const note = 'Manual UPI payment of ' + fmtMoney(manual.amount) + ' — please verify and activate my subscription'
      const d = await api('/plan-request', 'POST', { plan_id: manual.plan_id, note })
      if (d && d.Status) {
        toast(d.message || 'Request sent to admin', 'success')
        setManual(null)
        setReloadKey((k) => k + 1)
      } else {
        toast(d?.message || 'Failed to send request', 'error')
      }
    } finally {
      setManualBusy(false)
    }
  }

  async function subFree(planId: number) {
    if (busyPlan !== null) return
    setBusyPlan(planId)
    try {
      const d = await api('/subscribe/free', 'POST', { plan_id: planId })
      if (d && d.Status) {
        toast(d.message || 'Free plan activated', 'success')
        if (d.user) {
          const cur = useAuthStore.getState().user
          if (cur) useAuthStore.getState().updateUser({ ...cur, ...d.user })
        }
        await navigate({ to: '/user/dashboard' })
      } else {
        toast(d?.message || 'Could not activate plan', 'error')
      }
    } finally {
      setBusyPlan(null)
    }
  }

  const u: any = user || {}
  const active = !!user && !u.subscription_required
  const curPlan = plans.find((p) => p.id === (u.plan_id || 0))
  const daysLeft = subDaysLeft(u.service_end, info.today)
  const pendingCount = requests.filter((r) => r.status === 'Pending').length
  const showContent = !(loading && plans.length === 0) && !(errorMsg && plans.length === 0)

  return (
    <>
      <PageHeader
        title="Subscription"
        sub="Choose a plan, pay & activate — your subscription unlocks the full client panel"
      />

      {!showContent ? (
        <div className="rounded-[14px] border border-line bg-card p-10 text-center shadow-card">
          {loading ? (
            <div className="text-xs text-muted">Loading subscription details…</div>
          ) : (
            <>
              <div className="text-[13px] font-bold text-ink2">{errorMsg || 'Unable to load subscription plans.'}</div>
              <Button variant="teal" size="sm" className="mt-3" onClick={() => setReloadKey((k) => k + 1)}>
                Retry
              </Button>
            </>
          )}
        </div>
      ) : (
        <>
          {active ? (
            <div className="mb-3.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-[12.8px] font-semibold leading-relaxed text-emerald-800 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-200">
              <CircleCheck className="mr-1.5 inline size-4 -translate-y-px" />
              <b>Subscription active</b> — Plan: <b>{curPlan ? curPlan.name : '—'}</b> · Valid till{' '}
              <b>{u.service_end || '—'}</b>
              {daysLeft >= 0 ? ` · ${daysLeft} day${daysLeft === 1 ? '' : 's'} remaining` : ''}. Renew or upgrade below
              anytime.
            </div>
          ) : (
            <div className="mb-3.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[12.8px] font-semibold leading-relaxed text-rose-800 dark:border-rose-400/25 dark:bg-rose-400/10 dark:text-rose-200">
              <Lock className="mr-1.5 inline size-4 -translate-y-px" />
              <b>Subscription required</b> —{' '}
              {u.service_end ? (
                <>
                  your plan expired on <b>{u.service_end}</b>
                </>
              ) : (
                'your account has no active subscription yet'
              )}
              . Choose a plan below and complete payment to unlock Dashboard, Strategies, Trade History, P&amp;L and
              other panel features.
            </div>
          )}

          <div className="mb-4 rounded-xl border border-line bg-card px-3.5 py-2.5 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-ink2">Payment mode</span>
              {info.razorpay_enabled ? (
                <Badge variant="green" className="max-w-full whitespace-normal text-left">
                  Razorpay online payments enabled — instant activation
                </Badge>
              ) : (
                <Badge variant="amber" className="max-w-full whitespace-normal text-left">
                  Online gateway not enabled — pay via UPI{info.upi_id ? ` (${info.upi_id})` : ''} &amp; admin approval
                </Badge>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {plans.length === 0 ? (
              <div className="col-span-full rounded-[14px] border border-line bg-card shadow-card">
                <EmptyState
                  icon={<CreditCard />}
                  title="No plans available"
                  sub="There are no subscription plans configured right now. Please check back later."
                />
              </div>
            ) : (
              plans.map((p) => {
                const price = Number(p.price || 0)
                const cur = active && p.id === (u.plan_id || 0)
                const pend = requests.some((r) => r.plan_id === p.id && r.status === 'Pending')
                const cats = Array.isArray(p.categories) ? p.categories : []
                const busy = busyPlan === p.id
                const anyBusy = busyPlan !== null
                return (
                  <div
                    key={p.id}
                    className={cn(
                      'flex min-w-0 flex-col gap-2 rounded-2xl border bg-card p-[18px] shadow-card',
                      cur ? 'border-teal/60 shadow-[0_8px_24px_rgba(13,148,136,.14)]' : 'border-line',
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[15px] font-extrabold text-ink">{p.name}</div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {cur ? (
                          <Badge variant="teal">Current Plan</Badge>
                        ) : pend ? (
                          <Badge variant="amber">Request Pending</Badge>
                        ) : null}
                      </div>
                    </div>

                    <div className="text-2xl font-extrabold text-teal-d">
                      {price > 0 ? `₹${price.toLocaleString('en-IN')}` : 'Free'}{' '}
                      <small className="text-[11.5px] font-semibold text-muted">/ {p.duration_days} days</small>
                    </div>

                    {cats.length > 0 && (
                      <div className="mt-0.5 flex flex-wrap gap-1.5">
                        {cats.map((c) => (
                          <TagChip key={c}>{c}</TagChip>
                        ))}
                      </div>
                    )}

                    <div className="text-xs leading-relaxed text-muted">{p.description || ''}</div>

                    <div className="mt-auto pt-2">
                      {price <= 0 ? (
                        <Button variant="teal" size="sm" disabled={anyBusy} onClick={() => void subFree(p.id)}>
                          {busy ? 'Activating…' : cur ? 'Extend Free Plan' : 'Activate Free Plan'}
                        </Button>
                      ) : (
                        <Button
                          variant={cur ? 'outline' : 'primary'}
                          size="sm"
                          disabled={anyBusy}
                          onClick={() => void subPay(p.id)}
                        >
                          {busy
                            ? 'Starting payment…'
                            : `${cur ? 'Renew / Extend' : 'Subscribe'} · Pay ₹${price.toLocaleString('en-IN')}`}
                        </Button>
                      )}
                    </div>
                  </div>
                )
              })
            )}
          </div>

          {requests.length > 0 && (
            <div className="mt-4 overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
                <h3 className="flex flex-wrap items-center gap-2 text-sm font-extrabold text-ink">
                  My Subscription Requests <span className="text-[11.5px] font-medium text-muted">{pendingCount} pending</span>
                </h3>
              </div>
              <div className="overflow-auto">
                <Table className="min-w-[680px]">
                  <THead>
                    <TR className="hover:bg-transparent">
                      <TH>#</TH>
                      <TH>PLAN</TH>
                      <TH>NOTE</TH>
                      <TH>STATUS</TH>
                      <TH>REQUESTED</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {requests.slice(0, 10).map((r) => (
                      <TR key={r.id}>
                        <TD>#{r.id}</TD>
                        <TD>{r.plan_name || '-'}</TD>
                        <TD>
                          <span className="text-[11.5px]">{r.note || '—'}</span>
                          {r.review_note && <div className="text-[11.5px] text-muted">Admin: {r.review_note}</div>}
                        </TD>
                        <TD>
                          <Badge variant={requestBadgeVariant(r.status)}>{r.status}</Badge>
                        </TD>
                        <TD className="whitespace-nowrap">{shortDT(r.created_at)}</TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </div>
            </div>
          )}

          {payments.length > 0 && (
            <div className="mt-4 overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
                <h3 className="text-sm font-extrabold text-ink">My Payments</h3>
              </div>
              <div className="overflow-auto">
                <Table className="min-w-[760px]">
                  <THead>
                    <TR className="hover:bg-transparent">
                      <TH>DATE</TH>
                      <TH>PLAN</TH>
                      <TH className="text-right">AMOUNT</TH>
                      <TH>GATEWAY</TH>
                      <TH>STATUS</TH>
                      <TH>PAYMENT / ORDER ID</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {payments.slice(0, 15).map((x) => (
                      <TR key={x.id}>
                        <TD className="whitespace-nowrap">{shortDT(x.created_at)}</TD>
                        <TD>{x.plan_name || '-'}</TD>
                        <TD className="text-right">{fmtMoney(x.amount)}</TD>
                        <TD>{x.gateway || '-'}</TD>
                        <TD>
                          <Badge variant={paymentBadgeVariant(x.status)}>{x.status}</Badge>
                        </TD>
                        <TD className="text-[11.5px] text-muted">{x.gateway_payment_id || x.gateway_order_id || '—'}</TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </div>
            </div>
          )}

          <div className="mt-3 text-[11.5px] leading-relaxed text-muted">
            All amounts in INR. Razorpay payments activate instantly after signature verification. UPI / manual payments
            activate after admin approval.{info.payment_note ? ` ${info.payment_note}` : ''}
          </div>
        </>
      )}

      <Modal
        open={!!manual}
        onClose={() => setManual(null)}
        size="lg"
        title={
          <>
            <CreditCard className="size-4 text-teal" />{' '}
            {manual && Number(manual.amount) > 0 ? 'Pay via UPI' : 'Activate plan'}
            {manual?.plan_name ? ` — ${manual.plan_name}` : ''}
          </>
        }
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setManual(null)} disabled={manualBusy}>
              Cancel
            </Button>
            <Button variant="teal" size="sm" onClick={() => void subManualRequest()} disabled={manualBusy}>
              {manualBusy ? 'Sending…' : 'I have paid — Notify Admin'}
            </Button>
          </>
        }
      >
        {manual && (() => {
          const upi = manual.upi_id || info.upi_id || ''
          return (
            <>
              <SoftBox className="mb-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-muted">Plan</span>
                  <b className="text-[13px] text-ink">{manual.plan_name}</b>
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <span className="text-xs text-muted">Amount</span>
                  <b className="text-[13px] text-ink">{fmtMoney(manual.amount)}</b>
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <span className="text-xs text-muted">UPI ID</span>
                  <b className="break-all font-mono text-[13px] text-ink">{upi || 'Not set — contact admin'}</b>
                </div>
              </SoftBox>

              <div className="text-xs leading-[1.7] text-muted">
                1. Pay <b className="text-ink2">{fmtMoney(manual.amount)}</b> to the UPI ID above and add your username{' '}
                <b className="text-ink2">@{u.username || 'username'}</b> in the payment remark.
                <br />
                2. Click the button below to notify the admin.
                <br />
                3. Your plan activates as soon as the admin verifies the payment and approves your request.
              </div>

              {manual.payment_note && (
                <div className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.8px] font-semibold leading-relaxed text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200">
                  {manual.payment_note}
                </div>
              )}
            </>
          )
        })()}
      </Modal>
    </>
  )
}

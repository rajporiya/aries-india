import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, CreditCard, Inbox, Plus, RefreshCw, Send, Settings, XCircle } from 'lucide-react'
import { api } from '@/lib/api'
import { cn, fmtMoney, PLAN_CATEGORIES, shortDT } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth'
import { confirmDialog, toast } from '@/stores/ui'
import { EmptyState, PageHeader } from '@/components/shared/PageHeader'
import { FormGrid, FormSectionTitle, SoftBox, StatMini, TagChip } from '@/components/shared/Primitives'
import { Badge, type BadgeVariant } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Field } from '@/components/ui/field'
import { Input, Textarea } from '@/components/ui/input'
import { Modal } from '@/components/ui/dialog'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'

function requestBadge(status: unknown): { variant: BadgeVariant; label: string } {
  const s = String(status || '')
  if (s === 'Pending') return { variant: 'amber', label: 'Pending' }
  if (s === 'Approved') return { variant: 'green', label: 'Approved' }
  if (s === 'Rejected') return { variant: 'red', label: 'Rejected' }
  return { variant: 'gray', label: s || '—' }
}

function paymentBadge(status: unknown): BadgeVariant {
  const s = String(status || '').toUpperCase()
  if (s === 'PAID') return 'green'
  if (s === 'FAILED') return 'red'
  return 'amber'
}

function planPrice(price: unknown): string {
  const n = Number(price || 0)
  return n > 0 ? `₹${n.toLocaleString('en-IN')}` : 'Free'
}

interface PlanFormState {
  name: string
  price: string
  duration_days: string
  description: string
  categories: string[]
}

const EMPTY_PLAN_FORM: PlanFormState = {
  name: '',
  price: '1999',
  duration_days: '30',
  description: '',
  categories: ['Scalping'],
}

interface PayFormState {
  razorpay_key_id: string
  razorpay_key_secret: string
  upi_id: string
  payment_note: string
  clear_razorpay: boolean
}

const EMPTY_PAY_FORM: PayFormState = {
  razorpay_key_id: '',
  razorpay_key_secret: '',
  upi_id: '',
  payment_note: '',
  clear_razorpay: false,
}

export function PlansPage() {
  const user = useAuthStore((s) => s.user)
  const role = user?.role || 'user'
  const isAdmin = role === 'admin' || role === 'superadmin'
  const isUser = role === 'user'

  const [plans, setPlans] = useState<any[]>([])
  const [requests, setRequests] = useState<any[]>([])
  const [payments, setPayments] = useState<any[]>([])
  const [paySummary, setPaySummary] = useState<any>({})
  const [payCfg, setPayCfg] = useState<any>({})
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [loadError, setLoadError] = useState('')

  const [requestPlan, setRequestPlan] = useState<any | null>(null)
  const [requestNote, setRequestNote] = useState('')
  const [sendingRequest, setSendingRequest] = useState(false)

  const [planOpen, setPlanOpen] = useState(false)
  const [planForm, setPlanForm] = useState<PlanFormState>(EMPTY_PLAN_FORM)
  const [savingPlan, setSavingPlan] = useState(false)

  const [payOpen, setPayOpen] = useState(false)
  const [payForm, setPayForm] = useState<PayFormState>(EMPTY_PAY_FORM)
  const [savingPay, setSavingPay] = useState(false)

  const load = useCallback(
    async (mode: 'initial' | 'manual' = 'manual') => {
      if (mode === 'initial') setLoading(true)
      else setRefreshing(true)
      try {
        const [d, rq, pay, pcfg] = await Promise.all([
          api('/plans'),
          api('/plan-requests').catch(() => ({ Data: [] })),
          isAdmin ? api('/payments').catch(() => ({ Data: [], summary: {} })) : Promise.resolve(null),
          isAdmin ? api('/payment/config').catch(() => ({})) : Promise.resolve(null),
        ])
        if (d && d.Status) {
          setPlans(Array.isArray(d.Data) ? d.Data : [])
          setRequests(Array.isArray(rq?.Data) ? rq.Data : [])
          if (isAdmin) {
            setPayments(Array.isArray(pay?.Data) ? pay.Data : [])
            setPaySummary(pay?.summary || {})
            setPayCfg(pcfg && typeof pcfg === 'object' ? pcfg : {})
          }
          setLoadError('')
        } else {
          setLoadError(d?.message || 'Unable to load plans.')
        }
      } catch {
        setLoadError('Unable to load plans.')
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [isAdmin],
  )

  useEffect(() => {
    void load('initial')
  }, [load])

  const pendingCount = requests.filter((r) => r.status === 'Pending').length
  const currentPlanId = Number(user?.plan_id || 0)
  const showRequests = isUser ? requests.length > 0 : true

  function openPlanRequest(plan: any) {
    setRequestNote('')
    setRequestPlan(plan)
  }

  async function submitPlanRequest() {
    if (!requestPlan) return
    setSendingRequest(true)
    try {
      const d = await api('/plan-request', 'POST', { plan_id: requestPlan.id, note: requestNote.trim() })
      if (d && d.Status) {
        toast(d.message || 'Plan request sent', 'success')
        setRequestPlan(null)
        await load('manual')
      } else {
        toast(d?.message || 'Failed', 'error')
      }
    } finally {
      setSendingRequest(false)
    }
  }

  function reviewPlanRequest(id: unknown, action: 'approve' | 'reject') {
    const label = action === 'approve' ? 'Approve' : 'Reject'
    confirmDialog(
      `${label} plan request?`,
      <>
        Are you sure you want to <b>{action}</b> this plan request? Approving immediately updates the client's plan, panel and service end
        date.
      </>,
      async () => {
        const d = await api('/plan-requests/review', 'PUT', { id, action })
        if (d && d.Status) {
          toast(d.message || 'Done', action === 'approve' ? 'success' : 'warn')
          await load('manual')
        } else {
          toast(d?.message || 'Failed', 'error')
        }
      },
      label,
    )
  }

  function openPlanModal() {
    setPlanForm({ ...EMPTY_PLAN_FORM, categories: ['Scalping'] })
    setPlanOpen(true)
  }

  function toggleCategory(cat: string) {
    setPlanForm((f) => ({
      ...f,
      categories: f.categories.includes(cat) ? f.categories.filter((c) => c !== cat) : [...f.categories, cat],
    }))
  }

  async function savePlan() {
    const name = planForm.name.trim()
    if (name.length < 2) {
      toast('Plan name must be at least 2 characters', 'error')
      return
    }
    setSavingPlan(true)
    try {
      const d = await api('/addnewplan', 'POST', {
        name,
        price: Number(planForm.price) || 0,
        duration_days: Number(planForm.duration_days) || 30,
        description: planForm.description.trim(),
        categories: planForm.categories.length ? planForm.categories : ['Scalping'],
      })
      if (d && d.Status) {
        toast(d.message || 'Plan created', 'success')
        setPlanOpen(false)
        await load('manual')
      } else {
        toast(d?.message || 'Failed', 'error')
      }
    } finally {
      setSavingPlan(false)
    }
  }

  function openPaymentSettings() {
    setPayForm({
      razorpay_key_id: payCfg.razorpay_key_id || '',
      razorpay_key_secret: '',
      upi_id: payCfg.upi_id || '',
      payment_note: payCfg.payment_note || '',
      clear_razorpay: false,
    })
    setPayOpen(true)
  }

  async function savePaymentSettings() {
    setSavingPay(true)
    try {
      const payload = {
        razorpay_key_id: payForm.razorpay_key_id.trim(),
        razorpay_key_secret: payForm.razorpay_key_secret.trim(),
        upi_id: payForm.upi_id.trim(),
        payment_note: payForm.payment_note.trim(),
        clear_razorpay: payForm.clear_razorpay ? '1' : '0',
      }
      const d = await api('/payment/config', 'PUT', payload)
      if (d && d.Status) {
        toast(d.message || 'Payment settings saved', 'success')
        setPayOpen(false)
        await load('manual')
      } else {
        toast(d?.message || 'Failed to save payment settings', 'error')
      }
    } finally {
      setSavingPay(false)
    }
  }

  const header = (
    <PageHeader
      title="Plans"
      crumb="Plans"
      sub="Subscription plans, pricing and strategy category access"
      actions={
        isAdmin ? (
          <>
            {refreshing && <RefreshCw className="size-3.5 animate-spin text-muted" />}
            <Button variant="outline" size="sm" onClick={openPaymentSettings}>
              <CreditCard className="size-3.5" /> Payment Settings
            </Button>
            <Button variant="primary" onClick={openPlanModal}>
              <Plus className="size-4" /> Add Plan
            </Button>
          </>
        ) : undefined
      }
    />
  )

  if (loading) {
    return (
      <>
        {header}
        <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">Loading plans…</div>
      </>
    )
  }

  if (loadError && plans.length === 0) {
    return (
      <>
        {header}
        <div className="rounded-[14px] border border-line bg-card p-10 text-center shadow-card">
          <div className="text-[13.5px] font-bold text-ink2">{loadError}</div>
          <div className="mt-1 text-xs text-muted">Could not load plans from the server.</div>
          <Button variant="teal" size="sm" className="mt-3" onClick={() => void load('initial')}>
            <RefreshCw className="size-3.5" /> Retry
          </Button>
        </div>
      </>
    )
  }

  return (
    <>
      {header}

      {loadError && (
        <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.5px] font-semibold text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200">
          {loadError} — showing the last loaded plans.
        </div>
      )}

      {plans.length ? (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
          {plans.map((p) => {
            const cur = isUser && Number(p.id) === currentPlanId
            const myReq = isUser ? requests.some((r) => Number(r.plan_id) === Number(p.id) && r.status === 'Pending') : false
            const cats: string[] = Array.isArray(p.categories) ? p.categories : []
            return (
              <div
                key={p.id}
                className={cn(
                  'flex min-w-0 flex-col gap-2 rounded-2xl border bg-card p-[18px] shadow-card',
                  cur ? 'border-teal/60 ring-1 ring-teal/20' : 'border-line',
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="text-[15px] font-extrabold text-ink">{p.name}</div>
                  {cur ? (
                    <Badge variant="teal">Current Plan</Badge>
                  ) : myReq ? (
                    <Badge variant="amber">Requested · Pending</Badge>
                  ) : null}
                </div>
                <div className="text-[24px] font-extrabold leading-tight text-teal-d">
                  {planPrice(p.price)} <small className="text-[11.5px] font-semibold text-muted">/ {p.duration_days ?? 30} days</small>
                </div>
                {cats.length > 0 && (
                  <div className="mt-0.5 flex flex-wrap gap-1.5">
                    {cats.map((c, idx) => (
                      <TagChip key={`${c}-${idx}`}>{c}</TagChip>
                    ))}
                  </div>
                )}
                <div className="min-h-[18px] whitespace-pre-line text-xs leading-relaxed text-muted">{p.description || ''}</div>
                {isUser &&
                  (cur ? (
                    <Button variant="teal" size="sm" className="mt-auto" disabled>
                      Active Plan
                    </Button>
                  ) : myReq ? (
                    <Button variant="outline" size="sm" className="mt-auto" disabled>
                      Awaiting admin approval
                    </Button>
                  ) : (
                    <Button variant="primary" size="sm" className="mt-auto" onClick={() => openPlanRequest(p)}>
                      Request This Plan
                    </Button>
                  ))}
              </div>
            )
          })}
        </div>
      ) : (
        <div className="rounded-[14px] border border-line bg-card shadow-card">
          <EmptyState
            icon={<CreditCard />}
            title="No plans available yet"
            sub={isAdmin ? 'Click Add Plan to create your first subscription plan.' : 'Plans published by the admin will appear here.'}
          />
        </div>
      )}

      {/* Admin: Payments & Subscriptions card */}
      {isAdmin && (
        <div className="mt-4 rounded-[14px] border border-line bg-card shadow-card">
          <div className="flex flex-wrap items-center gap-2.5 px-[18px] pb-1 pt-4">
            <h3 className="text-sm font-extrabold text-ink">Payments &amp; Subscriptions</h3>
            <span className="flex flex-wrap items-center gap-1.5 text-[11.5px] font-medium text-muted">
              Razorpay:{' '}
              {payCfg.razorpay_enabled ? (
                <Badge variant="green">Enabled</Badge>
              ) : (
                <Badge variant="amber">Not configured (manual UPI)</Badge>
              )}
              <span>· UPI: {payCfg.upi_id || 'not set'}</span>
            </span>
          </div>
          <div className="flex flex-wrap gap-2.5 px-[18px] pb-3 pt-2">
            <StatMini label="Total Collected" value={fmtMoney(paySummary.total_collected || 0)} />
            <StatMini label="Paid Payments" value={paySummary.paid_count || 0} />
            <StatMini label="Pending" value={paySummary.pending_count || 0} />
            <StatMini label="Failed" value={paySummary.failed_count || 0} />
          </div>
          {payments.length ? (
            <div className="overflow-auto border-t border-line">
              <Table className="min-w-[760px]">
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>DATE</TH>
                    <TH>USER</TH>
                    <TH>PLAN</TH>
                    <TH className="text-right">AMOUNT</TH>
                    <TH>GATEWAY</TH>
                    <TH>STATUS</TH>
                    <TH>PAYMENT / ORDER ID</TH>
                  </TR>
                </THead>
                <TBody>
                  {payments.slice(0, 50).map((x: any, i: number) => (
                    <TR key={x.id ?? i}>
                      <TD className="whitespace-nowrap">{shortDT(x.created_at)}</TD>
                      <TD>
                        <b className="text-ink">@{x.username}</b>
                      </TD>
                      <TD>{x.plan_name || '-'}</TD>
                      <TD className="whitespace-nowrap text-right font-semibold">{fmtMoney(x.amount)}</TD>
                      <TD>{x.gateway || '-'}</TD>
                      <TD>
                        <Badge variant={paymentBadge(x.status)}>{x.status || '—'}</Badge>
                      </TD>
                      <TD className="text-[11.5px] text-muted">{x.gateway_payment_id || x.gateway_order_id || '—'}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
          ) : (
            <EmptyState
              icon={<CreditCard />}
              title="No payments yet"
              sub="Online Razorpay payments and manual UPI requests will appear here."
            />
          )}
        </div>
      )}

      {/* Plan requests card */}
      {showRequests && (
        <div className="mt-4 rounded-[14px] border border-line bg-card shadow-card">
          <div className="flex flex-wrap items-center gap-2.5 px-[18px] pb-2 pt-4">
            <h3 className="text-sm font-extrabold text-ink">Plan Requests</h3>
            <span className="text-[11.5px] font-medium text-muted">
              {isAdmin ? `${pendingCount} pending approval` : role === 'subadmin' ? 'Your clients' : 'My requests'}
            </span>
          </div>
          {requests.length ? (
            <div className="overflow-auto border-t border-line">
              <Table className="min-w-[820px]">
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>#</TH>
                    <TH>USER</TH>
                    <TH>PLAN</TH>
                    <TH>NOTE</TH>
                    <TH>STATUS</TH>
                    <TH>REQUESTED</TH>
                    {isAdmin && <TH>ACTION</TH>}
                  </TR>
                </THead>
                <TBody>
                  {requests.map((r: any) => {
                    const st = requestBadge(r.status)
                    return (
                      <TR key={r.id}>
                        <TD>#{r.id}</TD>
                        <TD>
                          <b className="text-ink">@{r.username}</b>
                          {r.user_name && <div className="text-[11.5px] text-muted">{r.user_name}</div>}
                        </TD>
                        <TD>
                          {r.plan_name || '-'}
                          <div className="text-[11.5px] text-muted">
                            ₹{Number(r.plan_price || 0).toLocaleString('en-IN')} / {r.plan_duration ?? 30}d
                          </div>
                        </TD>
                        <TD className="text-[11.5px]">
                          {r.note || '—'}
                          {r.review_note && <div className="mt-0.5 text-muted">Admin: {r.review_note}</div>}
                        </TD>
                        <TD>
                          <Badge variant={st.variant}>{st.label}</Badge>
                        </TD>
                        <TD className="whitespace-nowrap">{shortDT(r.created_at)}</TD>
                        {isAdmin && (
                          <TD className="whitespace-nowrap">
                            {r.status === 'Pending' ? (
                              <div className="flex items-center gap-1.5">
                                <Button variant="teal" size="xs" onClick={() => reviewPlanRequest(r.id, 'approve')}>
                                  <CheckCircle2 className="size-3" /> Approve
                                </Button>
                                <Button variant="dangerSoft" size="xs" onClick={() => reviewPlanRequest(r.id, 'reject')}>
                                  <XCircle className="size-3" /> Reject
                                </Button>
                              </div>
                            ) : (
                              <span className="text-[11.5px] text-muted">Reviewed</span>
                            )}
                          </TD>
                        )}
                      </TR>
                    )
                  })}
                </TBody>
              </Table>
            </div>
          ) : (
            <EmptyState
              icon={<Inbox />}
              title="No plan requests yet"
              sub={
                isUser
                  ? 'Request a plan above — admin approval updates your plan automatically.'
                  : 'Requests from clients will appear here.'
              }
            />
          )}
        </div>
      )}

      {/* User: Request Plan modal */}
      <Modal
        open={!!requestPlan}
        onClose={() => {
          if (!sendingRequest) setRequestPlan(null)
        }}
        title={
          <>
            <Send className="size-4 text-teal" /> Request Plan — {requestPlan?.name || ''}
          </>
        }
        footer={
          <>
            <Button variant="outline" size="sm" disabled={sendingRequest} onClick={() => setRequestPlan(null)}>
              Cancel
            </Button>
            <Button variant="teal" size="sm" disabled={sendingRequest} onClick={() => void submitPlanRequest()}>
              {sendingRequest ? 'Sending…' : 'Send Request'}
            </Button>
          </>
        }
      >
        {requestPlan && (
          <>
            <SoftBox className="mb-3">
              <b className="text-ink">{requestPlan.name}</b> · {planPrice(requestPlan.price)} / {requestPlan.duration_days ?? 30} days
              <div className="mt-1 text-[11.5px] text-muted">
                Categories: {(Array.isArray(requestPlan.categories) ? requestPlan.categories : []).join(', ') || '—'}
              </div>
            </SoftBox>
            <Field label="Note for admin (optional)">
              <Textarea
                value={requestNote}
                onChange={(e) => setRequestNote(e.target.value)}
                placeholder="Anything you want the admin to know?"
              />
            </Field>
            <div className="mt-2 text-[11.5px] leading-relaxed text-muted">
              Your request goes to the admin. Once approved, your plan and service end date update automatically.
            </div>
          </>
        )}
      </Modal>

      {/* Admin: Add Plan modal */}
      <Modal
        open={planOpen}
        onClose={() => {
          if (!savingPlan) setPlanOpen(false)
        }}
        size="lg"
        title={
          <>
            <Plus className="size-4 text-teal" /> Add Plan
          </>
        }
        footer={
          <>
            <Button variant="outline" size="sm" disabled={savingPlan} onClick={() => setPlanOpen(false)}>
              Cancel
            </Button>
            <Button variant="teal" size="sm" disabled={savingPlan} onClick={() => void savePlan()}>
              {savingPlan ? 'Creating…' : 'Create Plan'}
            </Button>
          </>
        }
      >
        <FormGrid>
          <Field label="Plan Name" required>
            <Input
              value={planForm.name}
              onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })}
              placeholder="e.g. Pro Plan"
            />
          </Field>
          <Field label="Price (₹)">
            <Input
              type="number"
              min={0}
              value={planForm.price}
              onChange={(e) => setPlanForm({ ...planForm, price: e.target.value })}
            />
          </Field>
          <Field label="Duration (days)">
            <Input
              type="number"
              min={1}
              value={planForm.duration_days}
              onChange={(e) => setPlanForm({ ...planForm, duration_days: e.target.value })}
            />
          </Field>
          <Field label="Description">
            <Input
              value={planForm.description}
              onChange={(e) => setPlanForm({ ...planForm, description: e.target.value })}
              placeholder="Short description"
            />
          </Field>
          <FormSectionTitle>Strategy Categories Included</FormSectionTitle>
          <div className="col-span-full flex flex-wrap gap-2">
            {PLAN_CATEGORIES.map((c) => {
              const checked = planForm.categories.includes(c)
              return (
                <label
                  key={c}
                  className={cn(
                    'inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors',
                    checked ? 'border-teal/45 bg-teal/10 text-teal-d' : 'border-line bg-soft text-ink2 hover:border-teal/30',
                  )}
                >
                  <Checkbox checked={checked} onCheckedChange={() => toggleCategory(c)} />
                  {c}
                </label>
              )
            })}
          </div>
        </FormGrid>
      </Modal>

      {/* Admin: Payment Settings modal */}
      <Modal
        open={payOpen}
        onClose={() => {
          if (!savingPay) setPayOpen(false)
        }}
        size="lg"
        title={
          <>
            <Settings className="size-4 text-teal" /> Payment Settings — Subscriptions
          </>
        }
        footer={
          <>
            <Button variant="outline" size="sm" disabled={savingPay} onClick={() => setPayOpen(false)}>
              Cancel
            </Button>
            <Button variant="teal" size="sm" disabled={savingPay} onClick={() => void savePaymentSettings()}>
              {savingPay ? 'Saving…' : 'Save Payment Settings'}
            </Button>
          </>
        }
      >
        <div className="mb-2.5 text-[11.5px] leading-relaxed text-muted">
          Enable online payments with Razorpay (test or live keys) for instant subscription activation — or leave Razorpay empty to use
          manual UPI requests that you approve on this Plans page.
        </div>
        <FormGrid>
          <Field label="Razorpay Key ID">
            <Input
              value={payForm.razorpay_key_id}
              onChange={(e) => setPayForm({ ...payForm, razorpay_key_id: e.target.value })}
              placeholder="rzp_test_... or rzp_live_..."
              autoComplete="off"
            />
          </Field>
          <Field label="Razorpay Key Secret">
            <Input
              type="password"
              value={payForm.razorpay_key_secret}
              onChange={(e) => setPayForm({ ...payForm, razorpay_key_secret: e.target.value })}
              autoComplete="off"
              placeholder={
                payCfg.razorpay_secret_set
                  ? `Saved (${payCfg.razorpay_secret_masked || '••••'}) — leave blank to keep`
                  : 'Paste Key Secret'
              }
            />
          </Field>
          <Field label="UPI ID (manual payments)">
            <Input
              value={payForm.upi_id}
              onChange={(e) => setPayForm({ ...payForm, upi_id: e.target.value })}
              placeholder="yourname@upi"
            />
          </Field>
          <Field label="Payment Note / Instructions">
            <Input
              value={payForm.payment_note}
              onChange={(e) => setPayForm({ ...payForm, payment_note: e.target.value })}
              placeholder="e.g. Pay & send screenshot on WhatsApp to activate"
            />
          </Field>
        </FormGrid>
        <label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-line bg-soft px-2.5 py-1.5 text-xs font-medium text-ink2">
          <Checkbox
            checked={payForm.clear_razorpay}
            onCheckedChange={(v) => setPayForm({ ...payForm, clear_razorpay: v === true })}
          />
          Disable Razorpay (use UPI / manual activation only)
        </label>
      </Modal>
    </>
  )
}

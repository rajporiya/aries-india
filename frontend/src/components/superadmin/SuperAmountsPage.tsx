import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from '@tanstack/react-router'
import { BarChart3, CreditCard, Gift, ThumbsDown, ThumbsUp } from 'lucide-react'
import { api } from '@/lib/api'
import { badgeToneForStatus, fmtMoney, shortDT } from '@/lib/utils'
import { toast } from '@/stores/ui'
import { PageHeader } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid } from '@/components/shared/Primitives'
import { FlowBars } from '@/components/shared/Charts'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle, CardSub } from '@/components/ui/card'
import { Field } from '@/components/ui/field'
import { Textarea } from '@/components/ui/input'
import { Modal } from '@/components/ui/dialog'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { EmptyRow, LoadingCard, NUM_TD, NUM_TH, TableCard } from './shared'

export function SuperAmountsPage() {
  const [data, setData] = useState<any>(null)
  const [trq, setTrq] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [rejectId, setRejectId] = useState<number | null>(null)
  const [rejectNote, setRejectNote] = useState('')
  const [reviewing, setReviewing] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    const [d, t] = await Promise.all([
      api('/superadmin/amounts'),
      api('/account/transaction-requests/all').catch(() => null),
    ])
    setData(d && d.Status ? d : null)
    const list = t && t.Status && Array.isArray(t.Data) ? t.Data : Array.isArray(t?.Data) ? t.Data : []
    setTrq(list)
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function reviewTx(id: number, status: 'Approved' | 'Rejected', reviewNote = ''): Promise<boolean> {
    const d = await api('/transaction-requests/review', 'PUT', { id, status, review_note: reviewNote })
    if (d && d.Status) {
      toast(d.message || 'Request updated', 'success')
      await load()
      return true
    }
    toast((d && d.message) || 'Failed to review request', 'error')
    return false
  }

  async function submitReject(e: FormEvent) {
    e.preventDefault()
    if (rejectId == null || reviewing) return
    setReviewing(true)
    const ok = await reviewTx(rejectId, 'Rejected', rejectNote)
    setReviewing(false)
    if (ok) {
      setRejectId(null)
      setRejectNote('')
    }
  }

  if (!data) {
    return (
      <>
        <PageHeader title="All Amount Details" crumb="All Amount Details" />
        <LoadingCard text={loading ? 'Loading amount details…' : 'Unable to load amount details.'} />
      </>
    )
  }

  const s = data.summary || {}
  const payments: any[] = data.payments || []
  const planRequests: any[] = data.plan_requests || []
  const walletTx: any[] = data.wallet_transactions || []
  const plans: any[] = data.plans || []
  const offers: any[] = data.offers || []
  const planName = (planId: unknown) => plans.find((p) => p.id === planId)?.name || `Plan #${planId}`
  const pendingTrq = trq.filter((r) => r.status === 'Pending').length

  return (
    <>
      <PageHeader
        title="All Amount Details"
        crumb="All Amount Details"
        sub="Every payment, plan request and wallet movement across all admins, subadmins and reseller clients"
        actions={
          <Button asChild variant="outline" size="sm">
            <Link to="/admin/analytics">
              <BarChart3 className="size-3.5" /> Revenue Analytics
            </Link>
          </Button>
        }
      />

      <KpiGrid>
        <KpiCard
          tone="green"
          label="Collected Payments"
          value={fmtMoney(s.collected)}
          sub={`${s.paid_count || 0} paid transactions`}
        />
        <KpiCard
          tone="teal"
          label="Booked Revenue"
          value={fmtMoney(s.booked_revenue)}
          sub="Active subscriptions (plan value)"
        />
        <KpiCard
          tone="blue"
          label="Wallet Net"
          value={fmtMoney(s.wallet_net)}
          sub={`Credit ${fmtMoney(s.wallet_credit)} · Debit ${fmtMoney(s.wallet_debit)}`}
        />
        <KpiCard
          tone="amber"
          label="Pending"
          value={s.pending_requests || 0}
          sub={`Plan requests · ${s.pending_payments || 0} pending payments · ${s.failed_payments || 0} failed`}
        />
      </KpiGrid>

      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>
              Monthly Collected Revenue <CardSub>Gateway/UPI payments marked PAID</CardSub>
            </CardTitle>
          </CardHeader>
          <FlowBars
            items={(data.monthly_collected || []).map((m: any) => ({ month: m.month, amount: m.amount }))}
            labelKey="month"
            valueKey="amount"
          />
          <div className="mt-2 text-[11.5px] leading-relaxed text-muted">
            No payment rows yet? Revenue also appears as <b className="text-ink2">Booked Revenue</b> from active client
            plans. Razorpay/UPI payments are recorded automatically once configured in Plans → Payment Settings.
          </div>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>
              Admin Offers Snapshot <CardSub>{s.offers_active || 0} active</CardSub>
            </CardTitle>
          </CardHeader>
          <div className="overflow-auto">
            <Table>
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>CODE</TH>
                  <TH>OFFER</TH>
                  <TH className={NUM_TH}>DISCOUNT</TH>
                  <TH>VALID TILL</TH>
                  <TH>STATUS</TH>
                </TR>
              </THead>
              <TBody>
                {offers.map((o, i) => (
                  <TR key={`${o.id}-${i}`}>
                    <TD className="font-mono">
                      <b>{o.code}</b>
                    </TD>
                    <TD>{o.title}</TD>
                    <TD className={NUM_TD}>{Number(o.discount_pct)}%</TD>
                    <TD>{o.valid_till || '—'}</TD>
                    <TD>
                      <Badge variant={badgeToneForStatus(o.computed_status || o.status)}>
                        {o.computed_status || o.status}
                      </Badge>
                    </TD>
                  </TR>
                ))}
                {offers.length === 0 && <EmptyRow colSpan={5} title="No admin offers" />}
              </TBody>
            </Table>
          </div>
          <div className="mt-2">
            <Link to="/superadmin/offers" className="text-[11.5px] font-semibold text-cyan hover:underline">
              Manage Admin Offers →
            </Link>
          </div>
        </Card>
      </div>

      <TableCard
        className="mb-4"
        title="Payments"
        right={`${payments.length} records`}
      >
        {payments.length ? (
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>#</TH>
                <TH>USER</TH>
                <TH>PLAN</TH>
                <TH className={NUM_TH}>AMOUNT</TH>
                <TH>GATEWAY</TH>
                <TH>ORDER ID</TH>
                <TH>PAYMENT ID</TH>
                <TH>STATUS</TH>
                <TH>TIME</TH>
              </TR>
            </THead>
            <TBody>
              {payments.map((p, i) => (
                <TR key={`${p.id}-${i}`}>
                  <TD>#{p.id}</TD>
                  <TD>
                    <b>@{p.username}</b>
                  </TD>
                  <TD>{p.plan_name || '—'}</TD>
                  <TD className={NUM_TD}>{fmtMoney(p.amount)}</TD>
                  <TD>
                    <Badge variant="gray">{p.gateway || '—'}</Badge>
                  </TD>
                  <TD className="font-mono text-[11px]">{p.gateway_order_id || '—'}</TD>
                  <TD className="font-mono text-[11px]">{p.gateway_payment_id || '—'}</TD>
                  <TD>
                    <Badge variant={badgeToneForStatus(p.status)}>{p.status}</Badge>
                  </TD>
                  <TD className="whitespace-nowrap text-[11.5px] text-muted">{shortDT(p.created_at)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        ) : (
          <div className="px-4 py-9 text-center text-muted">
            <div className="mb-1.5 flex justify-center opacity-50 [&_svg]:size-7">
              <CreditCard />
            </div>
            <div className="text-[13.5px] font-bold text-ink2">No payments recorded yet</div>
            <div className="mt-0.5 text-xs">Payments appear here after Razorpay checkout or admin-marked plan payments.</div>
          </div>
        )}
      </TableCard>

      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <TableCard title="Plan Requests" right={`${planRequests.length} requests`} bodyClassName="max-h-[360px] overflow-auto">
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>#</TH>
                <TH>USER</TH>
                <TH>PLAN</TH>
                <TH>STATUS</TH>
                <TH>NOTE</TH>
                <TH>REVIEW</TH>
                <TH>TIME</TH>
              </TR>
            </THead>
            <TBody>
              {planRequests.map((r, i) => (
                <TR key={`${r.id}-${i}`}>
                  <TD>#{r.id}</TD>
                  <TD>
                    <b>@{r.username}</b>
                  </TD>
                  <TD>{planName(r.plan_id)}</TD>
                  <TD>
                    <Badge variant={badgeToneForStatus(r.status)}>{r.status}</Badge>
                  </TD>
                  <TD className="text-[11.5px]">{r.note || '—'}</TD>
                  <TD className="text-[11.5px]">{r.review_note || '—'}</TD>
                  <TD className="whitespace-nowrap text-[11.5px] text-muted">{shortDT(r.created_at)}</TD>
                </TR>
              ))}
              {planRequests.length === 0 && <EmptyRow colSpan={7} title="No plan requests" />}
            </TBody>
          </Table>
        </TableCard>

        <TableCard
          title="Wallet Transactions"
          right={`latest ${Math.min(80, walletTx.length)}`}
          bodyClassName="max-h-[360px] overflow-auto"
        >
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>#</TH>
                <TH>TIME</TH>
                <TH>USER</TH>
                <TH className={NUM_TH}>AMOUNT</TH>
                <TH>NOTE</TH>
              </TR>
            </THead>
            <TBody>
              {walletTx.slice(0, 80).map((w, i) => (
                <TR key={`${w.id}-${i}`}>
                  <TD>#{w.id}</TD>
                  <TD className="whitespace-nowrap text-[11.5px] text-muted">{shortDT(w.created_at)}</TD>
                  <TD>
                    <b>@{w.username}</b>
                    <div className="text-[11.5px] text-muted">{w.user_role || w.user_name || ''}</div>
                  </TD>
                  <TD className={`${NUM_TD} font-semibold ${Number(w.amount) >= 0 ? 'text-green' : 'text-red'}`}>
                    {Number(w.amount) >= 0 ? '+' : ''}
                    {fmtMoney(w.amount)}
                  </TD>
                  <TD className="text-[11.5px]">{w.note || ''}</TD>
                </TR>
              ))}
              {walletTx.length === 0 && <EmptyRow colSpan={5} title="No wallet transactions" />}
            </TBody>
          </Table>
        </TableCard>
      </div>

      <TableCard
        title="Client Transaction Requests"
        right={`${pendingTrq} pending of ${trq.length}`}
      >
        {trq.length ? (
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>#</TH>
                <TH>DATE</TH>
                <TH>CLIENT</TH>
                <TH>TYPE</TH>
                <TH className={NUM_TH}>AMOUNT</TH>
                <TH>NOTE</TH>
                <TH>STATUS</TH>
                <TH>ACTION</TH>
              </TR>
            </THead>
            <TBody>
              {trq.map((r, i) => (
                <TR key={`${r.id}-${i}`}>
                  <TD>#{r.id}</TD>
                  <TD className="whitespace-nowrap text-[11.5px]">{shortDT(r.created_at)}</TD>
                  <TD>
                    <b>@{r.username}</b>
                    <div className="text-[11.5px] text-muted">{r.user_name || ''}</div>
                  </TD>
                  <TD>
                    <Badge variant="gray">{r.request_type}</Badge>
                  </TD>
                  <TD className={NUM_TD}>{r.amount ? fmtMoney(r.amount) : '—'}</TD>
                  <TD className="text-[11.5px]">{r.note || '—'}</TD>
                  <TD>
                    <Badge variant={badgeToneForStatus(r.status)}>{r.status}</Badge>
                    <div className="text-[11.5px] text-muted">{r.review_note || ''}</div>
                  </TD>
                  <TD className="whitespace-nowrap">
                    {r.status === 'Pending' ? (
                      <div className="flex items-center gap-1.5">
                        <Button variant="teal" size="xs" onClick={() => void reviewTx(r.id, 'Approved')}>
                          <ThumbsUp className="size-3" /> Approve
                        </Button>
                        <Button
                          variant="dangerSoft"
                          size="xs"
                          onClick={() => {
                            setRejectNote('')
                            setRejectId(r.id)
                          }}
                        >
                          <ThumbsDown className="size-3" /> Reject
                        </Button>
                      </div>
                    ) : (
                      <span className="text-[11.5px] text-muted">—</span>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        ) : (
          <div className="px-4 py-9 text-center text-muted">
            <div className="mb-1.5 flex justify-center opacity-50 [&_svg]:size-7">
              <Gift />
            </div>
            <div className="text-[13.5px] font-bold text-ink2">No client transaction requests</div>
          </div>
        )}
      </TableCard>

      {rejectId != null && (
        <Modal
          open
          onClose={() => {
            if (!reviewing) setRejectId(null)
          }}
          size="md"
          title={
            <>
              <ThumbsDown className="size-4 text-red" /> Reject Transaction Request #{rejectId}
            </>
          }
          footer={
            <>
              <Button variant="outline" size="sm" onClick={() => setRejectId(null)} disabled={reviewing}>
                Cancel
              </Button>
              <Button type="submit" form="sa-reject-form" variant="dangerSoft" size="sm" disabled={reviewing}>
                Reject Request
              </Button>
            </>
          }
        >
          <form id="sa-reject-form" onSubmit={submitReject}>
            <Field label="Reason for rejection (optional):" htmlFor="sa-reject-note">
              <Textarea
                id="sa-reject-note"
                value={rejectNote}
                onChange={(e) => setRejectNote(e.target.value)}
                placeholder="e.g. Payment reference not found"
                rows={3}
              />
            </Field>
          </form>
        </Modal>
      )}
    </>
  )
}

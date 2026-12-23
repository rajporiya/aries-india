import { useEffect, useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { CreditCard, History, Printer, Wallet } from 'lucide-react'
import { api } from '@/lib/api'
import { badgeToneForStatus, fmtMoney, shortDT } from '@/lib/utils'
import { toast } from '@/stores/ui'
import { PageHeader, EmptyState } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid, TagChip } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <TR className="hover:bg-transparent">
      <TD className="w-[36%] text-muted">{label}</TD>
      <TD>{children}</TD>
    </TR>
  )
}

function statusBadge(status: unknown, label?: ReactNode) {
  return <Badge variant={badgeToneForStatus(status)}>{label ?? (status ? String(status) : '—')}</Badge>
}

export function ServiceReportPage() {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    void (async () => {
      const d = await api('/account/service-report')
      if (cancelled) return
      if (d && d.Status) {
        setData(d)
        setErrorMsg('')
      } else {
        const msg = d?.message || 'Unable to load service report'
        setErrorMsg(msg)
        toast(msg, 'error')
      }
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const header = (
    <PageHeader
      title="Service Report"
      sub="Your subscription service record — plan, validity, usage, payments, requests and service timeline"
      actions={
        <>
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="size-3.5" /> Print / Save PDF
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/user/subscribe">
              <CreditCard className="size-3.5" /> Subscription
            </Link>
          </Button>
        </>
      }
    />
  )

  if (!data) {
    return (
      <>
        {header}
        <div className="rounded-[14px] border border-line bg-card p-10 text-center shadow-card">
          {loading ? (
            <div className="text-xs text-muted">Loading service report…</div>
          ) : (
            <>
              <div className="text-[13px] font-bold text-ink2">{errorMsg || 'Unable to load service report.'}</div>
              <Button variant="teal" size="sm" className="mt-3" onClick={() => setReloadKey((k) => k + 1)}>
                Retry
              </Button>
            </>
          )}
        </div>
      </>
    )
  }

  const s = data.Data || {}
  const payments: any[] = Array.isArray(data.payments) ? data.payments : []
  const planRequests: any[] = Array.isArray(data.plan_requests) ? data.plan_requests : []
  const timeline: any[] = Array.isArray(data.timeline) ? data.timeline : []
  const planCategories: string[] = Array.isArray(s.plan_category) ? s.plan_category : []
  const daysLeft = Number(s.days_left || 0)

  return (
    <>
      {header}

      <KpiGrid>
        <KpiCard
          label="Current Plan"
          tone="blue"
          value={<span className="text-[16px]">{s.plan_name || '—'}</span>}
          sub={`${fmtMoney(s.plan_price)} · ${s.plan_days || 0} days`}
        />
        <KpiCard
          label="Service Validity"
          tone={s.status === 'active' ? 'green' : 'red'}
          value={<span className="text-[16px]">{s.service_end || '—'}</span>}
          sub={
            <>
              {daysLeft < 0 ? `Expired ${Math.abs(daysLeft)} day(s) ago` : `${daysLeft} day(s) left`} · {s.status || '—'}
            </>
          }
        />
        <KpiCard
          label="Strategies"
          tone="teal"
          value={`${s.active_scripts || 0} / ${s.allotted_scripts || 0}`}
          sub="Active / allotted scripts"
        />
        <KpiCard
          label="Trading Activity"
          tone="amber"
          value={Number(s.trades_count || 0).toLocaleString('en-IN')}
          sub={`Trades · P&L ${fmtMoney(s.trades_pnl || 0)}`}
        />
      </KpiGrid>

      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <h3 className="mb-2.5 text-sm font-extrabold text-ink">Service Details</h3>
          <div className="overflow-auto">
            <Table className="min-w-0">
              <TBody>
                <InfoRow label="Client">
                  <b>{s.name || ''}</b> <span className="text-[11.5px] text-muted">@{s.username}</span>
                </InfoRow>
                <InfoRow label="Email / Phone">
                  {s.email || '—'} · {s.phone || '—'}
                </InfoRow>
                <InfoRow label="Plan">
                  <b>{s.plan_name || '—'}</b> ({fmtMoney(s.plan_price)} / {s.plan_days || 0} days)
                </InfoRow>
                <InfoRow label="Plan Categories">
                  {planCategories.length ? (
                    <span className="inline-flex flex-wrap gap-1.5">
                      {planCategories.map((c) => (
                        <TagChip key={c}>{c}</TagChip>
                      ))}
                    </span>
                  ) : (
                    '—'
                  )}
                </InfoRow>
                <InfoRow label="Account Type">
                  <Badge variant="gray">{s.account_type || '—'}</Badge>
                </InfoRow>
                <InfoRow label="Account Created">{shortDT(s.created_at)}</InfoRow>
                <InfoRow label="Service End">
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    {s.service_end || '—'} {statusBadge(s.status)}
                  </span>
                </InfoRow>
                <InfoRow label="Wallet Balance">{fmtMoney(s.wallet)}</InfoRow>
                <InfoRow label="Live Trading">
                  {s.live_trading ? <Badge variant="green">ON</Badge> : <Badge variant="gray">OFF</Badge>}
                </InfoRow>
                <InfoRow label="Usage">
                  {s.orders_count || 0} orders · {s.login_count || 0} logins
                </InfoRow>
              </TBody>
            </Table>
          </div>
        </Card>

        <Card className="overflow-hidden p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
            <b className="text-[12.5px] text-ink">Service Timeline</b>
            <span className="text-[11.5px] text-muted">latest {Math.min(40, timeline.length)} events</span>
          </div>
          {timeline.length ? (
            <div className="max-h-[420px] overflow-auto">
              <Table>
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>DATE</TH>
                    <TH>TYPE</TH>
                    <TH>EVENT</TH>
                    <TH>STATUS</TH>
                  </TR>
                </THead>
                <TBody>
                  {timeline.map((t: any, i: number) => (
                    <TR key={`${t.date || ''}-${t.type || ''}-${i}`}>
                      <TD className="whitespace-nowrap text-[11.5px]">{shortDT(t.date)}</TD>
                      <TD>
                        <Badge variant="gray">{t.type || '—'}</Badge>
                      </TD>
                      <TD>
                        <b>{t.title || '—'}</b>
                        <div className="text-[11.5px] text-muted">{t.detail || ''}</div>
                      </TD>
                      <TD>{statusBadge(t.status)}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
          ) : (
            <EmptyState icon={<History />} title="No timeline events yet" />
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="overflow-hidden p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
            <b className="text-[12.5px] text-ink">Payments</b>
            <span className="text-[11.5px] text-muted">{payments.length} records</span>
          </div>
          {payments.length ? (
            <div className="overflow-auto">
              <Table className="min-w-[720px]">
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>#</TH>
                    <TH>DATE</TH>
                    <TH>PLAN</TH>
                    <TH className="text-right">AMOUNT</TH>
                    <TH>GATEWAY</TH>
                    <TH>REFERENCE</TH>
                    <TH>STATUS</TH>
                  </TR>
                </THead>
                <TBody>
                  {payments.map((p: any) => (
                    <TR key={p.id}>
                      <TD>#{p.id}</TD>
                      <TD className="whitespace-nowrap text-[11.5px]">{shortDT(p.created_at)}</TD>
                      <TD>{p.plan_name || '—'}</TD>
                      <TD className="text-right">{fmtMoney(p.amount)}</TD>
                      <TD>
                        <Badge variant="gray">{p.gateway || '—'}</Badge>
                      </TD>
                      <TD className="font-mono text-[11.5px]">
                        {p.gateway_payment_id || p.gateway_order_id || '—'}
                      </TD>
                      <TD>{statusBadge(p.status)}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
          ) : (
            <EmptyState icon={<CreditCard />} title="No payments yet" />
          )}
        </Card>

        <Card className="overflow-hidden p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
            <b className="text-[12.5px] text-ink">Plan Requests</b>
            <span className="text-[11.5px] text-muted">{planRequests.length} records</span>
          </div>
          {planRequests.length ? (
            <div className="overflow-auto">
              <Table className="min-w-[560px]">
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>#</TH>
                    <TH>DATE</TH>
                    <TH>NOTE</TH>
                    <TH>STATUS</TH>
                    <TH>REVIEW</TH>
                  </TR>
                </THead>
                <TBody>
                  {planRequests.map((p: any) => (
                    <TR key={p.id}>
                      <TD>#{p.id}</TD>
                      <TD className="whitespace-nowrap text-[11.5px]">{shortDT(p.created_at)}</TD>
                      <TD>{p.note || '—'}</TD>
                      <TD>{statusBadge(p.status)}</TD>
                      <TD className="text-[11.5px] text-muted">{p.review_note || '—'}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
          ) : (
            <EmptyState icon={<Wallet />} title="No plan requests" />
          )}
        </Card>
      </div>
    </>
  )
}

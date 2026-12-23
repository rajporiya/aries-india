import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowLeftRight, ArrowRight, CreditCard, Minus, Plus, Wallet } from 'lucide-react'
import { api } from '@/lib/api'
import { badgeToneForStatus, cn, fmtMoney, pnlCls, shortDT } from '@/lib/utils'
import { toast } from '@/stores/ui'
import { PageHeader, EmptyState } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { TxRequestModal, type TxRequestType } from './TransactionRequestsPage'

export function MyFundsPage() {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [modal, setModal] = useState<TxRequestType | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    void (async () => {
      const d = await api('/account/funds')
      if (cancelled) return
      if (d && d.Status) {
        setData(d)
        setErrorMsg('')
      } else {
        const msg = d?.message || 'Unable to load funds'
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
      title="My Funds"
      sub="Wallet balance, deposits, withdrawals, trading P&L and fund requests"
      actions={
        <>
          <Button variant="teal" size="sm" onClick={() => setModal('Deposit')}>
            <Plus className="size-3.5" /> Add Funds
          </Button>
          <Button variant="outline" size="sm" onClick={() => setModal('Withdraw')}>
            <Minus className="size-3.5" /> Withdraw
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/user/transaction-requests">
              Transaction Requests <ArrowRight className="size-3.5" />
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
            <div className="text-xs text-muted">Loading funds…</div>
          ) : (
            <>
              <div className="text-[13px] font-bold text-ink2">{errorMsg || 'Unable to load funds.'}</div>
              <Button variant="teal" size="sm" className="mt-3" onClick={() => setReloadKey((k) => k + 1)}>
                Retry
              </Button>
            </>
          )}
        </div>
      </>
    )
  }

  const s = data.summary || {}
  const txns: any[] = Array.isArray(data.transactions) ? data.transactions : []
  const reqs: any[] = Array.isArray(data.requests) ? data.requests : []

  return (
    <>
      {header}

      <KpiGrid>
        <KpiCard
          label="Wallet Balance"
          tone="teal"
          value={fmtMoney(data.wallet || 0)}
          sub="Available for withdrawals & plans"
        />
        <KpiCard
          label="Total Deposits"
          tone="green"
          value={fmtMoney(s.total_deposits || 0)}
          sub="Wallet credits"
        />
        <KpiCard
          label="Total Withdrawals"
          tone="blue"
          value={fmtMoney(s.total_withdrawals || 0)}
          sub="Wallet debits"
        />
        <KpiCard
          label="Trading P&L"
          tone={Number(s.trades_pnl || 0) >= 0 ? 'green' : 'red'}
          value={fmtMoney(s.trades_pnl || 0)}
          sub={`${Number(s.trades_count || 0).toLocaleString('en-IN')} trades`}
        />
      </KpiGrid>

      <Card className="mb-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <b className="text-[13px] text-ink">Fund Actions</b>
            <div className="text-[11.5px] text-muted">
              Submit deposit, withdrawal or plan-upgrade requests for Admin/SuperAdmin approval. Pending:{' '}
              <b className="text-ink2">{s.pending_requests || 0}</b>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="teal" size="sm" onClick={() => setModal('Deposit')}>
              <Plus className="size-3.5" /> Add Funds Request
            </Button>
            <Button variant="outline" size="sm" onClick={() => setModal('Withdraw')}>
              <Minus className="size-3.5" /> Withdraw Request
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/user/subscribe">
                <CreditCard className="size-3.5" /> Upgrade Plan
              </Link>
            </Button>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="overflow-hidden p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
            <b className="text-[12.5px] text-ink">Wallet Transactions</b>
            <span className="text-[11.5px] text-muted">{Math.min(100, txns.length)} latest</span>
          </div>
          {txns.length ? (
            <div className="max-h-[440px] overflow-auto">
              <Table className="min-w-[420px]">
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>DATE</TH>
                    <TH>DESCRIPTION</TH>
                    <TH className="text-right">AMOUNT</TH>
                  </TR>
                </THead>
                <TBody>
                  {txns.map((t: any, i: number) => (
                    <TR key={t.id ?? i}>
                      <TD className="whitespace-nowrap text-[11.5px]">{shortDT(t.created_at)}</TD>
                      <TD>{t.note || '—'}</TD>
                      <TD className={cn('text-right font-bold', pnlCls(t.amount))}>
                        {Number(t.amount) >= 0 ? '+' : ''}
                        {fmtMoney(t.amount)}
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
          ) : (
            <EmptyState icon={<Wallet />} title="No wallet transactions yet" />
          )}
        </Card>

        <Card className="overflow-hidden p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
            <b className="text-[12.5px] text-ink">Fund Requests</b>
            <span className="text-[11.5px] text-muted">{reqs.length} recent</span>
          </div>
          {reqs.length ? (
            <div className="max-h-[440px] overflow-auto">
              <Table className="min-w-[620px]">
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>#</TH>
                    <TH>DATE</TH>
                    <TH>TYPE</TH>
                    <TH className="text-right">AMOUNT</TH>
                    <TH>STATUS</TH>
                    <TH>NOTE</TH>
                  </TR>
                </THead>
                <TBody>
                  {reqs.map((r: any) => (
                    <TR key={r.id}>
                      <TD>#{r.id}</TD>
                      <TD className="whitespace-nowrap text-[11.5px]">{shortDT(r.created_at)}</TD>
                      <TD>
                        <Badge variant="gray">{r.request_type}</Badge>
                      </TD>
                      <TD className="text-right">{r.amount ? fmtMoney(r.amount) : '—'}</TD>
                      <TD>
                        <Badge variant={badgeToneForStatus(r.status)}>{r.status}</Badge>
                      </TD>
                      <TD className="text-[11.5px] text-muted">{r.review_note || r.note || ''}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
          ) : (
            <EmptyState icon={<ArrowLeftRight />} title="No fund requests yet" />
          )}
        </Card>
      </div>

      <TxRequestModal
        open={modal !== null}
        initialType={modal || 'Deposit'}
        onClose={() => setModal(null)}
        onDone={() => setReloadKey((k) => k + 1)}
      />
    </>
  )
}

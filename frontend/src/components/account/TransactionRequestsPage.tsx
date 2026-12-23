import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowLeftRight, Minus, Plus, Wallet } from 'lucide-react'
import { api } from '@/lib/api'
import { badgeToneForStatus, fmtMoney, pnlCls, shortDT } from '@/lib/utils'
import { toast } from '@/stores/ui'
import { PageHeader, EmptyState } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Modal } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect } from '@/components/ui/input'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'

export type TxRequestType = 'Deposit' | 'Withdraw' | 'Plan Upgrade' | 'Other'
const TX_TYPES: TxRequestType[] = ['Deposit', 'Withdraw', 'Plan Upgrade', 'Other']

/**
 * Deposit / Withdraw / Plan Upgrade / Other request modal.
 * Shared by Transaction Requests and My Funds (legacy openTxModal + submitTxRequest).
 */
export function TxRequestModal({
  open,
  initialType = 'Deposit',
  onClose,
  onDone,
}: {
  open: boolean
  initialType?: TxRequestType
  onClose: () => void
  onDone: () => void | Promise<void>
}) {
  const [type, setType] = useState<TxRequestType>(initialType)
  const [amount, setAmount] = useState(initialType === 'Withdraw' ? '500' : '1000')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setType(initialType)
    setAmount(initialType === 'Withdraw' ? '500' : '1000')
    setNote('')
    setBusy(false)
  }, [open, initialType])

  async function submit() {
    if (busy) return
    setBusy(true)
    const d = await api('/account/transaction-requests', 'POST', { request_type: type, amount, note })
    setBusy(false)
    if (d && d.Status) {
      toast(d.message || 'Request submitted', 'success')
      onClose()
      await onDone()
    } else {
      toast(d?.message || 'Failed to submit request', 'error')
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!busy) onClose()
      }}
      size="sm"
      title={
        <>
          <ArrowLeftRight className="size-4 text-teal" /> {initialType} Request
        </>
      }
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="teal" size="sm" onClick={() => void submit()} disabled={busy}>
            {busy ? 'Submitting…' : 'Submit Request'}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-2.5">
        <Field label="Request Type">
          <NativeSelect value={type} onChange={(e) => setType(e.target.value as TxRequestType)}>
            {TX_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Amount (₹)">
          <Input
            type="number"
            min={0}
            step={1}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0"
          />
        </Field>
        <Field label="Note">
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. UPI ref / reason" />
        </Field>
      </div>
      <div className="mt-2.5 text-[11.5px] leading-relaxed text-muted">
        Deposit/Withdraw requests are reviewed by Admin/SuperAdmin. Approved deposits credit your wallet; approved
        withdrawals debit it (subject to available balance).
      </div>
    </Modal>
  )
}

interface TxData {
  fd: any
  reqs: any[]
  preqs: any[]
  pays: any[]
}

export function TransactionRequestsPage() {
  const [data, setData] = useState<TxData | null>(null)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [modal, setModal] = useState<TxRequestType | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    void (async () => {
      const [fd, tr, pr, ph] = await Promise.all([
        api('/account/funds'),
        api('/account/transaction-requests'),
        api('/plan-requests'),
        api('/payment/history'),
      ])
      if (cancelled) return
      if (!fd || !fd.Status) {
        const msg = fd?.message || 'Unable to load transactions'
        setErrorMsg(msg)
        toast(msg, 'error')
        setLoading(false)
        return
      }
      setErrorMsg('')
      setData({
        fd,
        reqs: Array.isArray(tr?.Data) ? tr.Data : [],
        preqs: Array.isArray(pr?.Data) ? pr.Data : Array.isArray(pr?.data) ? pr.data : [],
        pays: Array.isArray(ph?.Data) ? ph.Data : Array.isArray(ph?.data) ? ph.data : Array.isArray(ph?.payments) ? ph.payments : [],
      })
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const header = (
    <PageHeader
      title="Transaction Requests"
      sub="Deposit / withdrawal / plan-upgrade requests, plan requests, payment history and wallet ledger"
      actions={
        <>
          <Button variant="teal" size="sm" onClick={() => setModal('Deposit')}>
            <Plus className="size-3.5" /> New Request
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/user/my-funds">
              <Wallet className="size-3.5" /> My Funds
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
            <div className="text-xs text-muted">Loading transactions…</div>
          ) : (
            <>
              <div className="text-[13px] font-bold text-ink2">{errorMsg || 'Unable to load transactions.'}</div>
              <Button variant="teal" size="sm" className="mt-3" onClick={() => setReloadKey((k) => k + 1)}>
                Retry
              </Button>
            </>
          )}
        </div>
      </>
    )
  }

  const fd = data.fd
  const reqs = data.reqs
  const preqs = data.preqs
  const pays = data.pays
  const s = fd.summary || {}
  const walletTxns: any[] = Array.isArray(fd.transactions) ? fd.transactions : []

  return (
    <>
      {header}

      <KpiGrid>
        <KpiCard label="Wallet Balance" tone="teal" value={fmtMoney(fd.wallet || 0)} sub="Available funds" />
        <KpiCard
          label="Pending Requests"
          tone="amber"
          value={s.pending_requests || 0}
          sub="Awaiting admin review"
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
      </KpiGrid>

      <Card className="mb-4 overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <b className="text-[12.5px] text-ink">My Transaction Requests</b>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="teal" size="xs" onClick={() => setModal('Deposit')}>
              <Plus className="size-3" /> Deposit
            </Button>
            <Button variant="outline" size="xs" onClick={() => setModal('Withdraw')}>
              <Minus className="size-3" /> Withdraw
            </Button>
            <Button variant="outline" size="xs" onClick={() => setModal('Plan Upgrade')}>
              Plan Upgrade
            </Button>
          </div>
        </div>
        {reqs.length ? (
          <div className="overflow-auto">
            <Table className="min-w-[760px]">
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>#</TH>
                  <TH>DATE</TH>
                  <TH>TYPE</TH>
                  <TH className="text-right">AMOUNT</TH>
                  <TH>NOTE</TH>
                  <TH>STATUS / REVIEW</TH>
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
                    <TD className="text-right">
                      <b>{r.amount ? fmtMoney(r.amount) : '—'}</b>
                    </TD>
                    <TD className="text-[11.5px]">{r.note || '—'}</TD>
                    <TD>
                      <Badge variant={badgeToneForStatus(r.status)}>{r.status}</Badge>
                      <div className="text-[11.5px] text-muted">
                        {r.review_note || (r.reviewed_by ? 'by ' + r.reviewed_by : '')}
                      </div>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        ) : (
          <EmptyState
            icon={<ArrowLeftRight />}
            title="No transaction requests yet"
            sub="Use + New Request to submit a deposit, withdrawal or plan-upgrade request."
          />
        )}
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="overflow-hidden p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
            <b className="text-[12.5px] text-ink">Plan Requests</b>
            <Link to="/user/subscribe" className="text-[11.5px] font-bold text-cyan hover:underline">
              Subscription →
            </Link>
          </div>
          {preqs.length ? (
            <div className="overflow-auto">
              <Table className="min-w-[560px]">
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>#</TH>
                    <TH>DATE</TH>
                    <TH>PLAN</TH>
                    <TH>NOTE</TH>
                    <TH>STATUS</TH>
                  </TR>
                </THead>
                <TBody>
                  {preqs.map((r: any) => (
                    <TR key={r.id}>
                      <TD>#{r.id}</TD>
                      <TD className="whitespace-nowrap text-[11.5px]">{shortDT(r.created_at)}</TD>
                      <TD>{r.plan_name || r.plan || 'Plan'}</TD>
                      <TD className="text-[11.5px]">{r.note || '—'}</TD>
                      <TD>
                        <Badge variant={badgeToneForStatus(r.status)}>{r.status}</Badge>
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
          ) : (
            <EmptyState title="No plan requests" />
          )}
        </Card>

        <Card className="overflow-hidden p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
            <b className="text-[12.5px] text-ink">Payment History</b>
            <span className="text-[11.5px] text-muted">{pays.length} payments</span>
          </div>
          {pays.length ? (
            <div className="overflow-auto">
              <Table className="min-w-[620px]">
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>#</TH>
                    <TH>DATE</TH>
                    <TH>PLAN</TH>
                    <TH className="text-right">AMOUNT</TH>
                    <TH>GATEWAY</TH>
                    <TH>STATUS</TH>
                  </TR>
                </THead>
                <TBody>
                  {pays.map((p: any, i: number) => (
                    <TR key={p.id ?? i}>
                      <TD>#{p.id ?? '—'}</TD>
                      <TD className="whitespace-nowrap text-[11.5px]">{shortDT(p.created_at)}</TD>
                      <TD>{p.plan_name || p.plan || '—'}</TD>
                      <TD className="text-right">{fmtMoney(p.amount)}</TD>
                      <TD>
                        <Badge variant="gray">{p.gateway || '—'}</Badge>
                      </TD>
                      <TD>
                        <Badge variant={badgeToneForStatus(p.status)}>{p.status}</Badge>
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
          ) : (
            <EmptyState title="No payments yet" />
          )}
        </Card>
      </div>

      <Card className="mt-4 overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <b className="text-[12.5px] text-ink">Recent Wallet Transactions</b>
          <Link to="/user/my-funds" className="text-[11.5px] font-bold text-cyan hover:underline">
            All wallet transactions →
          </Link>
        </div>
        {walletTxns.length ? (
          <div className="overflow-auto">
            <Table className="min-w-[520px]">
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>DATE</TH>
                  <TH>NOTE</TH>
                  <TH className="text-right">AMOUNT</TH>
                </TR>
              </THead>
              <TBody>
                {walletTxns.slice(0, 15).map((t: any, i: number) => (
                  <TR key={t.id ?? i}>
                    <TD className="whitespace-nowrap text-[11.5px]">{shortDT(t.created_at)}</TD>
                    <TD className="text-[11.5px]">{t.note || ''}</TD>
                    <TD className={`text-right ${pnlCls(t.amount)}`}>
                      {Number(t.amount) >= 0 ? '+' : ''}
                      {fmtMoney(t.amount)}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        ) : (
          <EmptyState title="No wallet transactions" />
        )}
      </Card>

      <TxRequestModal
        open={modal !== null}
        initialType={modal || 'Deposit'}
        onClose={() => setModal(null)}
        onDone={() => setReloadKey((k) => k + 1)}
      />
    </>
  )
}

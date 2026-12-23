import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Crown, Pause, Play, Radio, X } from 'lucide-react'
import { api } from '@/lib/api'
import { fmtMoney, pnlCls, shortDT } from '@/lib/utils'
import { confirmDialog, toast } from '@/stores/ui'
import { PageHeader, EmptyState } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid, SoftBox } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Modal } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect } from '@/components/ui/input'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'

function CopyModal({
  master,
  onClose,
  onDone,
}: {
  master: any | null
  onClose: () => void
  onDone: () => void | Promise<void>
}) {
  const [allocation, setAllocation] = useState('10000')
  const [multiplier, setMultiplier] = useState('1')
  const [busy, setBusy] = useState(false)
  const open = !!master
  const masterUsername = master?.username

  useEffect(() => {
    if (!open) return
    setAllocation('10000')
    setMultiplier('1')
    setBusy(false)
  }, [open, masterUsername])

  async function saveCopySubscription() {
    if (!master || busy) return
    setBusy(true)
    const d = await api('/account/copy-trading', 'POST', {
      action: 'subscribe',
      master_username: master.username,
      allocation: Number(allocation),
      multiplier: Number(multiplier),
    })
    setBusy(false)
    if (d && d.Status) {
      toast(d.message || 'Copy trading saved', 'success')
      onClose()
      await onDone()
    } else {
      toast(d?.message || 'Failed to copy trader', 'error')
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
          <Radio className="size-4 text-teal" />{' '}
          {master ? `Copy ${master.name} (@${master.username})` : 'Copy Trader'}
        </>
      }
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="teal" size="sm" onClick={() => void saveCopySubscription()} disabled={busy || !master}>
            {busy ? 'Starting…' : 'Start Copying'}
          </Button>
        </>
      }
    >
      {master && (
        <>
          <SoftBox className="mb-3 text-[11.5px] text-ink2">
            {master.name}: {Number(master.trades || 0).toLocaleString('en-IN')} trades · P&amp;L{' '}
            <b className={pnlCls(master.pnl)}>{fmtMoney(master.pnl)}</b> · win rate{' '}
            <b>{Number(master.win_rate || 0).toFixed(1)}%</b>
          </SoftBox>
          <div className="grid grid-cols-1 gap-2.5">
            <Field label="Allocation (₹)" required>
              <Input
                type="number"
                min={100}
                step={500}
                value={allocation}
                onChange={(e) => setAllocation(e.target.value)}
              />
            </Field>
            <Field label="Copy Multiplier" required>
              <NativeSelect value={multiplier} onChange={(e) => setMultiplier(e.target.value)}>
                <option value="0.5">0.5x — Conservative</option>
                <option value="1">1x — Same as master</option>
                <option value="1.5">1.5x — Aggressive</option>
                <option value="2">2x — High risk</option>
              </NativeSelect>
            </Field>
          </div>
          <div className="mt-2.5 text-[11.5px] leading-relaxed text-muted">
            Minimum allocation ₹100 · multiplier 0.1x–5x. You can pause, resume or stop copying at any time.
          </div>
        </>
      )}
    </Modal>
  )
}

export function CopyTradingPage() {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [copyTarget, setCopyTarget] = useState<any | null>(null)
  const [busyAction, setBusyAction] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    void (async () => {
      const d = await api('/account/copy-trading')
      if (cancelled) return
      if (d && d.Status) {
        setData(d)
        setErrorMsg('')
      } else {
        const msg = d?.message || 'Unable to load copy trading'
        setErrorMsg(msg)
        toast(msg, 'error')
      }
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  async function copyAction(action: 'pause' | 'resume' | 'stop', master: string) {
    if (action === 'stop') {
      confirmDialog(
        'Stop copy trading?',
        <>
          Stop copying <b>@{master}</b>? Your copy subscription will be removed.
        </>,
        async () => {
          const d = await api('/account/copy-trading', 'POST', { action: 'stop', master_username: master })
          if (d && d.Status) {
            toast(d.message || 'Stopped', 'success')
            setReloadKey((k) => k + 1)
          } else {
            toast(d?.message || 'Failed', 'error')
          }
        },
        'Stop Copying',
      )
      return
    }
    if (busyAction !== null) return
    setBusyAction(`${action}:${master}`)
    const d = await api('/account/copy-trading', 'POST', { action, master_username: master })
    setBusyAction(null)
    if (d && d.Status) {
      toast(d.message || 'Updated', 'success')
      setReloadKey((k) => k + 1)
    } else {
      toast(d?.message || 'Failed', 'error')
    }
  }

  const header = (
    <PageHeader
      title="Copy Trading"
      sub="Follow top master traders — allocate capital and a copy multiplier, pause/resume or stop anytime"
      actions={
        <Button asChild variant="outline" size="sm">
          <Link to="/user/master-account">
            <Crown className="size-3.5" /> Master Account
          </Link>
        </Button>
      }
    />
  )

  if (!data) {
    return (
      <>
        {header}
        <div className="rounded-[14px] border border-line bg-card p-10 text-center shadow-card">
          {loading ? (
            <div className="text-xs text-muted">Loading copy trading…</div>
          ) : (
            <>
              <div className="text-[13px] font-bold text-ink2">{errorMsg || 'Unable to load copy trading.'}</div>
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
  const masters: any[] = Array.isArray(data.masters) ? data.masters : []
  const mine: any[] = Array.isArray(data.my) ? data.my : []

  return (
    <>
      {header}

      <KpiGrid>
        <KpiCard
          label="Available Traders"
          tone="blue"
          value={s.available || 0}
          sub={`${s.masters || 0} enabled master account(s)`}
        />
        <KpiCard label="My Active Copies" tone="green" value={s.active || 0} sub="Auto-following masters" />
        <KpiCard
          label="Allocated Capital"
          tone="teal"
          value={fmtMoney(s.allocated || 0)}
          sub="Across active copies"
        />
        <KpiCard label="Copies Total" tone="amber" value={mine.length} sub="Active + paused" />
      </KpiGrid>

      <Card className="mb-4 overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <b className="text-[12.5px] text-ink">Top Master Traders</b>
          <span className="text-[11.5px] text-muted">Ranked by realised P&amp;L · copy allocation is tracked per follower</span>
        </div>
        {masters.length ? (
          <div className="max-h-[440px] overflow-auto">
            <Table className="min-w-[980px]">
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>#</TH>
                  <TH>MASTER TRADER</TH>
                  <TH className="text-right">TRADES</TH>
                  <TH className="text-right">NET P&amp;L</TH>
                  <TH className="text-right">WIN RATE</TH>
                  <TH className="text-right">FOLLOWERS</TH>
                  <TH className="text-right">FEE</TH>
                  <TH>ACTION</TH>
                </TR>
              </THead>
              <TBody>
                {masters.map((m: any, i: number) => (
                  <TR key={m.username || i}>
                    <TD>{i + 1}</TD>
                    <TD>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <b>{m.name}</b>
                        <span className="text-[11.5px] text-muted">@{m.username}</span>
                        {m.is_master && <Badge variant="teal">MASTER</Badge>}
                        {m.is_self && <Badge variant="gray">You</Badge>}
                      </div>
                      <div className="text-[11.5px] text-muted">{m.bio || ''}</div>
                    </TD>
                    <TD className="text-right">{Number(m.trades || 0).toLocaleString('en-IN')}</TD>
                    <TD className={`text-right ${pnlCls(m.pnl)}`}>{fmtMoney(m.pnl)}</TD>
                    <TD className="text-right">{Number(m.win_rate || 0).toFixed(1)}%</TD>
                    <TD className="text-right">{m.followers || 0}</TD>
                    <TD className="text-right">{Number(m.fee_pct || 0)}%</TD>
                    <TD className="whitespace-nowrap">
                      {m.is_self ? (
                        <span className="text-[11.5px] text-muted">Your account</span>
                      ) : (
                        <Button variant="teal" size="xs" onClick={() => setCopyTarget(m)}>
                          <Radio className="size-3" /> Copy
                        </Button>
                      )}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        ) : (
          <EmptyState icon={<Radio />} title="No master traders available" />
        )}
      </Card>

      <Card className="overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <b className="text-[12.5px] text-ink">My Copy Trading</b>
          <Link to="/user/master-account" className="text-[11.5px] font-bold text-cyan hover:underline">
            Become a Master Trader →
          </Link>
        </div>
        {mine.length ? (
          <div className="overflow-auto">
            <Table className="min-w-[900px]">
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>MASTER</TH>
                  <TH className="text-right">ALLOCATION</TH>
                  <TH className="text-right">MULTIPLIER</TH>
                  <TH>STATUS</TH>
                  <TH>STARTED</TH>
                  <TH>ACTIONS</TH>
                </TR>
              </THead>
              <TBody>
                {mine.map((m: any, i: number) => (
                  <TR key={m.id ?? `${m.master_username}-${i}`}>
                    <TD>
                      <b>@{m.master_username}</b>
                      <div className="text-[11.5px] text-muted">
                        P&amp;L {fmtMoney(m.master_stats?.pnl || 0)} · {Number(m.master_stats?.win_rate || 0).toFixed(1)}% win
                      </div>
                    </TD>
                    <TD className="text-right">{fmtMoney(m.allocation)}</TD>
                    <TD className="text-right">{Number(m.multiplier || 1).toFixed(1)}x</TD>
                    <TD>
                      <Badge variant={m.status === 'Active' ? 'green' : 'amber'}>{m.status}</Badge>
                    </TD>
                    <TD className="whitespace-nowrap text-[11.5px] text-muted">{shortDT(m.created_at)}</TD>
                    <TD className="whitespace-nowrap">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {m.status === 'Active' ? (
                          <Button
                            variant="outline"
                            size="xs"
                            disabled={busyAction !== null}
                            onClick={() => void copyAction('pause', m.master_username)}
                          >
                            <Pause className="size-3" /> Pause
                          </Button>
                        ) : (
                          <Button
                            variant="teal"
                            size="xs"
                            disabled={busyAction !== null}
                            onClick={() => void copyAction('resume', m.master_username)}
                          >
                            <Play className="size-3" /> Resume
                          </Button>
                        )}
                        <Button
                          variant="dangerSoft"
                          size="xs"
                          disabled={busyAction !== null}
                          onClick={() => void copyAction('stop', m.master_username)}
                        >
                          <X className="size-3" /> Stop
                        </Button>
                      </div>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        ) : (
          <EmptyState
            icon={<Radio />}
            title="You are not copying anyone yet"
            sub="Pick a master trader above and click Copy to allocate capital and multiplier."
          />
        )}
      </Card>

      <CopyModal master={copyTarget} onClose={() => setCopyTarget(null)} onDone={() => setReloadKey((k) => k + 1)} />
    </>
  )
}

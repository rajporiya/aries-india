import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Crown, Radio, Save } from 'lucide-react'
import { api } from '@/lib/api'
import { fmtMoney, shortDT } from '@/lib/utils'
import { toast } from '@/stores/ui'
import { PageHeader, EmptyState } from '@/components/shared/PageHeader'
import { FormGrid, KpiCard, KpiGrid } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect, Textarea } from '@/components/ui/input'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'

interface MasterForm {
  enabled: '0' | '1'
  display_name: string
  bio: string
  max_followers: string
  fee_pct: string
}

const EMPTY_FORM: MasterForm = {
  enabled: '0',
  display_name: '',
  bio: '',
  max_followers: '100',
  fee_pct: '0',
}

export function MasterAccountPage() {
  const [data, setData] = useState<any>(null)
  const [form, setForm] = useState<MasterForm>(EMPTY_FORM)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    void (async () => {
      const d = await api('/account/master')
      if (cancelled) return
      if (d && d.Status) {
        const m = d.Data || {}
        setData(d)
        setForm({
          enabled: m.enabled ? '1' : '0',
          display_name: String(m.display_name || ''),
          bio: String(m.bio || ''),
          max_followers: String(m.max_followers || 100),
          fee_pct: String(m.fee_pct || 0),
        })
        setErrorMsg('')
      } else {
        const msg = d?.message || 'Unable to load master account'
        setErrorMsg(msg)
        toast(msg, 'error')
      }
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  async function saveMasterAccount() {
    if (saving || !data) return
    setSaving(true)
    const d = await api('/account/master', 'PUT', {
      enabled: form.enabled === '1',
      display_name: form.display_name,
      bio: form.bio,
      max_followers: form.max_followers,
      fee_pct: form.fee_pct,
    })
    setSaving(false)
    if (d && d.Status) {
      toast(d.message || 'Master account saved', 'success')
      setReloadKey((k) => k + 1)
    } else {
      toast(d?.message || 'Failed to save master account', 'error')
    }
  }

  const header = (
    <PageHeader
      title="Master Account"
      sub="Publish your trading track record so other clients can copy you — manage visibility, follower limit and fee"
      actions={
        <Button asChild variant="outline" size="sm">
          <Link to="/user/copy-trading">
            <Radio className="size-3.5" /> Copy Trading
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
            <div className="text-xs text-muted">Loading master account…</div>
          ) : (
            <>
              <div className="text-[13px] font-bold text-ink2">{errorMsg || 'Unable to load master account.'}</div>
              <Button variant="teal" size="sm" className="mt-3" onClick={() => setReloadKey((k) => k + 1)}>
                Retry
              </Button>
            </>
          )}
        </div>
      </>
    )
  }

  const m = data.Data || {}
  const st = data.stats || {}
  const s = data.summary || {}
  const followers: any[] = Array.isArray(data.followers) ? data.followers : []

  return (
    <>
      {header}

      <KpiGrid>
        <KpiCard
          label="Master Status"
          tone={m.enabled ? 'green' : 'amber'}
          value={<span className="text-[16px]">{m.enabled ? 'ENABLED' : 'DISABLED'}</span>}
          sub={m.enabled ? 'Visible to copy traders' : 'Not listed as master'}
        />
        <KpiCard
          label="Followers"
          tone="blue"
          value={`${s.active_followers || 0} / ${m.max_followers || 100}`}
          sub={`${s.followers || 0} total · allocation ${fmtMoney(s.aum || 0)}`}
        />
        <KpiCard
          label="My Track Record"
          tone="teal"
          value={Number(st.trades || 0).toLocaleString('en-IN')}
          sub={`Trades · win rate ${Number(st.win_rate || 0).toFixed(1)}%`}
        />
        <KpiCard
          label="Net P&L"
          tone={Number(st.pnl || 0) >= 0 ? 'green' : 'red'}
          value={fmtMoney(st.pnl || 0)}
          sub="All-time realised"
        />
      </KpiGrid>

      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <h3 className="mb-2.5 text-sm font-extrabold text-ink">Master Profile Settings</h3>
          <FormGrid>
            <Field label="Master Account Visibility" className="md:col-span-2">
              <NativeSelect
                value={form.enabled}
                onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.value as '0' | '1' }))}
              >
                <option value="1">Enabled — list me as a Master Trader</option>
                <option value="0">Disabled — hidden from Copy Trading</option>
              </NativeSelect>
            </Field>
            <Field label="Display Name" className="md:col-span-2">
              <Input
                value={form.display_name}
                onChange={(e) => setForm((f) => ({ ...f, display_name: e.target.value }))}
                placeholder="Name shown to copiers"
              />
            </Field>
            <Field label="Bio / Strategy Description" className="md:col-span-2">
              <Textarea
                value={form.bio}
                onChange={(e) => setForm((f) => ({ ...f, bio: e.target.value }))}
                placeholder="Describe your strategy, style and track record"
              />
            </Field>
            <Field label="Max Followers">
              <Input
                type="number"
                min={1}
                max={100000}
                value={form.max_followers}
                onChange={(e) => setForm((f) => ({ ...f, max_followers: e.target.value }))}
              />
            </Field>
            <Field label="Performance Fee %">
              <Input
                type="number"
                min={0}
                max={50}
                step={0.5}
                value={form.fee_pct}
                onChange={(e) => setForm((f) => ({ ...f, fee_pct: e.target.value }))}
              />
            </Field>
          </FormGrid>
          <div className="mt-2 text-[11.5px] leading-relaxed text-muted">
            Enabling makes your profile appear in the Copy Trading master list with your trades, P&amp;L and win rate.
            Followers choose their own allocation &amp; multiplier.
          </div>
          <div className="mt-3">
            <Button variant="teal" size="sm" onClick={() => void saveMasterAccount()} disabled={saving}>
              <Save className="size-3.5" /> {saving ? 'Saving…' : 'Save Master Settings'}
            </Button>
          </div>
        </Card>

        <Card className="overflow-hidden p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
            <b className="text-[12.5px] text-ink">My Followers</b>
            <span className="text-[11.5px] text-muted">{followers.length} follower(s)</span>
          </div>
          {followers.length ? (
            <div className="max-h-[330px] overflow-auto">
              <Table className="min-w-[560px]">
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>FOLLOWER</TH>
                    <TH className="text-right">ALLOCATION</TH>
                    <TH className="text-right">MULTIPLIER</TH>
                    <TH>STATUS</TH>
                    <TH>SINCE</TH>
                  </TR>
                </THead>
                <TBody>
                  {followers.map((f: any, i: number) => (
                    <TR key={f.id ?? `${f.follower_username}-${i}`}>
                      <TD>
                        <b>@{f.follower_username}</b>
                        <div className="text-[11.5px] text-muted">{f.follower_name || ''}</div>
                      </TD>
                      <TD className="text-right">{fmtMoney(f.allocation)}</TD>
                      <TD className="text-right">{Number(f.multiplier || 1).toFixed(1)}x</TD>
                      <TD>
                        <Badge variant={f.status === 'Active' ? 'green' : 'amber'}>{f.status}</Badge>
                      </TD>
                      <TD className="whitespace-nowrap text-[11.5px] text-muted">{shortDT(f.created_at)}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
          ) : (
            <EmptyState
              icon={<Crown />}
              title="No followers yet"
              sub="Enable your master account so clients can discover and copy you."
            />
          )}
        </Card>
      </div>
    </>
  )
}

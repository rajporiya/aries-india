import { useEffect, useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import type { LucideIcon } from 'lucide-react'
import {
  ArrowRight,
  Copy,
  Crown,
  FileBarChart,
  Landmark,
  LockKeyhole,
  Pencil,
  ScrollText,
  User,
  UserPen,
  Wallet,
} from 'lucide-react'
import { api } from '@/lib/api'
import { fmtMoney, fmtNum, safeJson, shortDT } from '@/lib/utils'
import { toast } from '@/stores/ui'
import { PageHeader } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid, TagChip } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Table, TBody, TD, TR } from '@/components/ui/table'

interface SessionInfo {
  expires_at?: string
  at?: string
}

type AccountLinkTo =
  | '/user/profile'
  | '/user/edit-profile'
  | '/user/change-password'
  | '/user/service-report'
  | '/user/script-logs'
  | '/user/transaction-requests'
  | '/user/copy-trading'
  | '/user/master-account'
  | '/user/my-funds'

const ACCOUNT_LINKS: { to: AccountLinkTo; label: string; icon: LucideIcon }[] = [
  { to: '/user/profile', label: 'My Profile', icon: User },
  { to: '/user/edit-profile', label: 'Edit Profile', icon: UserPen },
  { to: '/user/change-password', label: 'Change Password', icon: LockKeyhole },
  { to: '/user/service-report', label: 'Service Report', icon: FileBarChart },
  { to: '/user/script-logs', label: 'Script Logs', icon: ScrollText },
  { to: '/user/transaction-requests', label: 'Transaction Requests', icon: Wallet },
  { to: '/user/copy-trading', label: 'Copy Trading', icon: Copy },
  { to: '/user/master-account', label: 'Master Account', icon: Crown },
  { to: '/user/my-funds', label: 'My Funds', icon: Landmark },
]

function acctSessionInfo(): SessionInfo {
  try {
    return safeJson<SessionInfo>(localStorage.getItem('ap_last_login')) || {}
  } catch {
    return {}
  }
}

function acctStatusBadge(status: unknown): ReactNode {
  const s = String(status || '')
  const label = s ? s.charAt(0).toUpperCase() + s.slice(1) : '—'
  return <Badge variant={s.toLowerCase() === 'active' ? 'green' : 'red'}>{label}</Badge>
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <TR className="hover:bg-transparent">
      <TD className="w-[38%] text-muted">{label}</TD>
      <TD>{children}</TD>
    </TR>
  )
}

export function ProfilePage() {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    void (async () => {
      const d = await api('/profile')
      if (cancelled) return
      if (d && d.Status && d.Data) {
        setData(d.Data)
        setErrorMsg('')
      } else {
        const msg = d?.message || 'Unable to load profile'
        setErrorMsg(msg)
        toast(msg, 'error')
      }
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  if (!data) {
    return (
      <>
        <PageHeader title="My Profile" sub="Your account profile, plan, wallet and active session details" />
        <div className="rounded-[14px] border border-line bg-card p-10 text-center shadow-card">
          {loading ? (
            <div className="text-xs text-muted">Loading profile…</div>
          ) : (
            <>
              <div className="text-[13px] font-bold text-ink2">{errorMsg || 'Unable to load profile.'}</div>
              <Button variant="teal" size="sm" className="mt-3" onClick={() => setReloadKey((k) => k + 1)}>
                Retry
              </Button>
            </>
          )}
        </div>
      </>
    )
  }

  const u = data
  const last = acctSessionInfo()
  const ini = String(u.name || u.username || 'U').trim().charAt(0).toUpperCase()
  const tags: string[] = Array.isArray(u.tags) ? u.tags : []
  const sessionExpires = u.session_expires_at || last.expires_at || '—'

  return (
    <>
      <PageHeader
        title="My Profile"
        sub="Your account profile, plan, wallet and active session details"
        actions={
          <>
            <Button asChild variant="teal" size="sm">
              <Link to="/user/edit-profile">
                <Pencil className="size-3.5" /> Edit Profile
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/user/change-password">
                <LockKeyhole className="size-3.5" /> Change Password
              </Link>
            </Button>
          </>
        }
      />

      <Card className="mb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="brand-gradient flex size-14 shrink-0 items-center justify-center rounded-full text-[22px] font-extrabold text-white">
              {ini}
            </div>
            <div className="min-w-0">
              <div className="text-[19px] font-extrabold text-ink">{u.name || u.username}</div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-muted">
                <span>@{u.username}</span>
                <span>·</span>
                <Badge variant="teal">{u.role}</Badge>
                {acctStatusBadge(u.status)}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <Link to="/user/my-funds">
                <Wallet className="size-3.5" /> My Funds
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/user/service-report">
                <FileBarChart className="size-3.5" /> Service Report
              </Link>
            </Button>
          </div>
        </div>
      </Card>

      <KpiGrid>
        <KpiCard
          label="Current Plan"
          tone="blue"
          value={<span className="text-[16px]">{u.plan_name || '—'}</span>}
          sub={`₹${fmtNum(u.plan_price, 0)} · ${u.plan_days || 0} days`}
        />
        <KpiCard
          label="Service End"
          tone={u.status === 'active' ? 'green' : 'red'}
          value={<span className="text-[16px]">{u.service_end || '—'}</span>}
          sub={`${u.account_type || '—'} account · ${u.status || '—'}`}
        />
        <KpiCard label="Wallet Balance" tone="teal" value={fmtMoney(u.wallet)} sub="Available funds" />
        <KpiCard
          label="Live Trading"
          tone="amber"
          value={<span className="text-[16px]">{u.live_trading ? 'ON' : 'OFF'}</span>}
          sub="Broker / demat connection"
        />
      </KpiGrid>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <h3 className="mb-2.5 text-sm font-extrabold text-ink">Account Details</h3>
          <div className="overflow-auto">
            <Table className="min-w-0">
              <TBody>
                <DetailRow label="Username">
                  <b>@{u.username}</b>
                </DetailRow>
                <DetailRow label="Full Name">{u.name || '—'}</DetailRow>
                <DetailRow label="Role">
                  <span className="capitalize">{u.role}</span>
                </DetailRow>
                <DetailRow label="Email">{u.email || '—'}</DetailRow>
                <DetailRow label="Phone">{u.phone || '—'}</DetailRow>
                <DetailRow label="Account Type">
                  <Badge variant="gray">{u.account_type || '—'}</Badge>
                </DetailRow>
                <DetailRow label="SubAdmin">
                  {u.subadmin_name && u.subadmin_name !== '—' ? '@' + u.subadmin_name : '—'}
                </DetailRow>
                <DetailRow label="Member Since">{shortDT(u.created_at)}</DetailRow>
                <DetailRow label="Strategy Tags">
                  {tags.length ? (
                    <span className="inline-flex flex-wrap gap-1.5">
                      {tags.map((t) => (
                        <TagChip key={t}>{t}</TagChip>
                      ))}
                    </span>
                  ) : (
                    '—'
                  )}
                </DetailRow>
              </TBody>
            </Table>
          </div>
        </Card>

        <Card>
          <h3 className="mb-2.5 text-sm font-extrabold text-ink">Plan &amp; Session Security</h3>
          <div className="overflow-auto">
            <Table className="min-w-0">
              <TBody>
                <DetailRow label="Plan">
                  <b>{u.plan_name || '—'}</b>
                </DetailRow>
                <DetailRow label="Plan Price">{fmtMoney(u.plan_price)}</DetailRow>
                <DetailRow label="Service End">
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    {u.service_end || '—'} {acctStatusBadge(u.status)}
                  </span>
                </DetailRow>
                <DetailRow label="Password Storage">
                  <Badge variant="green">PBKDF2-SHA256 hashed</Badge>
                </DetailRow>
                <DetailRow label="Session Expires">
                  {sessionExpires} <span className="text-[11.5px] text-muted">(sliding 24h TTL)</span>
                </DetailRow>
                <DetailRow label="Session Started">{shortDT(u.session_created_at || '')}</DetailRow>
                <DetailRow label="Session IP">
                  <span className="font-mono text-[11.5px]">{u.session_ip || '—'}</span>
                </DetailRow>
              </TBody>
            </Table>
          </div>
          <div className="mt-2.5 text-[11.5px] leading-relaxed text-muted">
            Security: passwords are stored as salted PBKDF2-HMAC-SHA256 hashes; sessions expire automatically; login
            &amp; reset endpoints are rate-limited.
          </div>
        </Card>
      </div>

      <Card className="mt-4">
        <div className="mb-2.5 flex flex-wrap items-center gap-2.5">
          <h3 className="text-sm font-extrabold text-ink">Quick Links</h3>
          <span className="text-[11.5px] font-medium text-muted">Account pages</span>
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {ACCOUNT_LINKS.map((x) => (
            <Link
              key={x.to}
              to={x.to}
              className="flex items-center gap-2 rounded-xl border border-line2 bg-soft px-3.5 py-3 text-[12.5px] font-bold text-ink transition-colors hover:border-teal/35 hover:bg-teal/5"
            >
              <x.icon className="size-[17px] text-cyan" />
              {x.label}
              <ArrowRight className="ml-auto size-3.5 text-muted" />
            </Link>
          ))}
        </div>
      </Card>
    </>
  )
}

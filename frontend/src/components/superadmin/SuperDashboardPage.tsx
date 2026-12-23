import { useCallback, useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import type { LucideIcon } from 'lucide-react'
import {
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  Clock,
  FileText,
  KeySquare,
  LayoutGrid,
  Palette,
  Server,
  ShieldCheck,
  TicketPercent,
  UserCog,
  UserPen,
  Wallet,
} from 'lucide-react'
import { api } from '@/lib/api'
import { fmtMoney, shortDT } from '@/lib/utils'
import { PageHeader } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle, CardSub } from '@/components/ui/card'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { EmptyRow, LoadingCard, RoleBadge } from './shared'

interface SaLink {
  to: string
  icon: LucideIcon
  title: string
  desc: string
}

const SA_LINKS: SaLink[] = [
  { to: '/superadmin/admins', icon: UserCog, title: 'Manage Admins', desc: 'Create / edit / delete admin & subadmin accounts' },
  { to: '/superadmin/offers', icon: TicketPercent, title: 'Admin Offers', desc: 'Reseller offer codes & discounts' },
  { to: '/superadmin/amounts', icon: Wallet, title: 'All Amount Details', desc: 'Payments, plan requests & wallet ledger' },
  { to: '/superadmin/panels', icon: LayoutGrid, title: 'All Panel Count', desc: 'Panels by plan, segment & limits' },
  { to: '/superadmin/client-update', icon: UserPen, title: 'Update Client Details', desc: 'Quick edit plan, service end, wallet' },
  { to: '/superadmin/broker-responses', icon: ArrowLeftRight, title: 'Broker Response', desc: 'All broker order JSON responses' },
  { to: '/superadmin/api-info', icon: KeySquare, title: 'API Create Info', desc: 'Reseller API keys & endpoint docs' },
  { to: '/broker-guides', icon: BookOpen, title: 'Broker Guides', desc: 'All 12 broker demat connection guides + PDFs' },
  { to: '/superadmin/permissions', icon: ShieldCheck, title: 'Admin Permissions', desc: 'Per-module view/edit access matrix' },
  { to: '/admin/branding', icon: Palette, title: 'Branding & Themes', desc: '4 themes, logo, favicon, company' },
  { to: '/admin/system', icon: Server, title: 'System & SMTP', desc: 'SMTP, expiry alerts, email log' },
  { to: '/admin/analytics', icon: BarChart3, title: 'Trade Analytics', desc: 'Revenue, equity, drawdown, reports' },
  { to: '/admin/reports', icon: FileText, title: 'Reports & Logs', desc: 'Client activity, user logs, services' },
]

const EXPIRING_BANNER_CLASS =
  'mb-4 block rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.8px] font-semibold leading-relaxed text-amber-800 transition-colors hover:brightness-[.99] dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200'

export function SuperDashboardPage() {
  const [data, setData] = useState<any>(null)
  const [notif, setNotif] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    const [d, n] = await Promise.all([api('/superadmin/overview'), api('/notifications')])
    setData(d && d.Status ? d : null)
    setNotif(n || null)
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  if (!data) {
    return (
      <>
        <PageHeader
          title="SuperAdmin Console"
          crumb="SuperAdmin"
          sub="Reseller control centre — manage admins, offers, amounts, panels, permissions, branding and platform settings"
        />
        <LoadingCard text={loading ? 'Loading SuperAdmin console…' : 'Unable to load SuperAdmin overview.'} />
      </>
    )
  }

  const exp: any[] = Array.isArray(notif?.expiring) ? notif.expiring : []
  const staff: any[] = data.staff || []
  const recentActivity: any[] = data.recent_activity || []

  return (
    <>
      <PageHeader
        title="SuperAdmin Console"
        crumb="SuperAdmin"
        sub="Reseller control centre — manage admins, offers, amounts, panels, permissions, branding and platform settings"
        actions={
          <>
            <Badge variant="teal">SuperAdmin</Badge>
            <Button asChild variant="outline" size="sm">
              <Link to="/admin/analytics">
                <BarChart3 className="size-3.5" /> Analytics
              </Link>
            </Button>
          </>
        }
      />

      {exp.length > 0 && (
        <Link to="/admin/reports" className={EXPIRING_BANNER_CLASS}>
          <Clock className="mr-1 inline size-3.5 -translate-y-px" />{' '}
          <b>
            {exp.length} client subscription{exp.length === 1 ? '' : 's'} expiring within {notif?.days} day(s):
          </b>{' '}
          {exp.map((x, i) => (
            <span key={`${x.username}-${i}`}>
              {i > 0 ? ' · ' : ''}
              {x.username} ({x.days_left}d)
            </span>
          ))}{' '}
          — click to open Reports &amp; Expiry Alerts
        </Link>
      )}

      <KpiGrid>
        <KpiCard tone="blue" label="Admins" value={data.admins_count ?? 0} sub="Full admin accounts" />
        <KpiCard tone="indigo" label="SubAdmins" value={data.subadmins_count ?? 0} sub="Reseller subadmins" />
        <KpiCard
          tone="teal"
          label="Clients"
          value={data.clients ?? 0}
          sub={`${data.active_clients ?? 0} active · ${data.expired_clients ?? 0} expired`}
        />
        <KpiCard
          tone="green"
          label="Booked Revenue"
          value={fmtMoney(data.booked_revenue)}
          sub={`Collected ${fmtMoney(data.collected_revenue)}`}
        />
        <KpiCard
          tone="amber"
          label="Pending"
          value={(data.pending_requests || 0) + (data.pending_payments || 0)}
          sub={`${data.pending_requests ?? 0} plan requests · ${data.pending_payments ?? 0} payments`}
        />
        <KpiCard tone="blue" label="Panels" value={data.panels ?? 0} sub={`${data.active_offers ?? 0} active offers`} />
        <KpiCard tone="teal" label="Trades" value={data.total_trades ?? 0} sub={`Net P&L ${fmtMoney(data.total_pnl)}`} />
        <KpiCard
          tone="green"
          label="Orders / Positions"
          value={data.orders ?? 0}
          sub={`${data.open_positions ?? 0} open positions`}
        />
      </KpiGrid>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle>Reseller Control</CardTitle>
        </CardHeader>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
          {SA_LINKS.map((x) => (
            <Link
              key={x.title}
              to={x.to}
              className="flex items-center gap-2.5 rounded-[11px] border border-line bg-soft px-3 py-[11px] text-ink no-underline transition-all hover:-translate-y-px hover:border-teal"
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-line2 bg-card text-teal-d shadow-card">
                <x.icon className="size-[17px]" />
              </span>
              <span className="min-w-0">
                <b className="block text-[12.8px] font-bold text-ink">{x.title}</b>
                <small className="mt-0.5 block text-[11px] leading-[1.4] text-muted">{x.desc}</small>
              </span>
            </Link>
          ))}
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>
              Staff Accounts <CardSub>Admins, subadmins &amp; SuperAdmin</CardSub>
            </CardTitle>
          </CardHeader>
          <div className="overflow-auto">
            <Table>
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>USERNAME</TH>
                  <TH>NAME</TH>
                  <TH>ROLE</TH>
                  <TH>CONTACT</TH>
                  <TH>CREATED</TH>
                </TR>
              </THead>
              <TBody>
                {staff.map((s, i) => (
                  <TR key={`${s.username}-${i}`}>
                    <TD>
                      <b>@{s.username}</b>
                    </TD>
                    <TD>{s.name || ''}</TD>
                    <TD>
                      <RoleBadge role={s.role} />
                    </TD>
                    <TD className="text-[11.5px] text-muted">
                      {s.email || '—'}
                      <br />
                      {s.phone || ''}
                    </TD>
                    <TD className="whitespace-nowrap text-[11.5px]">{shortDT(s.created_at)}</TD>
                  </TR>
                ))}
                {staff.length === 0 && <EmptyRow colSpan={5} title="No staff accounts" />}
              </TBody>
            </Table>
          </div>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>
              Recent Activity <CardSub>Latest platform actions</CardSub>
            </CardTitle>
          </CardHeader>
          <div className="max-h-[360px] overflow-auto">
            <Table>
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>USER / ROLE</TH>
                  <TH>ACTION</TH>
                  <TH>TIME</TH>
                </TR>
              </THead>
              <TBody>
                {recentActivity.map((a, i) => (
                  <TR key={`${a.created_at}-${i}`}>
                    <TD>
                      <b>{a.user}</b>
                      <div className="text-[11.5px] text-muted">{a.role}</div>
                    </TD>
                    <TD>{a.action}</TD>
                    <TD className="whitespace-nowrap text-[11.5px] text-muted">{shortDT(a.created_at)}</TD>
                  </TR>
                ))}
                {recentActivity.length === 0 && <EmptyRow colSpan={3} title="No recent activity" />}
              </TBody>
            </Table>
          </div>
        </Card>
      </div>
    </>
  )
}

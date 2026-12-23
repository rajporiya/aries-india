import { Link, useRouterState } from '@tanstack/react-router'
import { CreditCard, LifeBuoy, LockKeyhole, Megaphone, X } from 'lucide-react'
import { MENUS, isMenuHeader, type MenuEntry } from '@/lib/constants'
import { cn, initialOf } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth'
import { BrandLogo, BrandName } from './BrandLogo'
import { Button } from '@/components/ui/button'
import { useLogout } from '@/hooks/useLogout'

const ROLE_LABEL: Record<string, string> = {
  superadmin: 'SuperAdmin Panel',
  admin: 'Admin Panel',
  subadmin: 'SubAdmin Panel',
  user: 'Client Panel',
}

export function Sidebar({ mobileOpen, onCloseMobile }: { mobileOpen: boolean; onCloseMobile: () => void }) {
  const user = useAuthStore((s) => s.user)
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const logout = useLogout()
  if (!user) return null

  let menu: MenuEntry[] = MENUS[user.role] || []
  if (user.must_change_password) {
    menu = [{ to: '/user/change-password', label: 'Change Password', icon: LockKeyhole }]
  } else if (user.role === 'user' && user.subscription_required) {
    menu = [
      { to: '/user/subscribe', label: 'Subscription', icon: CreditCard },
      { header: 'SUPPORT' },
      { to: '/user/tickets', label: 'Tickets', icon: LifeBuoy },
      { to: '/user/release-updates', label: 'Release & Updates', icon: Megaphone },
    ]
  }

  const roleLabel = ROLE_LABEL[user.role] || 'Client Panel'

  return (
    <>
      {mobileOpen && <div className="fixed inset-0 z-30 bg-slate-950/40 lg:hidden" onClick={onCloseMobile} aria-hidden="true" />}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-[236px] flex-col border-r border-line bg-card transition-transform duration-200 lg:translate-x-0',
          mobileOpen ? 'translate-x-0 shadow-[16px_0_40px_rgba(15,23,42,.18)]' : '-translate-x-full',
        )}
      >
        <div className="flex items-center gap-2.5 border-b border-line2 px-[18px] pb-3.5 pt-4">
          <BrandLogo />
          <div className="min-w-0 flex-1">
            <BrandName className="block truncate text-[13px] font-extrabold leading-tight text-ink" />
            <div className="text-[9.5px] font-bold uppercase tracking-[.8px] text-teal">{roleLabel}</div>
          </div>
          <button type="button" onClick={onCloseMobile} className="rounded-md p-1 text-muted hover:bg-soft lg:hidden" aria-label="Close menu">
            <X className="size-4" />
          </button>
        </div>

        <nav className="thin-scrollbar flex-1 overflow-y-auto px-2.5 pb-3 pt-2.5">
          {menu.map((m, idx) => {
            if (isMenuHeader(m)) {
              return (
                <div key={`h-${idx}`} className="px-2.5 pb-[5px] pt-3.5 text-[9.5px] font-extrabold uppercase tracking-[1.2px] text-muted/80">
                  {m.header}
                </div>
              )
            }
            const Icon = m.icon
            const active = pathname === m.to || (m.to === '/admin/Coupon' && pathname.startsWith('/admin/addCoupon'))
            return (
              <Link
                key={m.to}
                to={m.to}
                onClick={onCloseMobile}
                className={cn(
                  'my-px flex items-center gap-[9px] rounded-[9px] border-l-[3px] border-transparent px-2.5 py-2 text-[12.8px] font-semibold text-ink2 no-underline transition-colors hover:bg-soft hover:text-ink',
                  active && 'border-l-teal bg-linear-to-r from-teal/15 to-cyan/5 text-teal-d hover:bg-teal/10 hover:text-teal-d',
                )}
              >
                {Icon && <Icon className="size-[15px] shrink-0 text-cyan opacity-85" strokeWidth={2.1} />}
                <span className="truncate">{m.label}</span>
              </Link>
            )
          })}
        </nav>

        <div className="border-t border-line2 px-3.5 py-3">
          <div className="mb-2 flex items-center gap-[9px]">
            <div className="brand-gradient flex size-[34px] shrink-0 items-center justify-center rounded-full text-[13px] font-extrabold text-white">
              {initialOf(user.name, user.username)}
            </div>
            <div className="min-w-0">
              <div className="truncate text-[12.5px] font-bold leading-tight text-ink">{user.name || user.username}</div>
              <div className="text-[10.5px] capitalize text-muted">{user.role}</div>
            </div>
          </div>
          <Button variant="outline" size="sm" className="w-full" onClick={() => void logout()}>
            Logout
          </Button>
        </div>
      </aside>
    </>
  )
}

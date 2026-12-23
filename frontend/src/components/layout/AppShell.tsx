import { useEffect, useState, type ReactNode } from 'react'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import { useAuthStore } from '@/stores/auth'
import { startMarketStream, stopMarketStream } from '@/stores/market'
import { Sidebar } from './Sidebar'
import { Topbar } from './Topbar'
import { BrokerGuideHost, BrokerHost } from './BrokerHost'

export function AppShell({ children }: { children: ReactNode }) {
  const user = useAuthStore((s) => s.user)
  const navigate = useNavigate()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const [mobileOpen, setMobileOpen] = useState(false)

  useEffect(() => {
    startMarketStream()
    return () => stopMarketStream()
  }, [])

  useEffect(() => {
    if (!user) void navigate({ to: '/login', replace: true })
  }, [user, navigate])

  useEffect(() => {
    setMobileOpen(false)
    window.scrollTo(0, 0)
  }, [pathname])

  if (!user) return null

  return (
    <div className="min-h-screen">
      <Sidebar mobileOpen={mobileOpen} onCloseMobile={() => setMobileOpen(false)} />
      <div className="ml-0 flex min-h-screen min-w-0 flex-col lg:ml-[236px]">
        <Topbar onOpenMobile={() => setMobileOpen(true)} />
        <main className="min-w-0 max-w-full flex-1 overflow-x-hidden px-3.5 pb-7 pt-3.5 lg:px-6 lg:pb-[34px] lg:pt-5">{children}</main>
      </div>
      <BrokerHost />
      <BrokerGuideHost />
    </div>
  )
}

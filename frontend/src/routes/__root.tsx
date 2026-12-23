import { useEffect } from 'react'
import { Link, Outlet, createRootRoute } from '@tanstack/react-router'
import { useBrandingStore } from '@/stores/branding'
import { alertDialog, toast } from '@/stores/ui'
import { GlobalDialogs, Toaster } from '@/components/layout/GlobalDialogs'

export const Route = createRootRoute({
  component: RootLayout,
  notFoundComponent: NotFound,
})

function RootLayout() {
  useEffect(() => {
    void useBrandingStore.getState().init()

    // Dhan partner login result captured in main.tsx before the router redirected.
    const showDhanResult = (res: string, msg: string) => {
      if (res === 'ok') {
        window.setTimeout(() => toast('Dhan login successful — Live Trading is ON.', 'success'), 400)
      } else {
        window.setTimeout(
          () => alertDialog('Dhan login', msg || 'Dhan login could not be completed. Please try again from the panel.'),
          400,
        )
      }
    }
    try {
      const raw = sessionStorage.getItem('ap_dhan_login_result')
      if (raw) {
        sessionStorage.removeItem('ap_dhan_login_result')
        const parsed = JSON.parse(raw) as { result?: string; msg?: string }
        if (parsed?.result) showDhanResult(parsed.result, parsed.msg || '')
      }
    } catch {
      /* ignore */
    }
    try {
      const sp = new URLSearchParams(window.location.search || '')
      const res = sp.get('dhan_login')
      if (res) {
        const msg = sp.get('msg') || ''
        history.replaceState(null, '', window.location.pathname + (window.location.hash || ''))
        showDhanResult(res, msg)
      }
    } catch {
      /* ignore */
    }
  }, [])

  return (
    <>
      <Outlet />
      <Toaster />
      <GlobalDialogs />
    </>
  )
}

function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-page px-6 text-center">
      <div className="text-6xl font-extrabold text-teal">404</div>
      <h1 className="mt-3 text-2xl font-extrabold">Page not found</h1>
      <p className="mt-1 max-w-sm text-[13px] text-muted">The page you are looking for does not exist or you do not have access to it.</p>
      <Link to="/login" className="brand-gradient mt-5 inline-flex items-center rounded-[9px] px-4 py-2 text-[12.8px] font-bold text-white">
        Back to Sign In
      </Link>
    </div>
  )
}

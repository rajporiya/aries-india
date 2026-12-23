import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { CalendarClock, CandlestickChart, KeyRound, Layers, Lightbulb, ShieldCheck, Users } from 'lucide-react'
import { api } from '@/lib/api'
import { getClientIp } from '@/lib/clientIp'
import { roleHome } from '@/lib/constants'
import { useAuthStore } from '@/stores/auth'
import { useBrokerStore } from '@/stores/broker'
import { toast } from '@/stores/ui'
import { useBrandingStore } from '@/stores/branding'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { BrandLogo, BrandName } from '@/components/layout/BrandLogo'

interface PlanRow {
  id: number
  name: string
  price: number
  duration_days: number
}

export function LoginPage() {
  const navigate = useNavigate()
  const setSession = useAuthStore((s) => s.setSession)
  const companyName = useBrandingStore((s) => s.branding.company_name)
  const [mode, setMode] = useState<'login' | 'signup'>('login')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  // Login fields
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)

  // Signup fields
  const [suName, setSuName] = useState('')
  const [suUser, setSuUser] = useState('')
  const [suPass, setSuPass] = useState('')
  const [suEmail, setSuEmail] = useState('')
  const [suPhone, setSuPhone] = useState('')
  const [suPlan, setSuPlan] = useState('')
  const [plans, setPlans] = useState<PlanRow[] | null>(null)
  const [suBusy, setSuBusy] = useState(false)
  const [suError, setSuError] = useState('')

  useEffect(() => {
    void useBrandingStore.getState().fetchBranding()
    // Warm the public-IP lookup so the Sign In request can send it as `ip`.
    void getClientIp().catch(() => '')
    try {
      const n = sessionStorage.getItem('ap_login_notice')
      if (n) {
        setNotice(n)
        sessionStorage.removeItem('ap_login_notice')
      }
    } catch {
      /* ignore */
    }
  }, [])

  useEffect(() => {
    if (mode !== 'signup' || plans !== null) return
    fetch('/backend/plans')
      .then((r) => r.json())
      .then((d) => {
        const raw = typeof d === 'string' ? JSON.parse(d) : d
        setPlans(raw?.Data || [])
      })
      .catch(() => setPlans([]))
  }, [mode, plans])

  function finishLogin(d: any) {
    useBrokerStore.getState().reset()
    setSession(d.token, d.user)
    if (d.session_expires_at) {
      try {
        localStorage.setItem('ap_last_login', JSON.stringify({ expires_at: d.session_expires_at, at: new Date().toISOString() }))
      } catch {
        /* ignore */
      }
    }
    toast('Login Successful!', 'success')
    if (d.user?.must_change_password) {
      toast('Set a new password to continue', 'warn')
      void navigate({ to: '/user/change-password' })
      return
    }
    if (d.user?.role === 'user' && d.user?.subscription_required) {
      void navigate({ to: '/user/subscribe' })
      return
    }
    void navigate({ to: roleHome(d.user?.role) })
  }

  async function doLogin(e: FormEvent) {
    e.preventDefault()
    setError('')
    setNotice('')
    setBusy(true)
    const ip = await getClientIp().catch(() => '')
    const d = await api('/login', 'POST', { Username: username.trim(), ip, password })
    setBusy(false)
    if (d && (d.Status || d.status)) {
      finishLogin(d)
    } else {
      setError(d?.message || 'Invalid credentials')
    }
  }

  async function doSignup(e: FormEvent) {
    e.preventDefault()
    setSuError('')
    setSuBusy(true)
    const ip = await getClientIp().catch(() => '')
    const d = await api('/register', 'POST', {
      name: suName.trim(),
      username: suUser.trim(),
      password: suPass,
      email: suEmail.trim(),
      phone: suPhone.trim(),
      plan_id: Number(suPlan || 0),
      ip,
    })
    setSuBusy(false)
    if (d?.Status) {
      useBrokerStore.getState().reset()
      setSession(d.token, d.user)
      toast(d.message || 'Account created', 'success')
      const rawTarget = d.redirect || (d.user?.subscription_required ? '/user/subscribe' : '/user/dashboard')
      const target = String(rawTarget).replace(/^#/, '') || '/user/dashboard'
      void navigate({ to: target })
    } else {
      setSuError(d?.message || 'Could not create account')
    }
  }

  return (
    <div className="flex min-h-screen bg-page">
      {/* Brand / hero panel */}
      <div className="login-hero-bg relative hidden min-h-screen flex-[1.05] flex-col justify-between overflow-hidden px-14 py-[54px] text-slate-200 lg:flex">
        <div className="relative z-10 flex items-center gap-3">
          <BrandLogo logoClassName="size-11 rounded-xl text-base shadow-[0_6px_18px_rgba(13,148,136,.45)]" />
          <div>
            <BrandName className="block text-[15px] font-extrabold tracking-[.3px] text-white" />
            <div className="text-[11px] font-semibold uppercase tracking-[1.2px] text-sky-300">Algo Trading Panel</div>
          </div>
        </div>

        <div className="relative z-10">
          <span className="mb-[18px] inline-block rounded-full border border-sky-300/45 bg-sky-400/10 px-3 py-[5px] text-[10.5px] font-bold tracking-[1.4px] text-sky-300">
            STRATEGY • AUTOMATION • BACKTEST
          </span>
          <h1 className="mb-3 text-[36px] font-extrabold leading-[1.15] tracking-[-.4px] text-white">
            Trade smarter.
            <br />
            Automate every strategy.
          </h1>
          <p className="max-w-[480px] text-[15px] leading-[1.6] text-sky-200">
            One control panel for Admins, SubAdmins and Clients — build strategy bots, allot plans, watch live signals, track every trade and analyse P&amp;L.
          </p>
          <div className="mt-[26px] grid max-w-[520px] grid-cols-2 gap-2.5">
            {[
              { icon: Lightbulb, title: 'Strategy Bot', text: 'Scalping, Option, Pattern, Golden & Charting scripts' },
              { icon: CandlestickChart, title: 'Live Market', text: 'NIFTY, BANKNIFTY & FINNIFTY ticker with WebSocket quotes' },
              { icon: CalendarClock, title: 'Trade History', text: 'Per-family tabs, filters, PnL analytics & exports' },
              { icon: Users, title: 'Roles', text: 'Admin, SubAdmin and User panels with scoped data' },
            ].map((f) => (
              <div key={f.title} className="rounded-[10px] border border-slate-400/25 bg-slate-900/45 px-3 py-2.5 text-xs text-slate-300">
                <b className="mb-0.5 block text-[12.5px] text-slate-200">{f.title}</b>
                {f.text}
              </div>
            ))}
          </div>
        </div>

        <div className="relative z-10 text-[11px] text-slate-400">
          © 2026 <BrandName /> • All rights reserved
        </div>
      </div>

      {/* Login / signup card */}
      <div className="flex flex-1 items-center justify-center p-[30px] max-sm:px-4 max-sm:py-6">
        <div className="w-full max-w-[400px] rounded-[18px] border border-line bg-card px-[30px] pb-[26px] pt-8 shadow-[0_20px_50px_rgba(15,23,42,.12)] max-sm:px-6">
          {mode === 'login' ? (
            <div>
              <h2 className="mb-1 text-[22px] font-extrabold text-ink">Welcome back</h2>
              <div className="mb-5 text-[12.5px] text-muted">Sign in to your control panel</div>
              {notice && (
                <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-xs font-medium text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-200">
                  {notice}
                </div>
              )}
              {error && (
                <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-xs font-medium text-red-700 dark:border-red-400/25 dark:bg-red-400/10 dark:text-red-200">
                  {error}
                </div>
              )}
              <form onSubmit={(e) => void doLogin(e)}>
                <Field label="Username" className="mb-3.5">
                  <Input
                    id="li-user"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Enter username"
                    autoComplete="username"
                    required
                  />
                </Field>
                <Field label="Password" className="mb-4">
                  <PasswordInput
                    id="li-pass"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    autoComplete="current-password"
                    required
                  />
                </Field>
                <Button type="submit" variant="teal" size="block" className="mt-1 w-full py-[11px] text-sm" disabled={busy}>
                  {busy ? 'Signing in...' : 'Sign In'}
                </Button>
              </form>
              <div className="mt-3 text-center text-xs text-muted">
                New here?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setMode('signup')
                    setError('')
                  }}
                  className="cursor-pointer border-0 bg-transparent p-0 text-xs font-bold text-teal-d hover:underline"
                >
                  Create account &amp; choose a plan
                </button>
              </div>
              <div className="mt-[7px] text-center text-xs text-muted">
                <Link to="/forgot-password" className="inline-flex items-center gap-1 font-bold text-teal-d hover:underline">
                  <KeyRound className="size-3.5" /> Forgot password?
                </Link>
              </div>
            </div>
          ) : (
            <div>
              <h2 className="mb-1 text-[22px] font-extrabold text-ink">Create account</h2>
              <div className="mb-5 text-[12.5px] text-muted">Sign up, choose a plan and activate your subscription</div>
              {suError && (
                <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-xs font-medium text-red-700 dark:border-red-400/25 dark:bg-red-400/10 dark:text-red-200">
                  {suError}
                </div>
              )}
              <form onSubmit={(e) => void doSignup(e)}>
                <Field label="Full name" className="mb-2.5">
                  <Input value={suName} onChange={(e) => setSuName(e.target.value)} placeholder="Your name" autoComplete="name" />
                </Field>
                <Field label="Username *" className="mb-2.5">
                  <Input value={suUser} onChange={(e) => setSuUser(e.target.value)} placeholder="Choose a username" autoComplete="username" required />
                </Field>
                <Field label="Password *" className="mb-2.5">
                  <PasswordInput
                    value={suPass}
                    onChange={(e) => setSuPass(e.target.value)}
                    placeholder="Min 8 chars (letters + numbers)"
                    autoComplete="new-password"
                    required
                  />
                </Field>
                <div className="grid grid-cols-2 gap-2.5">
                  <Field label="Email">
                    <Input type="email" value={suEmail} onChange={(e) => setSuEmail(e.target.value)} placeholder="you@email.com" />
                  </Field>
                  <Field label="Phone">
                    <Input value={suPhone} onChange={(e) => setSuPhone(e.target.value)} placeholder="Mobile number" />
                  </Field>
                </div>
                <Field label="Choose your plan *" className="mb-3.5 mt-2.5">
                  <NativeSelect value={suPlan} onChange={(e) => setSuPlan(e.target.value)} required>
                    <option value="">{plans === null ? 'Loading plans…' : 'Select a plan…'}</option>
                    {(plans || []).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} — {p.price > 0 ? `₹${Number(p.price).toLocaleString('en-IN')} / ${p.duration_days} days` : `Free / ${p.duration_days} days`}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                <Button type="submit" variant="teal" size="block" className="mt-1 w-full py-[11px] text-sm" disabled={suBusy}>
                  {suBusy ? 'Creating account...' : 'Create Account & Continue'}
                </Button>
              </form>
              <div className="mt-3 text-center text-xs text-muted">
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setMode('login')
                    setSuError('')
                  }}
                  className="cursor-pointer border-0 bg-transparent p-0 text-xs font-bold text-teal-d hover:underline"
                >
                  Sign In
                </button>
              </div>
            </div>
          )}
          <div className="mt-4 text-center text-[11px] text-muted">
            <BrandName /> • SuperAdmin / Admin / SubAdmin / User
          </div>
        </div>
      </div>
    </div>
  )
}

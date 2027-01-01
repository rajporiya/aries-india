import { useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { ArrowLeft, KeyRound, Send } from 'lucide-react'
import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth'
import { stopMarketStream } from '@/stores/market'
import { toast } from '@/stores/ui'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { BrandLogo, BrandName } from '@/components/layout/BrandLogo'

export function ForgotPasswordCard({ initialIdentifier = '', onDone }: { initialIdentifier?: string; onDone?: () => void }) {
  const navigate = useNavigate()
  const [step, setStep] = useState<1 | 2>(1)
  const [identifier, setIdentifier] = useState(initialIdentifier)
  const [delivery, setDelivery] = useState('')
  const [message, setMessage] = useState('')
  const [code, setCode] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)

  async function requestCode() {
    const ident = identifier.trim()
    if (!ident) {
      toast('Enter your username or email', 'warn')
      return
    }
    setBusy(true)
    const d = await api('/forgot-password', 'POST', { identifier: ident })
    setBusy(false)
    if (!d) return
    if (d.Status) {
      setIdentifier(ident)
      setStep(2)
      setDelivery(d.delivery || '')
      setMessage(d.message || '')
      toast(
        d.delivery === 'email'
          ? 'Reset code sent — check your email'
          : 'If the account exists, a reset code was issued (email delivery not configured on this server)',
        'success',
      )
    } else toast(d.message || 'Could not send reset code', 'error')
  }

  async function submitReset() {
    if (!code.trim() || !newPassword) {
      toast('Enter the verification code and new password', 'warn')
      return
    }
    if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      toast('New password must be at least 8 characters with both letters and numbers', 'warn')
      return
    }
    if (newPassword !== confirm) {
      toast('Passwords do not match', 'warn')
      return
    }
    setBusy(true)
    const d = await api('/reset-password', 'POST', {
      identifier,
      code: code.trim(),
      new_password: newPassword,
      confirm_password: confirm,
    })
    setBusy(false)
    if (d?.Status) {
      toast(d.message || 'Password reset successfully', 'success')
      try {
        sessionStorage.setItem('ap_login_notice', 'Password reset successfully — sign in with your new password.')
      } catch {
        /* ignore */
      }
      stopMarketStream()
      useAuthStore.getState().clearSession()
      onDone?.()
      await navigate({ to: '/login', replace: true })
    } else toast(d?.message || 'Reset failed', 'error')
  }

  const step2 = step === 2

  return (
    <>
      <div className="mb-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-[12.8px] font-semibold leading-relaxed text-emerald-800 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-200">
        {step2
          ? message || 'If an account matches, a reset code has been sent. Enter the code and your new password below.'
          : 'Enter your account username or registered email. If an account matches, a one-time verification code (valid 15 minutes) will be sent to the registered email address.'}
      </div>
      <div className="grid grid-cols-1 gap-2.5">
        <Field label="Username or Email *">
          <Input
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder="Enter your username or email"
            readOnly={step2}
            autoComplete="username"
          />
        </Field>
        {step2 && (
          <>
            <Field label="Verification Code *">
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                inputMode="numeric"
                maxLength={6}
                placeholder="6-digit code from your email"
                autoComplete="one-time-code"
              />
            </Field>
            <Field label="New Password *">
              <PasswordInput
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Min 8 chars (letters + numbers)"
                autoComplete="new-password"
              />
            </Field>
            <Field label="Confirm New Password *">
              <PasswordInput
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="Re-enter new password"
                autoComplete="new-password"
              />
            </Field>
          </>
        )}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {step2 ? (
          <>
            <Button variant="teal" size="sm" onClick={() => void submitReset()} disabled={busy}>
              <KeyRound className="size-3.5" /> Reset Password
            </Button>
            <Button variant="outline" size="sm" onClick={() => void requestCode()} disabled={busy}>
              Resend Code
            </Button>
          </>
        ) : (
          <Button variant="teal" size="sm" onClick={() => void requestCode()} disabled={busy}>
            <Send className="size-3.5" /> Send Reset Code
          </Button>
        )}
      </div>
      <div className="mt-2.5 text-[11.5px] leading-relaxed text-muted">
        Rate limited: 3 code requests / 15 min, 8 reset attempts / 15 min. Codes are single-use, expire in 15 minutes, and are never shown in the public browser response. When email is unavailable, the one-time code is visible only to administrators under System &amp; SMTP → Pending Password Reset Codes for secure delivery.
      </div>
    </>
  )
}

/** Standalone forgot-password page for logged-out visitors. */
export function ForgotPasswordStandalone() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-page px-4 py-6">
      <div className="w-full max-w-[520px] rounded-[18px] border border-line bg-card px-[30px] pb-[26px] pt-8 shadow-[0_20px_50px_rgba(15,23,42,.12)]">
        <div className="mb-3.5 flex items-center gap-3">
          <BrandLogo logoClassName="size-11 rounded-xl text-base" />
          <div>
            <BrandName className="block text-[15px] font-extrabold tracking-[.3px] text-ink" />
            <div className="text-[11px] font-bold uppercase tracking-[1.2px] text-muted">Account Recovery</div>
          </div>
        </div>
        <h2 className="mb-0.5 mt-1.5 text-[22px] font-extrabold">Forgot Password</h2>
        <div className="mb-3 text-[12.5px] text-muted">Reset your account password with a one-time verification code</div>
        <ForgotPasswordCard />
        <div className="mt-3.5 text-center text-xs text-muted">
          <Link to="/login" className="font-bold text-teal-d hover:underline">
            <ArrowLeft className="mr-1 inline size-3.5" /> Back to Sign In
          </Link>
        </div>
      </div>
    </div>
  )
}

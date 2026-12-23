import { useEffect, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { ArrowLeft, KeyRound, Lock, LockKeyhole } from 'lucide-react'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth'
import { toast } from '@/stores/ui'
import { PageHeader } from '@/components/shared/PageHeader'
import { StatMini } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Field } from '@/components/ui/field'
import { PasswordInput } from '@/components/ui/password-input'

const STRENGTH_LABELS = ['Too short / weak', 'Weak', 'Fair', 'Good', 'Strong', 'Very strong']
const STRENGTH_TONE = ['bg-red', 'bg-red', 'bg-amber', 'bg-amber', 'bg-teal', 'bg-green']

/** Mirrors the legacy cpStrength() score (0-5). */
function cpStrength(v: string): number {
  let score = 0
  if (v.length >= 8) score++
  if (v.length >= 12) score++
  if (/[A-Z]/.test(v) && /[a-z]/.test(v)) score++
  if (/\d/.test(v)) score++
  if (/[^A-Za-z0-9]/.test(v)) score++
  return score
}

export function ChangePasswordPage() {
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const [profile, setProfile] = useState<any>(null)
  const [cur, setCur] = useState('')
  const [np, setNp] = useState('')
  const [cf, setCf] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const d = await api('/profile')
      if (!cancelled && d && d.Status && d.Data) setProfile(d.Data)
    })()
    // Show the PASSWORD_CHANGE_REQUIRED warning that triggered a full-page redirect.
    try {
      const notice = sessionStorage.getItem('ap_pw_notice')
      if (notice) {
        sessionStorage.removeItem('ap_pw_notice')
        toast(notice, 'warn')
      }
    } catch {
      /* ignore */
    }
    return () => {
      cancelled = true
    }
  }, [])

  const forced = !!(user && user.must_change_password)
  const username = String(profile?.username || user?.username || '')
  const score = cpStrength(np)

  async function submitChangePassword() {
    if (busy) return
    if (!cur || !np) {
      toast('Fill current and new password', 'warn')
      return
    }
    if (np.length < 8 || !/[A-Za-z]/.test(np) || !/[0-9]/.test(np)) {
      toast('New password must be at least 8 characters with both letters and numbers', 'warn')
      return
    }
    if (np !== cf) {
      toast('New password and confirmation do not match', 'warn')
      return
    }
    setBusy(true)
    const d = await api('/change-password', 'POST', { current_password: cur, new_password: np })
    setBusy(false)
    if (d && d.Status) {
      toast(d.message || 'Password changed successfully', 'success')
      const current = useAuthStore.getState().user
      if (current) useAuthStore.getState().updateUser({ ...current, must_change_password: false })
      const role = current?.role || 'user'
      const target =
        role === 'superadmin'
          ? '/superadmin/dashboard'
          : role === 'admin'
            ? '/admin/dashboard'
            : role === 'subadmin'
              ? '/subadmin/dashboard'
              : '/user/dashboard'
      await navigate({ to: target, replace: true })
    } else {
      toast(d?.message || 'Failed to change password', 'error')
    }
  }

  return (
    <>
      <PageHeader
        title="Change Password"
        sub={
          forced
            ? 'Set a new password to unlock your panel'
            : 'Update your account password — stored as a salted PBKDF2 hash, other sessions are signed out'
        }
        actions={
          forced ? undefined : (
            <Button asChild variant="outline" size="sm">
              <Link to="/user/profile">
                <ArrowLeft className="size-3.5" /> My Profile
              </Link>
            </Button>
          )
        }
      />

      {forced && (
        <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.8px] font-semibold leading-relaxed text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200">
          <Lock className="mr-1.5 inline size-4 -translate-y-px" />
          <b>Password change required.</b> You are using a default password — set your own strong password to continue
          using the panel
          {username ? (
            <>
              {' '}
              (account: <b>@{username}</b>)
            </>
          ) : null}
          .
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <h3 className="mb-2.5 flex items-center gap-2 text-sm font-extrabold text-ink">
            <LockKeyhole className="size-4 text-teal" /> Change Password
          </h3>
          <div className="grid grid-cols-1 gap-2.5">
            <Field label="Current Password" required>
              <PasswordInput
                id="cp-current"
                value={cur}
                onChange={(e) => setCur(e.target.value)}
                placeholder="Enter current password"
                autoComplete="current-password"
              />
            </Field>
            <Field label="New Password" required>
              <PasswordInput
                id="cp-new"
                value={np}
                onChange={(e) => setNp(e.target.value)}
                placeholder="Min 8 chars (letters + numbers)"
                autoComplete="new-password"
              />
            </Field>
            <Field label="Confirm New Password" required>
              <PasswordInput
                id="cp-confirm"
                value={cf}
                onChange={(e) => setCf(e.target.value)}
                placeholder="Re-enter new password"
                autoComplete="new-password"
              />
            </Field>

            {np && (
              <div className="flex gap-1" aria-hidden>
                {[0, 1, 2, 3, 4].map((i) => (
                  <span
                    key={i}
                    className={cn('h-1 flex-1 rounded-full', i < score ? STRENGTH_TONE[score] : 'bg-line')}
                  />
                ))}
              </div>
            )}
            <div className="text-[11.5px] leading-relaxed text-muted">
              {np ? (
                <>
                  Password strength: <b className="text-ink2">{STRENGTH_LABELS[score]}</b>
                  {np.length < 8 ? ' (min 8 chars)' : ''}
                </>
              ) : (
                'Use at least 8 characters with both letters and numbers — add symbols for a stronger password.'
              )}
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="teal" size="sm" onClick={() => void submitChangePassword()} disabled={busy}>
              <LockKeyhole className="size-3.5" /> {busy ? 'Updating…' : 'Update Password'}
            </Button>
            {!forced && (
              <Button asChild variant="outline" size="sm">
                <Link to="/forgot-password">
                  <KeyRound className="size-3.5" /> Forgot current password?
                </Link>
              </Button>
            )}
          </div>
        </Card>

        <Card>
          <h3 className="mb-2.5 text-sm font-extrabold text-ink">Security Status</h3>
          <div className="mb-3 flex flex-wrap gap-2.5">
            <StatMini
              label="Password Storage"
              value={
                <span className="text-[13px]">
                  <Badge variant="green">PBKDF2-SHA256</Badge>
                </span>
              }
            />
            <StatMini
              label="Session Expiry"
              value={<span className="text-[13px]">{profile?.session_expires_at || '24h sliding'}</span>}
            />
            <StatMini label="Login Rate Limit" value={<span className="text-[13px]">5 attempts / 15 min</span>} />
          </div>
          <div className="text-[11.5px] leading-[1.7] text-muted">
            • Current password is verified against the stored hash before any change.
            <br />
            • Password must be at least 8 characters and include both letters and numbers.
            <br />
            • Changing your password signs out every other session/device; this session stays active.
            <br />
            • Forgot current password? Use the reset option (code delivered by email only).
          </div>
        </Card>
      </div>
    </>
  )
}

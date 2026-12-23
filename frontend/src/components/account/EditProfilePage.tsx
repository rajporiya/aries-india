import { useEffect, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { ArrowLeft, LockKeyhole, Save } from 'lucide-react'
import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth'
import { toast } from '@/stores/ui'
import { PageHeader } from '@/components/shared/PageHeader'
import { FormGrid } from '@/components/shared/Primitives'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

interface EditProfileData {
  username?: string
  role?: string
  account_type?: string
  [key: string]: unknown
}

export function EditProfilePage() {
  const navigate = useNavigate()
  const [data, setData] = useState<EditProfileData | null>(null)
  const [form, setForm] = useState({ name: '', email: '', phone: '' })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    void (async () => {
      const d = await api('/profile')
      if (cancelled) return
      if (d && d.Status && d.Data) {
        const u = d.Data
        setData(u)
        setForm({
          name: String(u.name || ''),
          email: String(u.email || ''),
          phone: String(u.phone || ''),
        })
        setErrorMsg('')
      } else {
        setErrorMsg(d?.message || 'Unable to load profile')
      }
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  async function saveEditProfile() {
    if (saving || !data) return
    setSaving(true)
    const d = await api('/profile', 'PUT', { name: form.name, email: form.email, phone: form.phone })
    setSaving(false)
    if (d && d.Status) {
      const cur = useAuthStore.getState().user
      if (cur && d.Data) useAuthStore.getState().updateUser({ ...cur, ...d.Data })
      toast(d.message || 'Profile updated', 'success')
      await navigate({ to: '/user/profile' })
    } else {
      toast(d?.message || 'Failed to update profile', 'error')
    }
  }

  return (
    <>
      <PageHeader
        title="Edit Profile"
        sub="Update your personal contact details — username, role and plan are managed by the admin"
        actions={
          <Button asChild variant="outline" size="sm">
            <Link to="/user/profile">
              <ArrowLeft className="size-3.5" /> My Profile
            </Link>
          </Button>
        }
      />

      {!data ? (
        <div className="max-w-[760px] rounded-[14px] border border-line bg-card p-10 text-center shadow-card">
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
      ) : (
        <Card className="max-w-[760px]">
          <FormGrid>
            <Field label="Username (read-only)">
              <Input value={String(data.username || '')} disabled readOnly />
            </Field>
            <Field label="Role (read-only)">
              <Input value={String(data.role || '')} disabled readOnly />
            </Field>
            <Field label="Full Name" required>
              <Input
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Your full name"
                autoComplete="name"
              />
            </Field>
            <Field label="Email">
              <Input
                type="email"
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                placeholder="you@email.com"
                autoComplete="email"
              />
            </Field>
            <Field label="Phone">
              <Input
                value={form.phone}
                onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                placeholder="Mobile number"
                autoComplete="tel"
              />
            </Field>
            <Field label="Account Type (read-only)">
              <Input value={String(data.account_type || '')} disabled readOnly />
            </Field>
          </FormGrid>

          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="teal" size="sm" onClick={() => void saveEditProfile()} disabled={saving}>
              <Save className="size-3.5" /> {saving ? 'Saving…' : 'Save Profile'}
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/user/change-password">
                <LockKeyhole className="size-3.5" /> Change Password
              </Link>
            </Button>
          </div>
          <div className="mt-2.5 text-[11.5px] text-muted">
            Changes to name/email/phone take effect immediately across the panel (topbar, sidebar, invoice emails &amp;
            alerts).
          </div>
        </Card>
      )}
    </>
  )
}

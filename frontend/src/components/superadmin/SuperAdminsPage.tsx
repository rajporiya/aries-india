import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Pencil, Plus, Trash2, UserCog } from 'lucide-react'
import { api } from '@/lib/api'
import { shortDT } from '@/lib/utils'
import { confirmDialog, toast } from '@/stores/ui'
import { PageHeader } from '@/components/shared/PageHeader'
import { KpiCard, KpiGrid, SearchBar, SearchInput } from '@/components/shared/Primitives'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect } from '@/components/ui/input'
import { Modal } from '@/components/ui/dialog'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { EmptyRow, LoadingCard, NUM_TD, NUM_TH, RoleBadge } from './shared'

interface AdminFormState {
  role: string
  username: string
  name: string
  password: string
  email: string
  phone: string
}

function AdminModal({ admin, onClose, onSaved }: { admin: any | null; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState<AdminFormState>(() => ({
    role: admin?.role === 'subadmin' ? 'subadmin' : 'admin',
    username: admin?.username || '',
    name: admin?.name || '',
    password: '',
    email: admin?.email || '',
    phone: admin?.phone || '',
  }))
  const [saving, setSaving] = useState(false)

  const set = <K extends keyof AdminFormState>(key: K, value: AdminFormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }))

  async function submit(e?: FormEvent) {
    e?.preventDefault()
    if (saving) return
    setSaving(true)
    const body: Record<string, unknown> = {
      role: form.role,
      name: form.name,
      email: form.email,
      phone: form.phone,
    }
    if (admin) {
      body.id = admin.id
      if (form.password) body.password = form.password
    } else {
      body.username = form.username
      body.password = form.password
    }
    const d = await api('/superadmin/admins', 'POST', body)
    setSaving(false)
    if (d && d.Status) {
      toast(d.message || 'Saved', 'success')
      onSaved()
    } else {
      toast((d && d.message) || 'Failed to save admin', 'error')
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={
        admin ? (
          <>
            <Pencil className="size-4 text-teal" /> Edit {admin.role} — @{admin.username}
          </>
        ) : (
          <>
            <Plus className="size-4 text-teal" /> Add Admin / SubAdmin
          </>
        )
      }
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="sa-admin-form" variant="teal" size="sm" disabled={saving}>
            {admin ? 'Save Changes' : 'Create Account'}
          </Button>
        </>
      }
    >
      <form id="sa-admin-form" className="grid grid-cols-1 gap-x-3.5 gap-y-3 md:grid-cols-2" onSubmit={submit}>
        <Field label="Role *">
          <NativeSelect value={form.role} onChange={(e) => set('role', e.target.value)}>
            <option value="admin">Admin — full panel access</option>
            <option value="subadmin">SubAdmin — manages own clients</option>
          </NativeSelect>
        </Field>
        <Field label="Username *" htmlFor="sa-admin-username">
          <Input
            id="sa-admin-username"
            value={form.username}
            onChange={(e) => set('username', e.target.value)}
            disabled={!!admin}
            placeholder="e.g. reseller_ravi"
            autoComplete="off"
          />
        </Field>
        <Field label="Full Name" htmlFor="sa-admin-name">
          <Input
            id="sa-admin-name"
            value={form.name}
            onChange={(e) => set('name', e.target.value)}
            placeholder="Display name"
          />
        </Field>
        <Field label={admin ? 'Password (leave blank to keep)' : 'Password *'} htmlFor="sa-admin-password">
          <Input
            id="sa-admin-password"
            type="password"
            value={form.password}
            onChange={(e) => set('password', e.target.value)}
            placeholder="Min 4 characters"
            autoComplete="new-password"
          />
        </Field>
        <Field label="Email" htmlFor="sa-admin-email">
          <Input
            id="sa-admin-email"
            type="email"
            value={form.email}
            onChange={(e) => set('email', e.target.value)}
            autoComplete="off"
          />
        </Field>
        <Field label="Phone" htmlFor="sa-admin-phone">
          <Input id="sa-admin-phone" value={form.phone} onChange={(e) => set('phone', e.target.value)} />
        </Field>
        <div className="text-[11.5px] leading-relaxed text-muted md:col-span-2">
          {admin
            ? 'Updating the password signs this account out of its current session.'
            : 'New admin accounts can sign in immediately. Use Admin Permissions to restrict modules per account.'}
        </div>
      </form>
    </Modal>
  )
}

export function SuperAdminsPage() {
  const [admins, setAdmins] = useState<any[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [modal, setModal] = useState<{ admin: any | null } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    const d = await api('/superadmin/admins')
    setAdmins(d && d.Status ? d.Data || [] : null)
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const list = admins || []

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase()
    if (!term) return list
    return list.filter((a) =>
      [a.username, a.name, a.role, a.email, a.phone].some((v) => String(v || '').toLowerCase().includes(term)),
    )
  }, [list, search])

  const counts = useMemo(
    () => ({
      total: list.length,
      admins: list.filter((a) => a.role === 'admin').length,
      subadmins: list.filter((a) => a.role === 'subadmin').length,
      superadmins: list.filter((a) => a.role === 'superadmin').length,
    }),
    [list],
  )

  function deleteAdmin(id: number, username: string) {
    confirmDialog(
      'Delete admin account?',
      <>
        Delete <b>@{username}</b>? Its sessions and API keys are revoked. This cannot be undone.
      </>,
      async () => {
        const d = await api('/superadmin/admins/' + id, 'DELETE')
        if (d && d.Status) {
          toast(d.message || 'Deleted', 'success')
          await load()
        } else {
          toast((d && d.message) || 'Delete failed', 'error')
        }
      },
      'Delete Account',
    )
  }

  if (!admins) {
    return (
      <>
        <PageHeader title="Manage Admins" crumb="Manage Admins" />
        <LoadingCard text={loading ? 'Loading admin accounts…' : 'Unable to load admin accounts.'} />
      </>
    )
  }

  return (
    <>
      <PageHeader
        title="Manage Admins"
        crumb="Manage Admins"
        sub="Create and manage Admin and SubAdmin accounts. Give each account a SuperAdmin, Admin or SubAdmin role, reset passwords and control reseller access."
        actions={
          <Button variant="teal" size="sm" onClick={() => setModal({ admin: null })}>
            <Plus className="size-3.5" /> Add Admin
          </Button>
        }
      />

      <KpiGrid>
        <KpiCard tone="blue" label="Total Staff" value={counts.total} sub="Admin + SubAdmin + SuperAdmin" />
        <KpiCard tone="teal" label="Admins" value={counts.admins} sub="Full admin accounts" />
        <KpiCard tone="indigo" label="SubAdmins" value={counts.subadmins} sub="Reseller accounts" />
        <KpiCard tone="amber" label="SuperAdmin" value={counts.superadmins} sub="Protected owner account" />
      </KpiGrid>

      <SearchBar>
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search admin username, role, email..."
          className="max-w-[420px]"
        />
      </SearchBar>

      <div className="overflow-auto rounded-xl border border-line bg-card shadow-card">
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>ACCOUNT</TH>
              <TH>ROLE</TH>
              <TH>CONTACT</TH>
              <TH className={NUM_TH}>CLIENTS</TH>
              <TH className={NUM_TH}>RESTRICTED MODULES</TH>
              <TH className={NUM_TH}>API KEYS</TH>
              <TH>CREATED</TH>
              <TH>ACTIONS</TH>
            </TR>
          </THead>
          <TBody>
            {filtered.map((a) => (
              <TR key={a.id}>
                <TD>
                  <b>@{a.username}</b>
                  <div className="text-[11.5px] text-muted">{a.name || ''}</div>
                </TD>
                <TD>
                  <RoleBadge role={a.role} />
                </TD>
                <TD className="text-[11.5px]">
                  {a.email || '—'}
                  <br />
                  {a.phone || ''}
                </TD>
                <TD className={NUM_TD}>{a.role === 'subadmin' ? a.assigned_clients ?? 0 : '—'}</TD>
                <TD className={NUM_TD}>{a.restricted_permissions || 0}</TD>
                <TD className={NUM_TD}>{a.api_keys || 0}</TD>
                <TD className="whitespace-nowrap text-[11.5px] text-muted">{shortDT(a.created_at)}</TD>
                <TD className="whitespace-nowrap">
                  {a.role === 'superadmin' ? (
                    <span className="text-[11.5px] text-muted">Protected</span>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <Button variant="outline" size="xs" onClick={() => setModal({ admin: a })}>
                        <Pencil className="size-3" /> Edit
                      </Button>
                      <Button variant="dangerSoft" size="xs" onClick={() => deleteAdmin(a.id, a.username)}>
                        <Trash2 className="size-3" /> Delete
                      </Button>
                    </div>
                  )}
                </TD>
              </TR>
            ))}
            {filtered.length === 0 && (
              <EmptyRow
                colSpan={8}
                icon={<UserCog />}
                title={search.trim() ? 'No admin accounts match your search' : 'No admin accounts'}
              />
            )}
          </TBody>
        </Table>
      </div>

      {modal && (
        <AdminModal
          admin={modal.admin}
          onClose={() => setModal(null)}
          onSaved={() => {
            setModal(null)
            void load()
          }}
        />
      )}
    </>
  )
}

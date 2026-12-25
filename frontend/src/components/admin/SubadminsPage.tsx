import { useCallback, useEffect, useMemo, useState } from 'react'
import { RefreshCw, UserCog, UserPlus } from 'lucide-react'
import { api } from '@/lib/api'
import { shortDate } from '@/lib/utils'
import { toast } from '@/stores/ui'
import { EmptyState, PageHeader } from '@/components/shared/PageHeader'
import { SearchInput } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Table, TableWrap, TBody, TD, TH, THead, TR } from '@/components/ui/table'

interface SubadminForm {
  username: string
  name: string
  email: string
  phone: string
  password: string
}

const EMPTY_FORM: SubadminForm = { username: '', name: '', email: '', phone: '', password: '' }

export function SubadminsPage() {
  const [rows, setRows] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')

  const [modalOpen, setModalOpen] = useState(false)
  const [form, setForm] = useState<SubadminForm>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    const d = await api('/subadmins')
    if (!d || d.Status === false) {
      setError(d?.message || 'Unable to load subadmins.')
      setLoading(false)
      return
    }
    setRows(d.Data || [])
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return rows
    return rows.filter((s) => `${s.name || ''} ${s.username || ''} ${s.email || ''}`.toLowerCase().includes(q))
  }, [rows, search])

  function openSubadminModal() {
    setForm(EMPTY_FORM)
    setSaving(false)
    setModalOpen(true)
  }

  function setField<K extends keyof SubadminForm>(key: K, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  async function saveSubadmin() {
    if (saving) return
    const username = form.username.trim()
    if (!username) {
      toast('Username is required', 'error')
      return
    }
    if (username.length < 3 || username.length > 30 || !/^[a-zA-Z0-9._-]+$/.test(username)) {
      toast('Username must be 3-30 characters — letters, numbers, dot, dash or underscore only (no spaces)', 'error')
      return
    }
    const email = form.email.trim()
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast('Enter a valid email address', 'error')
      return
    }
    setSaving(true)
    const d = await api('/addSubadmin', 'POST', { ...form, username, email })
    setSaving(false)
    if (d && d.Status) {
      toast(d.message || 'Subadmin created', 'success')
      setModalOpen(false)
      await load()
    } else {
      toast(d?.message || 'Failed', 'error')
    }
  }

  return (
    <>
      <PageHeader
        title="Subadmins"
        crumb="Subadmins"
        sub="Manage sub-admin accounts and their client counts"
        actions={
          <Button variant="primary" size="sm" onClick={openSubadminModal}>
            <UserPlus className="size-3.5" /> Add Subadmin
          </Button>
        }
      />

      {loading && !rows.length && !error ? (
        <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">Loading subadmins…</div>
      ) : error && !rows.length ? (
        <div className="rounded-[14px] border border-line bg-card p-10 text-center shadow-card">
          <div className="text-[13.5px] font-bold text-ink2">Unable to load subadmins</div>
          <div className="mt-1 text-xs text-muted">{error}</div>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => void load()}>
            <RefreshCw className="size-3.5" /> Retry
          </Button>
        </div>
      ) : (
        <>
          <div className="mb-3 rounded-[14px] border border-line bg-card px-3.5 py-3 shadow-card">
            <div className="flex flex-wrap items-center gap-3">
              <SearchInput value={search} onChange={setSearch} placeholder="Search subadmins..." />
              <span className="text-[11.5px] text-muted">
                {search.trim() ? `Showing ${filtered.length} of ${rows.length} subadmins` : 'Showing all subadmins'}
              </span>
            </div>
          </div>

          <TableWrap>
            <Table className="min-w-[760px]">
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>#</TH>
                  <TH>SUBADMIN</TH>
                  <TH>EMAIL</TH>
                  <TH>PHONE</TH>
                  <TH>CLIENTS</TH>
                  <TH>CREATED</TH>
                </TR>
              </THead>
              <TBody>
                {filtered.length ? (
                  filtered.map((s, i) => (
                    <TR key={s.id ?? s.username}>
                      <TD>{i + 1}</TD>
                      <TD>
                        <b className="text-ink">{s.name}</b>
                        <div className="text-[11.5px] text-muted">@{s.username}</div>
                      </TD>
                      <TD>{s.email || '-'}</TD>
                      <TD>{s.phone || '-'}</TD>
                      <TD>
                        <Badge variant="teal">{s.clients} clients</Badge>
                      </TD>
                      <TD className="whitespace-nowrap">{shortDate(s.created_at)}</TD>
                    </TR>
                  ))
                ) : (
                  <TR className="hover:bg-transparent">
                    <TD colSpan={6} className="border-b-0 px-3 py-4">
                      <EmptyState
                        icon={<UserCog />}
                        title={search.trim() ? 'No subadmins match your search' : 'No subadmins yet'}
                        sub={search.trim() ? 'Try a different search term.' : undefined}
                      />
                    </TD>
                  </TR>
                )}
              </TBody>
            </Table>
          </TableWrap>
        </>
      )}

      <Modal
        open={modalOpen}
        onClose={() => {
          if (!saving) setModalOpen(false)
        }}
        title={
          <>
            <UserPlus className="size-4 text-teal" /> Add Subadmin
          </>
        }
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setModalOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button variant="teal" size="sm" onClick={() => void saveSubadmin()} disabled={saving}>
              {saving ? 'Creating…' : 'Create Subadmin'}
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-x-3.5 gap-y-3 md:grid-cols-2">
          <Field label="Username" required>
            <Input
              value={form.username}
              placeholder="e.g. subadmin2"
              autoComplete="off"
              onChange={(e) => setField('username', e.target.value)}
            />
          </Field>
          <Field label="Full Name">
            <Input value={form.name} placeholder="Name" autoComplete="off" onChange={(e) => setField('name', e.target.value)} />
          </Field>
          <Field label="Email">
            <Input type="email" value={form.email} autoComplete="off" onChange={(e) => setField('email', e.target.value)} />
          </Field>
          <Field label="Phone">
            <Input value={form.phone} autoComplete="off" onChange={(e) => setField('phone', e.target.value)} />
          </Field>
          <Field label="Password" className="col-span-full">
            <Input
              type="text"
              value={form.password}
              placeholder="Leave blank to auto-generate"
              autoComplete="off"
              onChange={(e) => setField('password', e.target.value)}
            />
          </Field>
        </div>
      </Modal>
    </>
  )
}

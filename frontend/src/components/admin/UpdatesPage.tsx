import { useCallback, useEffect, useState } from 'react'
import { Megaphone, Plus, RefreshCw } from 'lucide-react'
import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth'
import { toast } from '@/stores/ui'
import { EmptyState, PageHeader } from '@/components/shared/PageHeader'
import { FormGrid, FormSectionTitle } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input, Textarea } from '@/components/ui/input'
import { Modal } from '@/components/ui/dialog'

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const EMPTY_FORM = { title: '', version: 'v2.5.0', description: '' }

function parseUpdateDate(raw: unknown) {
  const dt = String(raw || '').slice(0, 10)
  const day = dt.slice(8, 10) || '01'
  const mon = MONTHS[Number(dt.slice(5, 7)) - 1] || 'DEC'
  return { dt: dt || '—', day, mon }
}

export function UpdatesPage() {
  const user = useAuthStore((s) => s.user)
  const role = user?.role || 'user'
  // Legacy only shows Publish Update to the Admin role (SuperAdmin can view the timeline).
  const canPublish = role === 'admin'

  const [updates, setUpdates] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  const [publishOpen, setPublishOpen] = useState(false)
  const [form, setForm] = useState(EMPTY_FORM)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const d = await api('/updates')
      if (d && d.Status) {
        setUpdates(Array.isArray(d.Data) ? d.Data : [])
        setLoadError('')
      } else {
        setLoadError(d?.message || 'Unable to load updates.')
      }
    } catch {
      setLoadError('Unable to load updates.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  function openPublish() {
    setForm({ ...EMPTY_FORM })
    setPublishOpen(true)
  }

  async function saveUpdate() {
    const title = form.title.trim()
    if (!title) {
      toast('Title is required', 'error')
      return
    }
    setSaving(true)
    try {
      const d = await api('/updates', 'POST', {
        title,
        version: form.version.trim() || 'v1.0.0',
        description: form.description.trim(),
      })
      if (d && d.Status) {
        toast('Update published', 'success')
        setPublishOpen(false)
        await load()
      } else {
        toast(d?.message || 'Failed', 'error')
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <PageHeader
        title="Release & Updates"
        crumb="Release & Updates"
        sub="Product releases, new features and announcements"
        actions={
          canPublish ? (
            <Button variant="primary" onClick={openPublish}>
              <Plus className="size-4" /> Publish Update
            </Button>
          ) : undefined
        }
      />

      {loading && updates.length === 0 ? (
        <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">Loading updates…</div>
      ) : loadError && updates.length === 0 ? (
        <div className="rounded-[14px] border border-line bg-card p-10 text-center shadow-card">
          <div className="text-[13.5px] font-bold text-ink2">{loadError}</div>
          <div className="mt-1 text-xs text-muted">Could not load updates from the server.</div>
          <Button variant="teal" size="sm" className="mt-3" onClick={() => void load()}>
            <RefreshCw className="size-3.5" /> Retry
          </Button>
        </div>
      ) : (
        <>
          {loadError && (
            <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.5px] font-semibold text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200">
              {loadError} — showing the last loaded updates.
            </div>
          )}

          {updates.length ? (
            <div className="flex flex-col gap-3">
              {updates.map((u, i) => {
                const { dt, day, mon } = parseUpdateDate(u.created_at)
                return (
                  <div key={u.id ?? i} className="flex gap-3.5 rounded-xl border border-line bg-card px-4 py-[14px] shadow-card">
                    <div className="h-max w-[68px] shrink-0 rounded-[10px] border border-teal-200 bg-teal-50 px-1 py-2 text-center dark:border-teal-400/25 dark:bg-teal/10">
                      <div className="text-lg font-extrabold leading-[1.1] text-teal-d">{day}</div>
                      <div className="text-[10px] font-bold uppercase text-teal-d">{mon}</div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <h4 className="mb-1 flex flex-wrap items-center gap-2 text-sm font-extrabold text-ink">
                        {u.title}
                        {u.version && <Badge variant="teal">{u.version}</Badge>}
                      </h4>
                      {u.description && (
                        <p className="whitespace-pre-line break-words text-[12.3px] leading-relaxed text-ink2">{u.description}</p>
                      )}
                      <div className="mt-2 text-[11.5px] text-muted">Published {dt}</div>
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="rounded-[14px] border border-line bg-card shadow-card">
              <EmptyState
                icon={<Megaphone />}
                title="No updates yet"
                sub="Product releases, new features and announcements will appear here."
              />
            </div>
          )}
        </>
      )}

      {/* Admin: Publish Update modal */}
      <Modal
        open={publishOpen}
        onClose={() => {
          if (!saving) setPublishOpen(false)
        }}
        size="lg"
        title={
          <>
            <Megaphone className="size-4 text-teal" /> Publish Update
          </>
        }
        footer={
          <>
            <Button variant="outline" size="sm" disabled={saving} onClick={() => setPublishOpen(false)}>
              Cancel
            </Button>
            <Button variant="teal" size="sm" disabled={saving} onClick={() => void saveUpdate()}>
              {saving ? 'Publishing…' : 'Publish'}
            </Button>
          </>
        }
      >
        <FormGrid>
          <Field label="Title" required className="md:col-span-2">
            <Input
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Update title"
            />
          </Field>
          <FormSectionTitle>Release Details</FormSectionTitle>
          <Field label="Version">
            <Input
              value={form.version}
              onChange={(e) => setForm({ ...form, version: e.target.value })}
              placeholder="v2.5.0"
            />
          </Field>
          <Field label="Description" className="md:col-span-2">
            <Textarea
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="What changed in this release?"
            />
          </Field>
        </FormGrid>
        <div className="mt-2 text-[11.5px] text-muted">Published date is recorded automatically when you publish.</div>
      </Modal>
    </>
  )
}

import { useEffect, useState } from 'react'
import { Loader2, Plus, Tag, Tags } from 'lucide-react'
import { api } from '@/lib/api'
import { shortDate } from '@/lib/utils'
import { toast } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'
import { EmptyState, PageHeader } from '@/components/shared/PageHeader'
import { SearchInput, TagChip } from '@/components/shared/Primitives'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Table, TableWrap, TBody, TD, TH, THead, TR } from '@/components/ui/table'

interface TagRow {
  id: number
  name: string
  created_by?: string
  created_at?: string
  [key: string]: any
}

function AddTagModal({
  onClose,
  onSaved,
}: {
  onClose: () => void
  onSaved: () => void | Promise<void>
}) {
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)

  async function save() {
    if (saving) return
    setSaving(true)
    const d = await api('/ChartingStretegyTag', 'POST', { Strategytag: name.trim() })
    setSaving(false)
    if (d && d.Status) {
      toast(d.message || 'Tag saved', 'success')
      await onSaved()
    } else toast((d && d.message) || 'Failed', 'error')
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title={
        <>
          <Tag className="size-4 text-teal" /> Add Strategy Tag
        </>
      }
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="teal" size="sm" onClick={() => void save()} disabled={saving}>
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : null}
            Save Tag
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <Field label="Strategy Tag *">
          <Input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Enter Strategy Tag (min 3 characters)"
          />
        </Field>
      </form>
    </Modal>
  )
}

export function StrategyTagPage() {
  const role = useAuthStore((s) => s.user?.role)
  const canAdd = role === 'admin' || role === 'superadmin'

  const [tags, setTags] = useState<TagRow[]>([])
  const [loaded, setLoaded] = useState(false)
  const [search, setSearch] = useState('')
  const [modalOpen, setModalOpen] = useState(false)

  async function loadTags() {
    const d = await api('/StrategyTag')
    if (!d) {
      setLoaded(true)
      return
    }
    setTags(Array.isArray(d.Data) ? d.Data : [])
    if (d.Status === false) toast(d.message || 'Failed to load strategy tags', 'error')
    setLoaded(true)
  }

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const d = await api('/StrategyTag')
      if (cancelled) return
      if (d) {
        setTags(Array.isArray(d.Data) ? d.Data : [])
        if (d.Status === false) toast(d.message || 'Failed to load strategy tags', 'error')
      }
      setLoaded(true)
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const q = search.toLowerCase().trim()
  const rows = tags.filter((t) => !q || `${t.name || ''} ${t.created_by || ''}`.toLowerCase().includes(q))

  return (
    <>
      <PageHeader
        title="Strategy Tag"
        crumb="Strategy Tag"
        sub="Tags used to group signals and filter Trade History"
        actions={
          canAdd ? (
            <Button variant="primary" onClick={() => setModalOpen(true)}>
              <Plus className="size-4" /> Add Strategy Tag
            </Button>
          ) : undefined
        }
      />

      <div className="mb-3.5 rounded-[14px] border border-line bg-card px-3.5 py-3 shadow-card">
        <SearchInput value={search} onChange={setSearch} placeholder="Search tags..." className="max-w-[360px]" />
      </div>

      <TableWrap>
        <Table className="min-w-[560px]">
          <THead>
            <TR className="hover:bg-transparent">
              <TH className="w-[60px]">#</TH>
              <TH>TAG</TH>
              <TH>CREATED BY</TH>
              <TH>CREATED</TH>
            </TR>
          </THead>
          <TBody>
            {!loaded ? (
              <TR className="hover:bg-transparent">
                <TD colSpan={4} className="border-b-0 py-8 text-center text-muted">
                  <Loader2 className="mx-auto mb-2 size-5 animate-spin text-teal" />
                  Loading strategy tags…
                </TD>
              </TR>
            ) : !rows.length ? (
              <TR className="hover:bg-transparent">
                <TD colSpan={4} className="border-b-0 p-0">
                  <EmptyState
                    icon={<Tags />}
                    title={tags.length ? 'No tags match your search' : 'No strategy tags yet'}
                    sub={tags.length ? 'Try a different search term.' : canAdd ? 'Click "+ Add Strategy Tag" to create your first tag.' : undefined}
                  />
                </TD>
              </TR>
            ) : (
              rows.map((t, i) => (
                <TR key={t.id ?? i}>
                  <TD className="text-muted">{i + 1}</TD>
                  <TD>
                    <TagChip>
                      <Tag className="mr-1 size-3" /> {t.name}
                    </TagChip>
                  </TD>
                  <TD>{t.created_by || 'admin'}</TD>
                  <TD className="whitespace-nowrap">{shortDate(t.created_at)}</TD>
                </TR>
              ))
            )}
          </TBody>
        </Table>
      </TableWrap>

      {modalOpen && (
        <AddTagModal
          onClose={() => setModalOpen(false)}
          onSaved={async () => {
            setModalOpen(false)
            await loadTags()
          }}
        />
      )}
    </>
  )
}

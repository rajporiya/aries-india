import { useCallback, useEffect, useState } from 'react'
import { Save, ShieldCheck } from 'lucide-react'
import { api } from '@/lib/api'
import { toast } from '@/stores/ui'
import { PageHeader, EmptyState } from '@/components/shared/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { PillTabs } from '@/components/ui/tabs'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { LoadingCard } from './shared'

interface PermModule {
  id: string
  label: string
}

interface Perm {
  view: boolean
  edit: boolean
}

type PermMatrix = Record<string, Record<string, Perm>>

function buildMatrix(modules: PermModule[], serverMatrix: PermMatrix, userId: number | null): Record<string, Perm> {
  const srv = (userId != null && serverMatrix[String(userId)]) || {}
  const out: Record<string, Perm> = {}
  for (const m of modules) {
    const r = srv[m.id]
    out[m.id] = r ? { view: !!r.view, edit: !!r.edit } : { view: true, edit: true }
  }
  return out
}

// Legacy kept the selected staff member in PAGE.perm.userId between visits.
let lastSelectedUserId: number | null = null

export function PermissionsPage() {
  const [modules, setModules] = useState<PermModule[] | null>(null)
  const [staff, setStaff] = useState<any[]>([])
  const [serverMatrix, setServerMatrix] = useState<PermMatrix>({})
  const [userId, setUserId] = useState<number | null>(lastSelectedUserId)
  const [matrix, setMatrix] = useState<Record<string, Perm>>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async (preferredUserId?: number | null) => {
    setLoading(true)
    const d = await api('/permissions')
    if (d && d.Status) {
      const mods: PermModule[] = d.modules || []
      const st: any[] = d.staff || []
      const sm: PermMatrix = d.matrix || {}
      const wanted = preferredUserId != null ? preferredUserId : lastSelectedUserId
      const next = wanted != null && st.some((s) => s.id === wanted) ? Number(wanted) : (st[0]?.id ?? null)
      setModules(mods)
      setStaff(st)
      setServerMatrix(sm)
      setUserId(next)
      lastSelectedUserId = next
      setMatrix(buildMatrix(mods, sm, next))
    } else {
      setModules(null)
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  function pickUser(id: number) {
    lastSelectedUserId = id
    setUserId(id)
    setMatrix(buildMatrix(modules || [], serverMatrix, id))
  }

  function toggle(mod: string, kind: 'view' | 'edit', val: boolean) {
    setMatrix((prev) => {
      const cur = prev[mod]
      if (!cur) return prev
      const next: Perm = { ...cur, [kind]: !!val }
      if (kind === 'edit' && val) next.view = true
      if (kind === 'view' && !val) next.edit = false
      return { ...prev, [mod]: next }
    })
  }

  async function savePermissions() {
    if (!modules || !userId || saving) return
    setSaving(true)
    const perms: Record<string, Perm> = {}
    modules.forEach((m) => {
      perms[m.id] = matrix[m.id]
    })
    const d = await api('/permissions', 'PUT', { user_id: userId, permissions: perms })
    if (d && d.Status) {
      toast(d.message || 'Permissions saved', 'success')
      const g = await api('/permissions')
      if (g && g.Status) {
        const sm: PermMatrix = g.matrix || {}
        setServerMatrix(sm)
        setMatrix(buildMatrix(modules, sm, userId))
      }
    } else {
      toast((d && d.message) || 'Failed to save permissions', 'error')
    }
    setSaving(false)
  }

  if (!modules) {
    return (
      <>
        <PageHeader title="Admin Permissions" crumb="Admin Permissions" />
        <LoadingCard text={loading ? 'Loading permissions…' : 'Unable to load permissions.'} />
      </>
    )
  }

  const target = staff.find((s) => s.id === userId) || null

  return (
    <>
      <PageHeader
        title="Admin Permissions"
        crumb="Admin Permissions"
        sub="AdminPermission — control which modules each Admin or SubAdmin can view or edit. SuperAdmin always has full access; accounts without explicit restrictions keep full access."
        actions={
          <Button variant="teal" size="sm" onClick={() => void savePermissions()} disabled={saving}>
            <Save className="size-3.5" /> Save Permissions
          </Button>
        }
      />

      <Card className="mb-4">
        <CardHeader>
          <CardTitle>Select Staff Account</CardTitle>
        </CardHeader>
        {staff.length ? (
          <PillTabs
            items={staff.map((s) => ({ key: String(s.id), label: `@${s.username}`, count: s.role }))}
            value={userId != null ? String(userId) : ''}
            onChange={(key) => pickUser(Number(key))}
            className="mb-0"
          />
        ) : (
          <span className="text-[11.5px] text-muted">No admin or subadmin accounts</span>
        )}
      </Card>

      <div className="min-w-0 overflow-hidden rounded-[14px] border border-line bg-card shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <b className="text-[12.5px] font-extrabold text-ink">
            Module Matrix{' '}
            {target ? `— ${target.name || target.username} (@${target.username}) · ${target.role}` : ''}
          </b>
          <span className="text-[11.5px] text-muted">View = GET access · Edit = create / update / delete actions</span>
        </div>

        {target ? (
          <div className="overflow-auto">
            <Table>
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>MODULE</TH>
                  <TH className="text-center">CAN VIEW</TH>
                  <TH className="text-center">CAN EDIT</TH>
                  <TH>EFFECTIVE ACCESS</TH>
                </TR>
              </THead>
              <TBody>
                {modules.map((m) => {
                  const p = matrix[m.id] || { view: true, edit: true }
                  return (
                    <TR key={m.id}>
                      <TD>
                        <b>{m.label}</b>
                        <div className="font-mono text-[11.5px] text-muted">{m.id}</div>
                      </TD>
                      <TD className="text-center">
                        <div className="flex justify-center">
                          <Checkbox
                            checked={p.view}
                            onCheckedChange={(v) => toggle(m.id, 'view', v === true)}
                            aria-label={`${m.label} — can view`}
                          />
                        </div>
                      </TD>
                      <TD className="text-center">
                        <div className="flex justify-center">
                          <Checkbox
                            checked={p.edit}
                            onCheckedChange={(v) => toggle(m.id, 'edit', v === true)}
                            aria-label={`${m.label} — can edit`}
                          />
                        </div>
                      </TD>
                      <TD>
                        <Badge variant={p.view && p.edit ? 'green' : p.view ? 'amber' : 'red'}>
                          {p.view && p.edit ? 'Full access' : p.view ? 'View only' : 'Blocked'}
                        </Badge>
                      </TD>
                    </TR>
                  )
                })}
              </TBody>
            </Table>
          </div>
        ) : (
          <EmptyState
            icon={<ShieldCheck />}
            title="Create an admin or subadmin first"
            sub="Go to SuperAdmin → Manage Admins."
          />
        )}
      </div>

      <div className="mt-2.5 text-[11.5px] leading-relaxed text-muted">
        Access is enforced on the backend: a blocked view returns 403 PERMISSION_DENIED for that module; unchecking
        Edit still allows read-only access. Restrictions apply immediately to new requests.
      </div>
    </>
  )
}

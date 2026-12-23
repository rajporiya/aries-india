import { useCallback, useEffect, useMemo, useState } from 'react'
import { LifeBuoy, MessageSquare, Plus, RefreshCw } from 'lucide-react'
import { api } from '@/lib/api'
import { shortDT } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth'
import { toast } from '@/stores/ui'
import { EmptyState, PageHeader } from '@/components/shared/PageHeader'
import { SearchBar, SearchInput, SoftBox } from '@/components/shared/Primitives'
import { Badge, type BadgeVariant } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect, Textarea } from '@/components/ui/input'
import { Modal } from '@/components/ui/dialog'
import { Table, TableWrap, TBody, TD, TH, THead, TR } from '@/components/ui/table'

function ticketBadge(status: unknown): { variant: BadgeVariant; label: string } {
  const s = String(status || '')
  if (s === 'Open') return { variant: 'amber', label: 'Open' }
  if (s === 'Replied') return { variant: 'blue', label: 'Replied' }
  if (s === 'Closed') return { variant: 'green', label: 'Closed' }
  return { variant: 'gray', label: s || '—' }
}

export function TicketsPage() {
  const user = useAuthStore((s) => s.user)
  const role = user?.role || 'user'
  const isUser = role === 'user'

  const [tickets, setTickets] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [search, setSearch] = useState('')

  const [newOpen, setNewOpen] = useState(false)
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [savingNew, setSavingNew] = useState(false)

  const [replying, setReplying] = useState<any | null>(null)
  const [replyText, setReplyText] = useState('')
  const [replyStatus, setReplyStatus] = useState('Replied')
  const [savingReply, setSavingReply] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const d = await api('/tickets')
      if (d && d.Status) {
        setTickets(Array.isArray(d.Data) ? d.Data : [])
        setLoadError('')
      } else {
        setLoadError(d?.message || 'Unable to load tickets.')
      }
    } catch {
      setLoadError('Unable to load tickets.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return tickets
    return tickets.filter((t) =>
      [t.username, t.subject, t.message, t.status, t.reply].some((v) => String(v || '').toLowerCase().includes(q)),
    )
  }, [tickets, search])

  function openNewTicket() {
    setSubject('')
    setMessage('')
    setNewOpen(true)
  }

  async function saveTicket() {
    const s = subject.trim()
    const m = message.trim()
    if (!s || !m) {
      toast('Subject and message are required', 'error')
      return
    }
    setSavingNew(true)
    try {
      const d = await api('/tickets', 'POST', { subject: s, message: m })
      if (d && d.Status) {
        toast('Ticket submitted', 'success')
        setNewOpen(false)
        await load()
      } else {
        toast(d?.message || 'Failed', 'error')
      }
    } finally {
      setSavingNew(false)
    }
  }

  function openTicketReply(t: any) {
    setReplying(t)
    setReplyText(t.reply || '')
    setReplyStatus(t.status === 'Open' ? 'Replied' : t.status || 'Replied')
  }

  async function saveTicketReply() {
    if (!replying) return
    setSavingReply(true)
    try {
      const d = await api('/tickets/reply', 'PUT', { id: replying.id, reply: replyText, status: replyStatus })
      if (d && d.Status) {
        toast('Ticket updated', 'success')
        setReplying(null)
        await load()
      } else {
        toast(d?.message || 'Failed', 'error')
      }
    } finally {
      setSavingReply(false)
    }
  }

  return (
    <>
      <PageHeader
        title="Tickets"
        crumb="Tickets"
        sub="Support tickets and replies"
        actions={
          isUser ? (
            <Button variant="primary" onClick={openNewTicket}>
              <Plus className="size-4" /> New Ticket
            </Button>
          ) : undefined
        }
      />

      {loading && tickets.length === 0 ? (
        <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">Loading tickets…</div>
      ) : loadError && tickets.length === 0 ? (
        <div className="rounded-[14px] border border-line bg-card p-10 text-center shadow-card">
          <div className="text-[13.5px] font-bold text-ink2">{loadError}</div>
          <div className="mt-1 text-xs text-muted">Could not load tickets from the server.</div>
          <Button variant="teal" size="sm" className="mt-3" onClick={() => void load()}>
            <RefreshCw className="size-3.5" /> Retry
          </Button>
        </div>
      ) : (
        <>
          {loadError && (
            <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.5px] font-semibold text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200">
              {loadError} — showing the last loaded tickets.
            </div>
          )}

          <SearchBar>
            <SearchInput value={search} onChange={setSearch} placeholder="Search tickets..." />
          </SearchBar>

          <TableWrap>
            <Table className="min-w-[760px]">
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>#</TH>
                  {!isUser && <TH>USER</TH>}
                  <TH>SUBJECT / MESSAGE</TH>
                  <TH>STATUS</TH>
                  <TH>REPLY</TH>
                  <TH>CREATED</TH>
                  {!isUser && <TH>ACTION</TH>}
                </TR>
              </THead>
              <TBody>
                {filtered.length ? (
                  filtered.map((t, i) => {
                    const st = ticketBadge(t.status)
                    return (
                      <TR key={t.id ?? i}>
                        <TD>{i + 1}</TD>
                        {!isUser && (
                          <TD>
                            <b className="text-ink">@{t.username}</b>
                          </TD>
                        )}
                        <TD className="min-w-[260px]">
                          <b className="text-ink">{t.subject}</b>
                          <div className="mt-0.5 whitespace-pre-line break-words text-[11.5px] text-muted">{t.message}</div>
                        </TD>
                        <TD>
                          <Badge variant={st.variant}>{st.label}</Badge>
                        </TD>
                        <TD className="max-w-[280px] text-[11.5px]">
                          {t.reply ? (
                            <span className="whitespace-pre-line break-words text-ink2">{t.reply}</span>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </TD>
                        <TD className="whitespace-nowrap text-[11.5px] text-muted">{shortDT(t.created_at)}</TD>
                        {!isUser && (
                          <TD className="whitespace-nowrap">
                            <Button variant="outline" size="xs" onClick={() => openTicketReply(t)}>
                              <MessageSquare className="size-3" /> Reply
                            </Button>
                          </TD>
                        )}
                      </TR>
                    )
                  })
                ) : (
                  <TR className="hover:bg-transparent">
                    <TD colSpan={isUser ? 5 : 7} className="px-0 py-0">
                      <EmptyState
                        icon={<LifeBuoy />}
                        title={tickets.length ? 'No tickets match your search' : 'No tickets yet'}
                        sub={
                          tickets.length
                            ? 'Try a different search term.'
                            : isUser
                              ? 'Click New Ticket to raise a support request.'
                              : 'Client support tickets will appear here.'
                        }
                      />
                    </TD>
                  </TR>
                )}
              </TBody>
            </Table>
          </TableWrap>
        </>
      )}

      {/* User: New Ticket modal */}
      <Modal
        open={newOpen}
        onClose={() => {
          if (!savingNew) setNewOpen(false)
        }}
        title={
          <>
            <LifeBuoy className="size-4 text-teal" /> New Ticket
          </>
        }
        footer={
          <>
            <Button variant="outline" size="sm" disabled={savingNew} onClick={() => setNewOpen(false)}>
              Cancel
            </Button>
            <Button variant="teal" size="sm" disabled={savingNew} onClick={() => void saveTicket()}>
              {savingNew ? 'Submitting…' : 'Submit Ticket'}
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3">
          <Field label="Subject" required>
            <Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Short subject" />
          </Field>
          <Field label="Message" required>
            <Textarea value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Describe your issue..." />
          </Field>
        </div>
      </Modal>

      {/* Staff: Reply modal */}
      <Modal
        open={!!replying}
        onClose={() => {
          if (!savingReply) setReplying(null)
        }}
        title={
          <>
            <MessageSquare className="size-4 text-teal" /> Reply — Ticket #{replying?.id ?? ''}
          </>
        }
        footer={
          <>
            <Button variant="outline" size="sm" disabled={savingReply} onClick={() => setReplying(null)}>
              Cancel
            </Button>
            <Button variant="teal" size="sm" disabled={savingReply} onClick={() => void saveTicketReply()}>
              {savingReply ? 'Sending…' : 'Send Reply'}
            </Button>
          </>
        }
      >
        {replying && (
          <>
            <SoftBox className="mb-3">
              <b className="text-ink">{replying.subject}</b>
              <div className="text-[11.5px] text-muted">
                @{replying.username} · {replying.created_at || '—'}
              </div>
              <div className="mt-2 whitespace-pre-line break-words text-[12.5px] text-ink2">{replying.message}</div>
            </SoftBox>
            <div className="grid grid-cols-1 gap-3">
              <Field label="Reply">
                <Textarea value={replyText} onChange={(e) => setReplyText(e.target.value)} placeholder="Write your reply..." />
              </Field>
              <Field label="Status">
                <NativeSelect value={replyStatus} onChange={(e) => setReplyStatus(e.target.value)}>
                  {['Replied', 'Open', 'Closed'].map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                  {!['Replied', 'Open', 'Closed'].includes(replyStatus) && <option value={replyStatus}>{replyStatus}</option>}
                </NativeSelect>
              </Field>
            </div>
          </>
        )}
      </Modal>
    </>
  )
}

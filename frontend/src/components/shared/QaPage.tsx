import { useCallback, useEffect, useState } from 'react'
import { Bug, Check, MessageCircleQuestion, RefreshCw, Send } from 'lucide-react'
import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth'
import { toast } from '@/stores/ui'
import { badgeToneForStatus, shortDT, type Role } from '@/lib/utils'
import { EmptyState, PageHeader } from '@/components/shared/PageHeader'
import { FormGrid, TagChip } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect, Textarea } from '@/components/ui/input'
import { PillTabs } from '@/components/ui/tabs'

const QA_CATEGORIES = ['General', 'Broker / API', 'Strategy Engine', 'Option Chain', 'Billing / Plans', 'Technical']
const BUG_MODULES = [
  'Panel UI',
  'Live Market',
  'Option Chain',
  'Engine Worker',
  'Broker / Live Orders',
  'Backtest',
  'AI Research',
  'Subscriptions / Payments',
  'Login / Account',
  'Other',
]
const BUG_SEVERITIES = ['Low', 'Medium', 'High', 'Critical']
const BUG_STATUSES = ['Open', 'In Progress', 'Resolved', 'Closed']
const QA_ANSWER_STATUSES = ['Answered', 'Closed', 'Open']

interface QaForm {
  subject: string
  category: string
  message: string
}

interface BugForm {
  title: string
  module: string
  severity: string
  description: string
  steps: string
}

const EMPTY_QA: QaForm = { subject: '', category: 'General', message: '' }
const EMPTY_BUG: BugForm = { title: '', module: 'Panel UI', severity: 'Medium', description: '', steps: '' }

export function QaPage() {
  const role = ((useAuthStore((s) => s.user)?.role || 'user') as Role)
  const isAdmin = role === 'admin' || role === 'superadmin'

  const [tab, setTab] = useState<'qa' | 'bugs'>('qa')
  const [loading, setLoading] = useState(true)

  const [threads, setThreads] = useState<any[]>([])
  const [bugs, setBugs] = useState<any[]>([])
  const [tsum, setTsum] = useState<any>({})
  const [bsum, setBsum] = useState<any>({})

  const [qaForm, setQaForm] = useState<QaForm>(EMPTY_QA)
  const [qaSubmitting, setQaSubmitting] = useState(false)

  const [bugForm, setBugForm] = useState<BugForm>(EMPTY_BUG)
  const [bugSubmitting, setBugSubmitting] = useState(false)

  const [answerThread, setAnswerThread] = useState<any | null>(null)
  const [answerForm, setAnswerForm] = useState({ answer: '', status: 'Answered' })
  const [answerSaving, setAnswerSaving] = useState(false)

  const [updateBug, setUpdateBug] = useState<any | null>(null)
  const [bugUpdForm, setBugUpdForm] = useState({ status: 'In Progress', resolution: '' })
  const [bugSaving, setBugSaving] = useState(false)

  const loadAll = useCallback(async () => {
    try {
      const [q, b] = await Promise.all([api<any>('/qa'), api<any>('/bugs')])
      if (q && q.Status) {
        setThreads(q.Data || [])
        setTsum(q.summary || {})
      }
      if (b && b.Status) {
        setBugs(b.Data || [])
        setBsum(b.summary || {})
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadAll()
  }, [loadAll])

  async function submitQuestion() {
    setQaSubmitting(true)
    const d = await api<any>('/qa', 'POST', {
      subject: qaForm.subject,
      category: qaForm.category,
      message: qaForm.message,
    })
    setQaSubmitting(false)
    if (d && d.Status) {
      toast(d.message || 'Question submitted', 'success')
      setQaForm(EMPTY_QA)
      await loadAll()
    } else {
      toast((d && d.message) || 'Failed to submit question', 'error')
    }
  }

  async function submitBug() {
    setBugSubmitting(true)
    const d = await api<any>('/bugs', 'POST', {
      title: bugForm.title,
      module: bugForm.module,
      severity: bugForm.severity,
      description: bugForm.description,
      steps: bugForm.steps,
    })
    setBugSubmitting(false)
    if (d && d.Status) {
      toast(d.message || 'Bug reported', 'success')
      setBugForm(EMPTY_BUG)
      await loadAll()
    } else {
      toast((d && d.message) || 'Failed to report bug', 'error')
    }
  }

  function openAnswer(t: any) {
    setAnswerThread(t)
    setAnswerForm({
      answer: t.answer || '',
      status: t.answer ? (t.status === 'Closed' ? 'Closed' : 'Answered') : 'Answered',
    })
  }

  async function saveAnswer() {
    if (!answerThread) return
    setAnswerSaving(true)
    const d = await api<any>('/qa/answer', 'PUT', {
      id: answerThread.id,
      answer: answerForm.answer,
      status: answerForm.status,
    })
    setAnswerSaving(false)
    if (d && d.Status) {
      toast(d.message || 'Q&A updated', 'success')
      setAnswerThread(null)
      await loadAll()
    } else {
      toast((d && d.message) || 'Failed', 'error')
    }
  }

  function openBugUpdate(b: any) {
    setUpdateBug(b)
    setBugUpdForm({ status: b.status || 'In Progress', resolution: b.resolution || '' })
  }

  async function saveBugUpdate() {
    if (!updateBug) return
    setBugSaving(true)
    const d = await api<any>('/bugs/update', 'PUT', {
      id: updateBug.id,
      status: bugUpdForm.status,
      resolution: bugUpdForm.resolution,
    })
    setBugSaving(false)
    if (d && d.Status) {
      toast(d.message || 'Bug updated', 'success')
      setUpdateBug(null)
      await loadAll()
    } else {
      toast((d && d.message) || 'Failed', 'error')
    }
  }

  return (
    <>
      <PageHeader
        title="Q&A and Report Bug"
        crumb="Q&A / Bugs"
        sub="Questions & answers and bug reporting with admin resolution workflow"
        actions={
          <>
            <Badge variant="teal">Support</Badge>
            <Button variant="outline" size="sm" onClick={() => loadAll()}>
              <RefreshCw className="size-3.5" /> Refresh
            </Button>
          </>
        }
      />

      <PillTabs
        value={tab}
        onChange={(k) => setTab(k === 'bugs' ? 'bugs' : 'qa')}
        items={[
          {
            key: 'qa',
            label: (
              <span className="inline-flex items-center gap-1">
                <MessageCircleQuestion className="size-3.5" /> Q&amp;A
              </span>
            ),
            count: threads.length,
          },
          {
            key: 'bugs',
            label: (
              <span className="inline-flex items-center gap-1">
                <Bug className="size-3.5" /> Report Bug
              </span>
            ),
            count: bugs.length,
          },
        ]}
      />

      {tab === 'qa' ? (
        <>
          <div className="mb-4 rounded-xl border border-line bg-card px-4 py-3.5 shadow-card">
            <div className="mb-3 text-[14px] font-extrabold text-ink">
              Ask a Question{' '}
              <span className="ml-1 text-[11.5px] font-medium text-muted">
                Support answers your platform, broker or strategy questions
              </span>
            </div>
            <FormGrid>
              <Field label="Subject" required>
                <Input
                  placeholder="e.g. How do I enable live orders?"
                  value={qaForm.subject}
                  onChange={(e) => setQaForm((f) => ({ ...f, subject: e.target.value }))}
                />
              </Field>
              <Field label="Category">
                <NativeSelect value={qaForm.category} onChange={(e) => setQaForm((f) => ({ ...f, category: e.target.value }))}>
                  {QA_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label="Question" required className="md:col-span-2">
                <Textarea rows={3} value={qaForm.message} onChange={(e) => setQaForm((f) => ({ ...f, message: e.target.value }))} />
              </Field>
            </FormGrid>
            <div className="mt-2.5">
              <Button variant="teal" size="sm" disabled={qaSubmitting} onClick={submitQuestion}>
                <Send className="size-3.5" /> {qaSubmitting ? 'Submitting…' : 'Submit Question'}
              </Button>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-line bg-card shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
              <b className="text-[12.5px] font-extrabold text-ink">Questions</b>
              <span className="text-[11.5px] text-muted">
                {loading
                  ? 'Loading…'
                  : `${tsum.open || 0} open · ${tsum.answered || 0} answered · ${tsum.closed || 0} closed`}
              </span>
            </div>
            {threads.length ? (
              <div className="space-y-2.5 p-3">
                {threads.map((t) => (
                  <div key={t.id} className="rounded-xl border border-line bg-card px-3.5 py-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <b className="text-[13px] font-bold text-ink">{t.subject}</b>
                        <TagChip>{t.category || 'General'}</TagChip>
                        <Badge variant={badgeToneForStatus(t.status)}>{t.status}</Badge>
                      </div>
                      <div className="text-[11.5px] text-muted">
                        @{t.username} · {shortDT(t.created_at)}
                      </div>
                    </div>
                    <div className="mt-2 whitespace-pre-line text-[12.8px] leading-relaxed text-ink2">{t.message}</div>
                    {t.answer ? (
                      <div className="mt-2.5 rounded-[10px] border border-teal/20 bg-teal/8 px-3 py-2.5 text-[12.5px] leading-relaxed text-ink2">
                        <div className="mb-1 flex flex-wrap items-center gap-1 text-[11.5px] font-extrabold text-teal-d">
                          <Check className="size-3.5" /> Answer
                          {t.answered_by ? `· ${t.answered_by}` : ''}
                          {t.answered_at ? `· ${shortDT(t.answered_at)}` : ''}
                        </div>
                        <div className="whitespace-pre-line">{t.answer}</div>
                      </div>
                    ) : null}
                    {isAdmin && t.status !== 'Closed' ? (
                      <div className="mt-2">
                        <Button variant="outline" size="xs" onClick={() => openAnswer(t)}>
                          {t.answer ? 'Update Answer' : 'Answer Question'}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<MessageCircleQuestion />}
                title="No questions yet"
                sub="Ask a question above and support will reply here."
              />
            )}
          </div>
        </>
      ) : (
        <>
          <div className="mb-4 rounded-xl border border-line bg-card px-4 py-3.5 shadow-card">
            <div className="mb-3 text-[14px] font-extrabold text-ink">
              Report a Bug{' '}
              <span className="ml-1 text-[11.5px] font-medium text-muted">
                Describe what went wrong — include steps so we can reproduce it
              </span>
            </div>
            <FormGrid>
              <Field label="Bug Title" required className="md:col-span-2">
                <Input
                  placeholder="e.g. Order button shows error"
                  value={bugForm.title}
                  onChange={(e) => setBugForm((f) => ({ ...f, title: e.target.value }))}
                />
              </Field>
              <Field label="Module">
                <NativeSelect value={bugForm.module} onChange={(e) => setBugForm((f) => ({ ...f, module: e.target.value }))}>
                  {BUG_MODULES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label="Severity">
                <NativeSelect value={bugForm.severity} onChange={(e) => setBugForm((f) => ({ ...f, severity: e.target.value }))}>
                  {BUG_SEVERITIES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label="Description" required className="md:col-span-2">
                <Textarea
                  rows={3}
                  value={bugForm.description}
                  onChange={(e) => setBugForm((f) => ({ ...f, description: e.target.value }))}
                />
              </Field>
              <Field label="Steps to Reproduce" className="md:col-span-2">
                <Textarea rows={3} value={bugForm.steps} onChange={(e) => setBugForm((f) => ({ ...f, steps: e.target.value }))} />
              </Field>
            </FormGrid>
            <div className="mt-2.5">
              <Button variant="teal" size="sm" disabled={bugSubmitting} onClick={submitBug}>
                <Bug className="size-3.5" /> {bugSubmitting ? 'Submitting…' : 'Submit Bug Report'}
              </Button>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-line bg-card shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
              <b className="text-[12.5px] font-extrabold text-ink">Bug Reports</b>
              <span className="text-[11.5px] text-muted">
                {loading ? 'Loading…' : `${bsum.open || 0} open · ${bsum.resolved || 0} resolved`}
              </span>
            </div>
            {bugs.length ? (
              <div className="space-y-2.5 p-3">
                {bugs.map((b) => (
                  <div key={b.id} className="rounded-xl border border-line bg-card px-3.5 py-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <b className="text-[13px] font-bold text-ink">{b.title}</b>
                        <TagChip>{b.module || 'Other'}</TagChip>
                        <Badge
                          variant={
                            b.severity === 'Critical' || b.severity === 'High'
                              ? 'red'
                              : b.severity === 'Medium'
                                ? 'amber'
                                : 'gray'
                          }
                        >
                          {b.severity}
                        </Badge>
                        <Badge variant={badgeToneForStatus(b.status)}>{b.status}</Badge>
                      </div>
                      <div className="text-[11.5px] text-muted">
                        #{b.id} · @{b.username} · {shortDT(b.created_at)}
                      </div>
                    </div>
                    <div className="mt-2 whitespace-pre-line text-[12.8px] leading-relaxed text-ink2">{b.description}</div>
                    {b.steps ? (
                      <div className="mt-1.5 whitespace-pre-line text-[11.5px] leading-relaxed text-muted">
                        <b className="text-ink2">Steps:</b> {b.steps}
                      </div>
                    ) : null}
                    {b.resolution ? (
                      <div className="mt-2.5 rounded-[10px] border border-teal/20 bg-teal/8 px-3 py-2.5 text-[12.5px] leading-relaxed text-ink2">
                        <div className="mb-1 flex items-center gap-1 text-[11.5px] font-extrabold text-teal-d">
                          <Check className="size-3.5" /> Resolution
                        </div>
                        <div className="whitespace-pre-line">{b.resolution}</div>
                      </div>
                    ) : null}
                    {isAdmin ? (
                      <div className="mt-2">
                        <Button variant="outline" size="xs" onClick={() => openBugUpdate(b)}>
                          Update Status / Resolution
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<Bug />}
                title="No bug reports"
                sub="Report issues above — they go straight to the admin team."
              />
            )}
          </div>
        </>
      )}

      {/* Answer Q&A modal */}
      <Modal
        open={!!answerThread}
        onClose={() => {
          if (!answerSaving) setAnswerThread(null)
        }}
        size="lg"
        title={
          <span className="inline-flex items-center gap-2">
            <MessageCircleQuestion className="size-4 text-teal-d" /> Answer Q&amp;A
            {answerThread ? ` — ${answerThread.subject}` : ''}
          </span>
        }
        footer={
          <>
            <Button variant="outline" size="sm" disabled={answerSaving} onClick={() => setAnswerThread(null)}>
              Cancel
            </Button>
            <Button variant="teal" size="sm" disabled={answerSaving} onClick={saveAnswer}>
              {answerSaving ? 'Saving…' : 'Save Answer'}
            </Button>
          </>
        }
      >
        {answerThread ? (
          <>
            <div className="mb-3 rounded-[10px] border border-line bg-soft px-3 py-2.5 text-[12.8px] leading-relaxed text-ink2">
              <b className="text-ink">@{answerThread.username} asks:</b>
              <div className="mt-1 whitespace-pre-line">{answerThread.message}</div>
            </div>
            <div className="space-y-3">
              <Field label="Answer" required>
                <Textarea
                  rows={4}
                  value={answerForm.answer}
                  onChange={(e) => setAnswerForm((f) => ({ ...f, answer: e.target.value }))}
                />
              </Field>
              <Field label="Status">
                <NativeSelect value={answerForm.status} onChange={(e) => setAnswerForm((f) => ({ ...f, status: e.target.value }))}>
                  {QA_ANSWER_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            </div>
          </>
        ) : null}
      </Modal>

      {/* Update Bug modal */}
      <Modal
        open={!!updateBug}
        onClose={() => {
          if (!bugSaving) setUpdateBug(null)
        }}
        size="lg"
        title={
          <span className="inline-flex items-center gap-2">
            <Bug className="size-4 text-teal-d" /> Update Bug #{updateBug?.id}
            {updateBug ? ` — ${updateBug.title}` : ''}
          </span>
        }
        footer={
          <>
            <Button variant="outline" size="sm" disabled={bugSaving} onClick={() => setUpdateBug(null)}>
              Cancel
            </Button>
            <Button variant="teal" size="sm" disabled={bugSaving} onClick={saveBugUpdate}>
              {bugSaving ? 'Saving…' : 'Save Update'}
            </Button>
          </>
        }
      >
        {updateBug ? (
          <>
            <div className="mb-3 rounded-[10px] border border-line bg-soft px-3 py-2.5 text-[12.8px] leading-relaxed text-ink2">
              <div className="whitespace-pre-line">{updateBug.description}</div>
              {updateBug.steps ? (
                <div className="mt-2 whitespace-pre-line text-[11.5px] text-muted">
                  <b className="text-ink2">Steps:</b> {updateBug.steps}
                </div>
              ) : null}
            </div>
            <div className="space-y-3">
              <Field label="Status">
                <NativeSelect value={bugUpdForm.status} onChange={(e) => setBugUpdForm((f) => ({ ...f, status: e.target.value }))}>
                  {BUG_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label="Resolution / Note">
                <Textarea
                  rows={3}
                  value={bugUpdForm.resolution}
                  onChange={(e) => setBugUpdForm((f) => ({ ...f, resolution: e.target.value }))}
                />
              </Field>
            </div>
          </>
        ) : null}
      </Modal>
    </>
  )
}

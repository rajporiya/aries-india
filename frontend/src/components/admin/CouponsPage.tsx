import { useEffect, useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { CheckCircle2, Clock, Copy, Loader2, Plus, ReceiptText, Trash2 } from 'lucide-react'
import { api } from '@/lib/api'
import { cn, copyText, fmtMoney, shortDT } from '@/lib/utils'
import { confirmDialog, toast } from '@/stores/ui'
import { EmptyState, PageHeader } from '@/components/shared/PageHeader'
import { SearchInput } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect } from '@/components/ui/input'

type CouponTab = 'Active' | 'Expired'

interface Coupon {
  id: number
  plan_id?: number | null
  plan_name?: string
  coupon_code?: string
  code?: string
  discount?: number | string
  username?: string
  user?: string
  expiry?: string
  status?: string
  created_by?: string
  created_at?: string
  [key: string]: any
}

interface CouponCounts {
  Active: number
  Expired: number
}

const EMPTY_COUNTS: CouponCounts = { Active: 0, Expired: 0 }

/* ------------------------------------------------------------------ */
/* Coupons list page                                                   */
/* ------------------------------------------------------------------ */

export function CouponsPage() {
  const navigate = useNavigate()
  const [tab, setTab] = useState<CouponTab>('Active')
  const [q, setQ] = useState('')
  const [list, setList] = useState<Coupon[]>([])
  const [counts, setCounts] = useState<CouponCounts>(EMPTY_COUNTS)
  const [loading, setLoading] = useState(true)
  const reqSeq = useRef(0)

  async function load(nextTab: CouponTab, nextQ: string) {
    const seq = ++reqSeq.current
    const d = await api(`/coupons?status=${encodeURIComponent(nextTab)}&q=${encodeURIComponent(nextQ || '')}`)
    if (seq !== reqSeq.current) return
    setList((d && Array.isArray(d.Data) && d.Data) || [])
    if (d && d.counts) {
      setCounts({
        Active: Number(d.counts.Active || 0),
        Expired: Number(d.counts.Expired || 0),
      })
    }
    if (d && d.Status === false) toast(d.message || 'Failed to load coupons', 'error')
    setLoading(false)
  }

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const d = await api('/coupons?status=Active&q=')
      if (cancelled) return
      setList((d && Array.isArray(d.Data) && d.Data) || [])
      if (d && d.counts) {
        setCounts({
          Active: Number(d.counts.Active || 0),
          Expired: Number(d.counts.Expired || 0),
        })
      }
      if (d && d.Status === false) toast(d.message || 'Failed to load coupons', 'error')
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [])

  function onTab(next: CouponTab) {
    setTab(next)
    setQ('')
    setLoading(true)
    void load(next, '')
  }

  function onSearch(v: string) {
    setQ(v)
    void load(tab, v)
  }

  async function onCopy(code: string) {
    if (!code) return
    const ok = await copyText(code)
    if (ok) toast('Coupon code copied', 'success')
    else toast('Failed to copy coupon code', 'error')
  }

  function onDelete(c: Coupon) {
    const currentTab = tab
    const currentQ = q
    confirmDialog(
      'Delete coupon?',
      'This removes the coupon code permanently.',
      async () => {
        const d = await api('/coupons/' + c.id, 'DELETE')
        if (d && d.Status) {
          toast(d.message || 'Coupon deleted', 'success')
          await load(currentTab, currentQ)
        } else toast((d && d.message) || 'Failed to delete coupon', 'error')
      },
      'Delete Coupon',
    )
  }

  return (
    <>
      <PageHeader title="Coupons" crumb="Coupons" sub="Coupon codes for plans and clients — Active and Expired" />

      {/* Status cards */}
      <div className="mb-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        {(['Active', 'Expired'] as const).map((key) => {
          const active = tab === key
          const Icon = key === 'Active' ? CheckCircle2 : Clock
          return (
            <button
              key={key}
              type="button"
              aria-pressed={active}
              onClick={() => onTab(key)}
              className={cn(
                'flex cursor-pointer items-center gap-3.5 rounded-[14px] border-[1.5px] bg-card px-[18px] py-3.5 text-left shadow-card transition-all hover:border-teal/45',
                active ? 'border-cyan ring-2 ring-cyan/20' : 'border-line',
              )}
            >
              <span
                className={cn(
                  'inline-flex size-10 shrink-0 items-center justify-center rounded-xl',
                  active ? 'brand-gradient text-white' : 'bg-sky-50 text-sky-600 dark:bg-sky-400/10 dark:text-sky-300',
                )}
              >
                <Icon className="size-[19px]" />
              </span>
              <span className="min-w-0">
                <span className="block text-[15px] font-extrabold text-ink">{key}</span>
                <span
                  className={cn(
                    'mt-[3px] inline-block rounded-full px-2.5 py-[2px] text-[10.5px] font-extrabold',
                    active ? 'bg-teal text-white' : 'bg-line text-ink2',
                  )}
                >
                  {key}
                </span>
              </span>
              <span className="ml-auto text-xl font-extrabold text-ink2">{key === 'Active' ? counts.Active : counts.Expired}</span>
            </button>
          )
        })}
      </div>

      {/* Toolbar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <SearchInput value={q} onChange={onSearch} placeholder="Search by Coupon Code or Plan..." className="max-w-[400px]" />
        <Button variant="primary" onClick={() => navigate({ to: '/admin/addCoupon' })}>
          <Plus className="size-4" /> Add Coupon
        </Button>
      </div>

      {/* Coupon list */}
      {loading && !list.length ? (
        <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">
          <Loader2 className="mx-auto mb-2 size-5 animate-spin text-teal" />
          Loading coupons…
        </div>
      ) : !list.length ? (
        <div className="rounded-[14px] border border-line bg-card py-10 shadow-card">
          <EmptyState
            icon={<ReceiptText />}
            title="No Record Found"
            sub={q ? 'No coupon matches your search.' : undefined}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
          {list.map((x) => {
            const expired = x.status === 'Expired'
            const code = x.coupon_code || x.code || ''
            return (
              <div key={x.id} className="min-w-0 rounded-[14px] border border-line bg-card px-[18px] py-[15px] shadow-card">
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 break-all font-mono text-base font-extrabold tracking-[1.5px] text-teal-d">{code}</span>
                  <Badge variant={expired ? 'red' : 'green'}>{x.status}</Badge>
                </div>
                <div className="mt-2">
                  <div className="flex justify-between gap-2.5 border-b border-dashed border-line2 py-[7px] text-[12.5px]">
                    <span className="font-semibold text-muted">Plan</span>
                    <b className="text-right text-ink">{x.plan_name}</b>
                  </div>
                  <div className="flex justify-between gap-2.5 border-b border-dashed border-line2 py-[7px] text-[12.5px]">
                    <span className="font-semibold text-muted">Discount</span>
                    <b className="text-right text-ink">{Number(x.discount)}%</b>
                  </div>
                  <div className="flex justify-between gap-2.5 border-b border-dashed border-line2 py-[7px] text-[12.5px]">
                    <span className="font-semibold text-muted">User</span>
                    <b className="text-right text-ink">{x.user || 'All Users'}</b>
                  </div>
                  <div className="flex justify-between gap-2.5 py-[7px] text-[12.5px]">
                    <span className="font-semibold text-muted">Expiry</span>
                    <b className="text-right text-ink">{x.expiry || '—'}</b>
                  </div>
                </div>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-muted">Created {shortDT(x.created_at)}</span>
                  <div className="flex items-center gap-1.5">
                    <Button variant="ghost" size="iconSm" title="Copy coupon code" aria-label="Copy coupon code" onClick={() => void onCopy(code)}>
                      <Copy className="size-3.5" />
                    </Button>
                    <Button variant="dangerSoft" size="xs" onClick={() => onDelete(x)}>
                      <Trash2 className="size-3" /> Delete
                    </Button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}

/* ------------------------------------------------------------------ */
/* Add Coupon page (separate route)                                    */
/* ------------------------------------------------------------------ */

export function CouponAddPage() {
  const navigate = useNavigate()
  const [plans, setPlans] = useState<any[]>([])
  const [clients, setClients] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  const [planId, setPlanId] = useState('')
  const [code, setCode] = useState('')
  const [discount, setDiscount] = useState('')
  const [user, setUser] = useState('')
  const [expiry, setExpiry] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const [p, cl] = await Promise.all([api('/plans'), api('/clients')])
      if (cancelled) return
      setPlans((p && Array.isArray(p.Data) && p.Data) || [])
      setClients((cl && Array.isArray(cl.Data) && cl.Data) || [])
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [])

  async function submit() {
    if (saving) return
    const plan = plans.find((pl) => String(pl.id) === String(planId))
    const planName = plan ? String(plan.name || '') : ''
    const cleanCode = code.trim().toUpperCase()
    const disc = Number(discount || 0)
    if (!planId) {
      toast('Please select a plan', 'error')
      return
    }
    if (!cleanCode) {
      toast('Please enter a coupon code', 'error')
      return
    }
    if (!(disc > 0 && disc <= 100)) {
      toast('Discount must be between 1 and 100', 'error')
      return
    }
    if (!expiry) {
      toast('Please select an expiry date', 'error')
      return
    }
    setSaving(true)
    const d = await api('/coupons', 'POST', {
      plan_id: Number(planId),
      plan_name: planName,
      coupon_code: cleanCode,
      discount: disc,
      user,
      expiry,
    })
    setSaving(false)
    if (d && d.Status) {
      toast(d.message || 'Coupon added successfully', 'success')
      navigate({ to: '/admin/Coupon' })
    } else toast((d && d.message) || 'Failed to add coupon', 'error')
  }

  return (
    <>
      <PageHeader
        title="Add Coupon"
        crumb="Add Coupon"
        sub="Create a discount coupon for a plan and an optional client"
        actions={
          <Button variant="outline" size="sm" onClick={() => navigate({ to: '/admin/Coupon' })}>
            Back to Coupons
          </Button>
        }
      />

      <div className="max-w-[1040px] rounded-[14px] border border-line bg-card p-4 shadow-card">
        <form
          className="grid grid-cols-1 gap-x-[18px] gap-y-3.5 md:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <Field label="Plan Name">
            <NativeSelect value={planId} onChange={(e) => setPlanId(e.target.value)}>
              <option value="">{loading ? 'Loading plans…' : 'Select...'}</option>
              {plans.map((pl) => (
                <option key={pl.id} value={String(pl.id)}>
                  {pl.name} ({fmtMoney(pl.price)})
                </option>
              ))}
            </NativeSelect>
          </Field>

          <Field label="Coupon Code">
            <Input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="ENTER COUPON CODE"
              className="uppercase"
              maxLength={24}
              autoComplete="off"
            />
          </Field>

          <Field label="Discount (%)">
            <Input
              type="number"
              min={1}
              max={100}
              step={1}
              value={discount}
              onChange={(e) => setDiscount(e.target.value)}
              placeholder="Enter discount percentage"
            />
          </Field>

          <Field label="User">
            <NativeSelect value={user} onChange={(e) => setUser(e.target.value)}>
              <option value="">{loading ? 'Loading clients…' : 'Select... (All Users)'}</option>
              {clients.map((u) => (
                <option key={u.id ?? u.username} value={u.username}>
                  {u.name || u.username} (@{u.username})
                </option>
              ))}
            </NativeSelect>
          </Field>

          <Field label="Expiry Date">
            <Input type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
          </Field>

          <div className="flex items-end gap-2">
            <Button type="submit" variant="teal" disabled={saving}>
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : null}
              Submit
            </Button>
            <Button type="button" variant="outline" onClick={() => navigate({ to: '/admin/Coupon' })}>
              Cancel
            </Button>
          </div>
        </form>
      </div>
    </>
  )
}

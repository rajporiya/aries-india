import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Gift, Pencil, Plus, Trash2 } from 'lucide-react'
import { api } from '@/lib/api'
import { badgeToneForStatus, fmtMoney, shortDT } from '@/lib/utils'
import { confirmDialog, toast } from '@/stores/ui'
import { EmptyState, PageHeader } from '@/components/shared/PageHeader'
import { FormGrid, KpiCard, KpiGrid } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input, NativeSelect } from '@/components/ui/input'
import { Modal } from '@/components/ui/dialog'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { EmptyRow, LoadingCard, NUM_TD, NUM_TH } from './shared'

function OfferModal({
  offer,
  plans,
  onClose,
  onSaved,
}: {
  offer: any | null
  plans: any[]
  onClose: () => void
  onSaved: () => void
}) {
  const [title, setTitle] = useState<string>(offer?.title || '')
  const [code, setCode] = useState<string>(offer?.code || '')
  const [discountPct, setDiscountPct] = useState<string>(offer ? String(offer.discount_pct ?? '') : '10')
  const [planId, setPlanId] = useState<string>(offer && offer.plan_id ? String(offer.plan_id) : '')
  const [validTill, setValidTill] = useState<string>(
    offer?.valid_till ? String(offer.valid_till).slice(0, 10) : '2027-03-31',
  )
  const [status, setStatus] = useState<string>(offer?.status || 'Active')
  const [appliesTo, setAppliesTo] = useState<string>(offer?.applies_to || '')
  const [notes, setNotes] = useState<string>(offer?.notes || '')
  const [saving, setSaving] = useState(false)

  async function submit(e?: FormEvent) {
    e?.preventDefault()
    if (saving) return
    setSaving(true)
    const body: Record<string, unknown> = {
      title,
      code,
      discount_pct: Number(discountPct),
      plan_id: planId ? Number(planId) : null,
      valid_till: validTill,
      status,
      applies_to: appliesTo,
      notes,
    }
    if (offer) body.id = offer.id
    const d = await api('/superadmin/offers', 'POST', body)
    setSaving(false)
    if (d && d.Status) {
      toast(d.message || 'Saved', 'success')
      onSaved()
    } else {
      toast((d && d.message) || 'Failed to save offer', 'error')
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={
        offer ? (
          <>
            <Pencil className="size-4 text-teal" /> Edit Admin Offer — {offer.code}
          </>
        ) : (
          <>
            <Plus className="size-4 text-teal" /> Add Admin Offer
          </>
        )
      }
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="sa-offer-form" variant="teal" size="sm" disabled={saving}>
            {offer ? 'Save Offer' : 'Create Offer'}
          </Button>
        </>
      }
    >
      <form id="sa-offer-form" onSubmit={submit}>
        <FormGrid>
          <Field label="Offer Title *" htmlFor="sa-offer-title" className="md:col-span-2">
            <Input
              id="sa-offer-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Year End Premium Offer"
            />
          </Field>
          <Field label="Coupon / Offer Code *" htmlFor="sa-offer-code">
            <Input
              id="sa-offer-code"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/\s+/g, ''))}
              placeholder="e.g. YEAREND20"
              autoComplete="off"
            />
          </Field>
          <Field label="Discount % *" htmlFor="sa-offer-discount">
            <Input
              id="sa-offer-discount"
              type="number"
              min={1}
              max={100}
              step={0.5}
              value={discountPct}
              onChange={(e) => setDiscountPct(e.target.value)}
            />
          </Field>
          <Field label="Plan (optional)" htmlFor="sa-offer-plan">
            <NativeSelect id="sa-offer-plan" value={planId} onChange={(e) => setPlanId(e.target.value)}>
              <option value="">All Plans / No specific plan</option>
              {plans.map((p) => (
                <option key={p.id} value={String(p.id)}>
                  {p.name} — {fmtMoney(p.price)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Valid Till" htmlFor="sa-offer-valid">
            <Input
              id="sa-offer-valid"
              type="date"
              value={validTill}
              onChange={(e) => setValidTill(e.target.value)}
            />
          </Field>
          <Field label="Status" htmlFor="sa-offer-status">
            <NativeSelect id="sa-offer-status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="Active">Active</option>
              <option value="Paused">Paused</option>
            </NativeSelect>
          </Field>
          <Field label="Applies To" htmlFor="sa-offer-applies">
            <Input
              id="sa-offer-applies"
              value={appliesTo}
              onChange={(e) => setAppliesTo(e.target.value)}
              placeholder="e.g. Live Account"
            />
          </Field>
          <Field label="Notes" htmlFor="sa-offer-notes" className="md:col-span-2">
            <Input
              id="sa-offer-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Internal note"
            />
          </Field>
        </FormGrid>
      </form>
    </Modal>
  )
}

export function SuperOffersPage() {
  const [offers, setOffers] = useState<any[] | null>(null)
  const [plans, setPlans] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [modal, setModal] = useState<{ offer: any | null } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    const [d, pl] = await Promise.all([api('/superadmin/offers'), api('/plans')])
    setOffers(d && d.Status ? d.Data || [] : null)
    setPlans((pl && (pl.Data || pl.plans)) || [])
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  function deleteOffer(id: number, code: string) {
    confirmDialog(
      'Delete admin offer?',
      <>
        Remove offer code <b>{code}</b> permanently?
      </>,
      async () => {
        const d = await api('/superadmin/offers/' + id, 'DELETE')
        if (d && d.Status) {
          toast(d.message || 'Deleted', 'success')
          await load()
        } else {
          toast((d && d.message) || 'Delete failed', 'error')
        }
      },
      'Delete Offer',
    )
  }

  if (!offers) {
    return (
      <>
        <PageHeader title="Admin Offers" crumb="Admin Offers" />
        <LoadingCard text={loading ? 'Loading admin offers…' : 'Unable to load admin offers.'} />
      </>
    )
  }

  const list = offers
  const activeCount = list.filter((o) => o.computed_status === 'Active').length
  const expiredCount = list.filter((o) => o.computed_status === 'Expired').length
  const avgDiscount = list.length
    ? Math.round(list.reduce((a, o) => a + Number(o.discount_pct || 0), 0) / list.length)
    : 0

  return (
    <>
      <PageHeader
        title="Admin Offers"
        crumb="Admin Offers"
        sub="SuperAdmin offer codes & partner discounts for reseller admins and their clients"
        actions={
          <Button variant="teal" size="sm" onClick={() => setModal({ offer: null })}>
            <Plus className="size-3.5" /> Add Offer
          </Button>
        }
      />

      <KpiGrid>
        <KpiCard tone="green" label="Active Offers" value={activeCount} sub="Redeemable now" />
        <KpiCard tone="amber" label="Expired" value={expiredCount} sub="Past valid date" />
        <KpiCard tone="blue" label="Total Offers" value={list.length} sub="All offer codes" />
        <KpiCard tone="teal" label="Avg Discount" value={`${avgDiscount}%`} sub="Across all offers" />
      </KpiGrid>

      {list.length ? (
        <div className="overflow-auto rounded-xl border border-line bg-card shadow-card">
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>CODE</TH>
                <TH>OFFER</TH>
                <TH className={NUM_TH}>DISCOUNT</TH>
                <TH>PLAN / APPLIES TO</TH>
                <TH>VALID TILL</TH>
                <TH>STATUS</TH>
                <TH>CREATED BY</TH>
                <TH>ACTIONS</TH>
              </TR>
            </THead>
            <TBody>
              {list.map((o) => (
                <TR key={o.id}>
                  <TD>
                    <Badge variant="gray" className="font-mono text-xs">
                      {o.code}
                    </Badge>
                  </TD>
                  <TD>
                    <b>{o.title}</b>
                    <div className="text-[11.5px] text-muted">{o.notes || ''}</div>
                  </TD>
                  <TD className={NUM_TD}>
                    <b>{Number(o.discount_pct)}%</b>
                  </TD>
                  <TD>{o.plan_name || o.applies_to || 'All Plans'}</TD>
                  <TD className="whitespace-nowrap">{o.valid_till || '—'}</TD>
                  <TD>
                    <Badge variant={badgeToneForStatus(o.computed_status || o.status)}>
                      {o.computed_status || o.status}
                    </Badge>
                  </TD>
                  <TD className="text-[11.5px] text-muted">
                    {o.created_by || '—'}
                    <div>{shortDT(o.created_at)}</div>
                  </TD>
                  <TD className="whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      <Button variant="outline" size="xs" onClick={() => setModal({ offer: o })}>
                        <Pencil className="size-3" /> Edit
                      </Button>
                      <Button variant="dangerSoft" size="xs" onClick={() => deleteOffer(o.id, o.code)}>
                        <Trash2 className="size-3" /> Delete
                      </Button>
                    </div>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </div>
      ) : (
        <div className="min-w-0 rounded-[14px] border border-line bg-card shadow-card">
          <EmptyState
            icon={<Gift />}
            title="No admin offers yet"
            sub="Create offer codes for your reseller admins and campaigns."
          />
        </div>
      )}

      {modal && (
        <OfferModal
          offer={modal.offer}
          plans={plans}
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

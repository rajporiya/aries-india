import { useCallback, useEffect, useRef, useState } from 'react'
import { Building2, Eye, Palette, RotateCcw, Save } from 'lucide-react'
import { api } from '@/lib/api'
import { confirmDialog, toast } from '@/stores/ui'
import {
  applyBrandingToDocument,
  THEME_FALLBACK,
  useBrandingStore,
  type BrandingTheme,
} from '@/stores/branding'
import { PageHeader } from '@/components/shared/PageHeader'
import { FormGrid } from '@/components/shared/Primitives'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

interface BrandEdit {
  active_theme: string
  company_name: string
  logo_url: string
  favicon_url: string
  brand_color: string
  themes: BrandingTheme[]
}

const THEME_PREVIEW: Record<
  string,
  { side: string; main: string; top: string; card: string; cardBorder: string; row: string }
> = {
  default: { side: '#0b1220', main: '#f1f5f9', top: '#ffffff', card: '#ffffff', cardBorder: '#e2e8f0', row: '#0d9488' },
  deepmind: { side: '#0a0f1f', main: '#0b1020', top: '#131a2e', card: '#131a2e', cardBorder: '#26304d', row: '#818cf8' },
  tradedesk: { side: '#0b2545', main: '#eef4fb', top: '#ffffff', card: '#ffffff', cardBorder: '#d6e3f3', row: '#1d4ed8' },
  quantdesk: { side: '#050907', main: '#0a0f0d', top: '#0f1714', card: '#0f1714', cardBorder: '#1e2f29', row: '#10b981' },
}

const BRAND_PALETTE: Record<
  string,
  { bg: string; card: string; ink: string; muted: string; line: string; teal: string; tealD: string }
> = {
  default: { bg: '#f1f5f9', card: '#ffffff', ink: '#0f172a', muted: '#64748b', line: '#e2e8f0', teal: '#0d9488', tealD: '#0f766e' },
  deepmind: { bg: '#0b1020', card: '#131a2e', ink: '#eef2ff', muted: '#94a3b8', line: '#26304d', teal: '#818cf8', tealD: '#6366f1' },
  tradedesk: { bg: '#eaf2fb', card: '#ffffff', ink: '#0b2545', muted: '#5b7290', line: '#d6e3f3', teal: '#1d4ed8', tealD: '#1e40af' },
  quantdesk: { bg: '#070c0a', card: '#0f1714', ink: '#e6f5ee', muted: '#7d9c8f', line: '#1e2f29', teal: '#10b981', tealD: '#059669' },
}

function brandInitials(name: string): string {
  const nm = String(name || 'AR').trim()
  if (!nm) return 'AR'
  const words = nm.split(/\s+/)
  const ini = words.length > 1 ? words.slice(0, 2).map((w) => w[0]).join('').toUpperCase() : nm.slice(0, 2).toUpperCase()
  return ini || 'AR'
}

function ThemePreview({ id }: { id: string }) {
  const p = THEME_PREVIEW[id] || THEME_PREVIEW.default
  return (
    <div
      className="flex h-[92px] overflow-hidden rounded-lg border border-black/10"
      style={{ background: p.main }}
      aria-hidden="true"
    >
      <div className="w-1/4" style={{ background: p.side }} />
      <div className="flex flex-1 flex-col gap-[5px] p-[7px]">
        <div className="h-2 rounded-[3px] opacity-90" style={{ background: p.top }} />
        <div className="flex-1 rounded-[5px] border" style={{ background: p.card, borderColor: p.cardBorder }} />
        <div className="h-[7px] rounded-[3px]" style={{ background: p.row }} />
        <div className="h-[7px] w-[60%] rounded-[3px]" style={{ background: p.row }} />
      </div>
    </div>
  )
}

function BrandPreviewPanel({ edit }: { edit: BrandEdit }) {
  const base = BRAND_PALETTE[edit.active_theme] || BRAND_PALETTE.default
  const pal = edit.brand_color ? { ...base, teal: edit.brand_color, tealD: edit.brand_color } : base
  const company = edit.company_name || 'Aries India Research'
  return (
    <div
      className="flex min-h-[190px] overflow-hidden rounded-[14px] border"
      style={{ borderColor: pal.line, background: pal.bg, color: pal.ink }}
    >
      <div
        className="flex w-[34%] flex-col gap-[7px] border-r px-3 py-3.5 text-[12px]"
        style={{ background: pal.card, borderColor: pal.line }}
      >
        <div
          className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-xl text-[16px] font-black text-white"
          style={{ background: `linear-gradient(135deg, ${pal.teal}, ${pal.tealD})` }}
        >
          {edit.logo_url ? (
            <img src={edit.logo_url} alt="logo" className="block size-full object-cover" />
          ) : (
            brandInitials(edit.company_name)
          )}
        </div>
        <b className="break-words leading-snug">{company}</b>
        <div className="text-[11.5px]" style={{ color: pal.muted }}>
          Admin Panel
        </div>
      </div>
      <div className="min-w-0 flex-1 p-3.5">
        <div
          className="mb-3.5 h-3.5 rounded-md border"
          style={{ background: pal.card, borderColor: pal.line }}
        />
        <div className="mb-1 break-words text-[18px] font-extrabold leading-snug" style={{ color: pal.ink }}>
          {company}
        </div>
        <div className="mb-3 text-[11.5px] leading-snug" style={{ color: pal.muted }}>
          Strategy Automation Panel — powered by {company}
        </div>
        <div className="mb-2.5 flex gap-[7px]">
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="h-[38px] flex-1 rounded-lg border"
              style={{ background: pal.card, borderColor: pal.line }}
            />
          ))}
        </div>
        <div className="h-11 rounded-lg border" style={{ background: pal.card, borderColor: pal.line }} />
      </div>
    </div>
  )
}

const FILE_INPUT_CLASS =
  'block w-full cursor-pointer rounded-lg border border-field bg-fieldbg text-[12px] text-muted outline-none file:mr-2.5 file:cursor-pointer file:border-0 file:bg-soft file:px-3 file:py-[7px] file:text-[12px] file:font-bold file:text-ink2 hover:file:bg-line focus:border-teal focus:ring-[3px] focus:ring-teal/15'

export function BrandingPage() {
  const [edit, setEdit] = useState<BrandEdit | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const editRef = useRef<BrandEdit | null>(null)

  const loadBranding = useCallback(async () => {
    setLoading(true)
    const d = await api('/branding')
    if (d && d.Status) {
      useBrandingStore.getState().setBranding(d)
      const next: BrandEdit = {
        active_theme: d.active || 'default',
        company_name: d.company_name || 'Aries India Research',
        logo_url: d.logo_url || '',
        favicon_url: d.favicon_url || '',
        brand_color: d.brand_color || '',
        themes: d.themes && d.themes.length ? d.themes : THEME_FALLBACK.themes,
      }
      editRef.current = next
      setEdit(next)
    } else if (d && d.message) {
      toast(d.message, 'error')
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    void loadBranding()
  }, [loadBranding])

  /** Live preview (same behaviour as legacy applyBranding, including sidebar name/logo); persisted on Save. */
  const applyPreview = (next: BrandEdit) => {
    const base = useBrandingStore.getState().branding
    useBrandingStore.getState().previewBranding({
      ...base,
      active: next.active_theme,
      active_theme: next.active_theme,
      company_name: next.company_name,
      logo_url: next.logo_url,
      favicon_url: next.favicon_url,
      brand_color: next.brand_color,
      themes: next.themes,
    })
  }

  const commit = (next: BrandEdit, preview = true) => {
    editRef.current = next
    setEdit(next)
    if (preview) applyPreview(next)
  }

  const patch = (partial: Partial<BrandEdit>) => {
    const cur = editRef.current
    if (!cur) return
    commit({ ...cur, ...partial })
  }

  const pickTheme = (id: string) => {
    const cur = editRef.current
    if (!cur) return
    commit({ ...cur, active_theme: id })
    toast('Previewing theme: ' + id, 'success')
  }

  const preview = () => {
    const cur = editRef.current
    if (!cur) return
    applyPreview(cur)
    toast('Theme preview applied — click Save Branding to persist', 'success')
  }

  const clearColor = () => {
    patch({ brand_color: '' })
  }

  const onPickFile = (key: 'logo_url' | 'favicon_url', file: File | null | undefined, inputEl: HTMLInputElement) => {
    if (!file) return
    if (file.size > 220 * 1024) {
      toast('Image too large — use an image under 220 KB or a hosted URL', 'warn')
      inputEl.value = ''
      return
    }
    const rd = new FileReader()
    rd.onload = () => {
      const cur = editRef.current
      if (!cur) return
      commit({ ...cur, [key]: String(rd.result || '') })
      inputEl.value = ''
      toast(
        key === 'logo_url'
          ? 'Logo loaded into preview — Save Branding to apply'
          : 'Favicon loaded into preview — Save Branding to apply',
        'success',
      )
    }
    rd.onerror = () => {
      toast('Could not read the selected image', 'error')
      inputEl.value = ''
    }
    rd.readAsDataURL(file)
  }

  const save = async () => {
    const cur = editRef.current
    if (!cur || saving) return
    setSaving(true)
    const d = await api('/branding', 'PUT', {
      active_theme: cur.active_theme,
      company_name: cur.company_name,
      logo_url: cur.logo_url,
      favicon_url: cur.favicon_url,
      brand_color: cur.brand_color,
    })
    setSaving(false)
    if (d && d.Status) {
      useBrandingStore.getState().setBranding(d)
      toast(d.message || 'Branding saved', 'success')
      await loadBranding()
    } else {
      toast((d && d.message) || 'Failed to save branding', 'error')
    }
  }

  const reset = () => {
    confirmDialog(
      'Reset branding & theme?',
      'Switch back to the Default theme, original company name and remove custom logo / favicon / brand colour?',
      async () => {
        const d = await api('/branding', 'PUT', {
          active_theme: 'default',
          company_name: 'Aries India Research',
          logo_url: '',
          favicon_url: '',
          brand_color: '',
        })
        if (d && d.Status) {
          useBrandingStore.getState().setBranding(d)
          toast('Branding reset to default', 'success')
          await loadBranding()
        } else {
          toast((d && d.message) || 'Reset failed', 'error')
        }
      },
      'Reset Branding',
    )
  }

  const header = (
    <PageHeader
      title="Branding & Themes"
      crumb="Branding & Themes"
      sub="Switch between the 4 panel themes (Default, DeepMind, TradeDesk, QuantDesk) and configure company name, logo, favicon and brand colour"
      actions={
        <>
          <Badge variant="teal">Admin</Badge>
          <Button variant="outline" size="sm" onClick={reset}>
            <RotateCcw className="size-3.5" /> Reset to Default
          </Button>
        </>
      }
    />
  )

  if (!edit) {
    return (
      <>
        {header}
        <div className="rounded-[14px] border border-line bg-card p-10 text-center text-xs text-muted shadow-card">
          {loading ? 'Loading branding settings…' : 'Unable to load branding settings.'}
        </div>
      </>
    )
  }

  const themes = edit.themes && edit.themes.length ? edit.themes : THEME_FALLBACK.themes
  const activeTheme = themes.find((t) => t.id === edit.active_theme)
  const activeThemeName = activeTheme?.name || edit.active_theme
  const logoInputValue = edit.logo_url.startsWith('data:') ? '' : edit.logo_url
  const faviconInputValue = edit.favicon_url.startsWith('data:') ? '' : edit.favicon_url

  return (
    <>
      {header}

      <div className="mb-4 rounded-[14px] border border-line bg-card px-[18px] py-4 shadow-card">
        <div className="mb-2.5 flex flex-wrap items-center gap-2.5 text-sm font-extrabold text-ink">
          <Palette className="size-4 text-teal-d" /> Panel Theme
          <span className="text-[11.5px] font-medium text-muted">
            Click a theme card to preview instantly across the whole panel
          </span>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {themes.map((t) => {
            const active = edit.active_theme === t.id
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={active}
                onClick={() => pickTheme(t.id)}
                className={`cursor-pointer rounded-xl border-2 bg-card p-2.5 text-left transition-all hover:-translate-y-0.5 hover:border-teal ${
                  active ? 'border-teal ring-[3px] ring-teal/15' : 'border-line'
                }`}
              >
                <ThemePreview id={t.id} />
                <div className="mt-[9px] flex items-center justify-between gap-2">
                  <b className="text-[12.5px] font-extrabold text-ink">{t.name}</b>
                  {active ? <Badge variant="green">Active</Badge> : <Badge variant="gray">Click to apply</Badge>}
                </div>
                <div className="mb-[7px] mt-1 text-[11.5px] leading-snug text-muted">{t.desc}</div>
                <div className="flex gap-1.5">
                  {(t.swatches || []).map((c, i) => (
                    <span
                      key={`${c}-${i}`}
                      className="inline-block size-[18px] rounded-full border border-black/15"
                      style={{ background: c }}
                      title={c}
                    />
                  ))}
                </div>
              </button>
            )
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="min-w-0 rounded-[14px] border border-line bg-card px-[18px] py-4 shadow-card">
          <div className="mb-2.5 flex items-center gap-2 text-sm font-extrabold text-ink">
            <Building2 className="size-4 text-teal-d" /> Company &amp; Branding
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void save()
            }}
          >
            <FormGrid>
              <Field label="Company Name *" htmlFor="brand-company-name" className="md:col-span-2">
                <Input
                  id="brand-company-name"
                  value={edit.company_name}
                  maxLength={60}
                  onChange={(e) => patch({ company_name: e.target.value })}
                  placeholder="Aries India Research"
                />
              </Field>
              <Field label="Logo URL (or upload image)" htmlFor="brand-logo-url">
                <Input
                  id="brand-logo-url"
                  value={logoInputValue}
                  onChange={(e) => patch({ logo_url: e.target.value })}
                  placeholder="https://... or /assets/logo.png"
                />
              </Field>
              <Field label="Upload Logo" htmlFor="brand-logo-file">
                <input
                  id="brand-logo-file"
                  type="file"
                  accept="image/*"
                  className={FILE_INPUT_CLASS}
                  onChange={(e) => {
                    const el = e.currentTarget
                    onPickFile('logo_url', el.files && el.files[0], el)
                  }}
                />
              </Field>
              <Field label="Favicon URL (or upload icon)" htmlFor="brand-favicon-url">
                <Input
                  id="brand-favicon-url"
                  value={faviconInputValue}
                  onChange={(e) => patch({ favicon_url: e.target.value })}
                  placeholder="https://.../favicon.ico"
                />
              </Field>
              <Field label="Upload Favicon" htmlFor="brand-favicon-file">
                <input
                  id="brand-favicon-file"
                  type="file"
                  accept="image/*"
                  className={FILE_INPUT_CLASS}
                  onChange={(e) => {
                    const el = e.currentTarget
                    onPickFile('favicon_url', el.files && el.files[0], el)
                  }}
                />
              </Field>
              <Field label="Brand Colour" className="md:col-span-2">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="color"
                    aria-label="Brand colour"
                    value={edit.brand_color || '#0d9488'}
                    onChange={(e) => patch({ brand_color: e.target.value })}
                    className="h-9 w-[54px] cursor-pointer rounded-lg border border-field bg-fieldbg p-0.5"
                  />
                  <Button type="button" variant="outline" size="xs" onClick={clearColor}>
                    Use theme default
                  </Button>
                  <span className="font-mono text-[11px] text-muted">{edit.brand_color || 'theme default'}</span>
                </div>
              </Field>
            </FormGrid>
          </form>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button variant="teal" size="sm" onClick={() => void save()} disabled={saving}>
              <Save className="size-3.5" /> {saving ? 'Saving…' : 'Save Branding'}
            </Button>
            <Button variant="outline" size="sm" onClick={preview}>
              <Eye className="size-3.5" /> Preview
            </Button>
          </div>
          <div className="mt-2 text-[11.5px] leading-relaxed text-muted">
            Changes apply to the login page and every panel for all roles. Theme &amp; branding are public (cached in
            browser), saved in settings.
          </div>
        </div>

        <div className="min-w-0 rounded-[14px] border border-line bg-card px-[18px] py-4 shadow-card">
          <div className="mb-2.5 flex items-center gap-2 text-sm font-extrabold text-ink">
            <Eye className="size-4 text-teal-d" /> Live Preview
          </div>
          <BrandPreviewPanel edit={edit} />
          <div className="mt-2.5 text-[11.5px] leading-relaxed text-muted">
            Theme active: <b className="text-ink2">{activeThemeName}</b> · Logo:{' '}
            {edit.logo_url ? 'custom image' : 'auto initials'} · Favicon: {edit.favicon_url ? 'custom' : 'auto'}
          </div>
        </div>
      </div>
    </>
  )
}

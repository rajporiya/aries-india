import { downloadTextFile, fmtMoney, fmtNum, rowsToCsv } from './utils'
import { toast } from '@/stores/ui'

export function downloadBlob(blob: Blob, filename: string) {
  const a = document.createElement('a')
  const url = URL.createObjectURL(blob)
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

/** Server-side PDF / XLSX export via POST /backend/export. */
export async function exportReportFile(body: unknown, filename: string) {
  try {
    const token = localStorage.getItem('ap_token') || ''
    const res = await fetch('/backend/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
    })
    const ct = res.headers.get('content-type') || ''
    if (!res.ok || ct.includes('application/json')) {
      let msg = 'Export failed'
      try {
        const j = await res.json()
        msg = j.message || msg
      } catch {
        /* ignore */
      }
      toast(msg, 'error')
      return
    }
    const blob = await res.blob()
    const cd = res.headers.get('content-disposition') || ''
    const m = cd.match(/filename="?([^";]+)"?/)
    if (m && m[1]) filename = m[1]
    downloadBlob(blob, filename)
    toast('Exported ' + filename, 'success')
  } catch (e: any) {
    toast('Export failed: ' + (e?.message || e), 'error')
  }
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = []
  String(text ?? '')
    .split('\n')
    .forEach((raw) => {
      if (!raw) {
        out.push('')
        return
      }
      let line = ''
      for (const ch of raw) {
        if (ctx.measureText(line + ch).width > maxW && line) {
          out.push(line)
          line = ch
        } else line += ch
      }
      out.push(line)
    })
  return out
}

/** Client-side PNG report snapshot (same canvas design as the original panel). */
export function exportPng(title: string, subtitle: string, lines: string[], filename: string) {
  try {
    const W = 1240
    const padX = 44
    const top = 34
    void top
    const headH = subtitle ? 108 : 86
    const lineH = 22
    const maxW = W - padX * 2
    const meas = document.createElement('canvas').getContext('2d')
    if (!meas) return
    meas.font = '13.5px Consolas, monospace'
    const wrapped: string[] = []
    ;(lines || []).slice(0, 900).forEach((ln) => wrapText(meas, ln, maxW).forEach((x) => wrapped.push(x)))
    const H = Math.min(16000, headH + Math.max(1, wrapped.length) * lineH + 58)
    const cv = document.createElement('canvas')
    cv.width = W
    cv.height = H
    const ctx = cv.getContext('2d')
    if (!ctx) return
    const g = ctx.createLinearGradient(0, 0, W, headH)
    g.addColorStop(0, '#07111f')
    g.addColorStop(0.6, '#0d2b4a')
    g.addColorStop(1, '#0b4a63')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, headH)
    ctx.fillStyle = '#ffffff'
    ctx.font = 'bold 25px Segoe UI, Arial'
    ctx.fillText(String(title || 'Report').slice(0, 80), padX, 48)
    if (subtitle) {
      ctx.fillStyle = '#7dd3fc'
      ctx.font = '13px Segoe UI, Arial'
      ctx.fillText(String(subtitle).slice(0, 150), padX, 74)
    }
    ctx.fillStyle = 'rgba(255,255,255,.55)'
    ctx.font = '11.5px Segoe UI, Arial'
    ctx.fillText('Generated ' + new Date().toLocaleString('en-IN') + ' • Aries India Research', padX, headH - 14)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, headH, W, H - headH)
    let y = headH + 30
    for (const ln of wrapped) {
      if (y > H - 26) break
      const isHead = /^#{1,2}\s/.test(ln) || (/^[A-Z][A-Z0-9 &/_-]{3,}$/.test(ln.trim()) && ln.length < 70 && !ln.includes(' | '))
      if (isHead) {
        ctx.fillStyle = '#0f766e'
        ctx.font = 'bold 15px Segoe UI, Arial'
      } else {
        ctx.fillStyle = '#0f172a'
        ctx.font = '13.5px Consolas, Consolas, monospace'
      }
      ctx.fillText(ln.replace(/^#{1,2}\s/, ''), padX, y)
      y += lineH
    }
    ctx.fillStyle = '#64748b'
    ctx.font = '11px Segoe UI, Arial'
    ctx.fillText('Aries India Research • exported report', padX, H - 16)
    cv.toBlob((blob) => {
      if (blob) {
        downloadBlob(blob, filename || 'report.png')
        toast('PNG exported', 'success')
      } else toast('PNG export failed', 'error')
    }, 'image/png')
  } catch (e: any) {
    toast('PNG export failed: ' + (e?.message || e), 'error')
  }
}

/** Generic table export to CSV / PNG / server PDF & XLSX (reports, QA, etc.). */
export async function exportGenericTable(title: string, columns: string[], rows: unknown[][], format: 'csv' | 'png' | 'pdf' | 'xlsx') {
  if (!rows || !rows.length) {
    toast('No rows to export', 'warn')
    return
  }
  const safe = String(title).replace(/[^A-Za-z0-9]+/g, '_').slice(0, 40)
  if (format === 'csv') {
    downloadTextFile(safe + '.csv', rowsToCsv(columns, rows))
    toast('CSV exported', 'success')
    return
  }
  if (format === 'png') {
    const lines = [columns.join(' | ')].concat(rows.map((r) => r.map((v) => String(v ?? '')).join(' | ')))
    exportPng(title, rows.length + ' rows', lines, safe + '.png')
    return
  }
  await exportReportFile({ type: 'rows', format, title, subtitle: rows.length + ' rows', columns, rows }, safe + '.' + format)
}

export function subtitleForPnl(from: string, to: string, count: number, pnl: number) {
  return `${from} → ${to} • ${count} trades • Net P&L ${fmtMoney(pnl)} (${fmtNum(pnl)})`
}

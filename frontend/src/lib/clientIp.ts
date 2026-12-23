/**
 * Detects the user's public IP address in the browser so the login / signup
 * payload can send it as `ip` — same shape as the original Aries site request:
 *   { "Username": "divyasingh", "ip": "47.11.100.68", "password": "..." }
 *
 * The backend validates the value and falls back to the request's peer address
 * when it is missing or invalid, so a lookup failure never blocks sign-in.
 */
const CACHE_KEY = 'ap_client_ip'
const LOOKUP_TIMEOUT_MS = 2500

let inflight: Promise<string> | null = null

function looksLikeIp(v: unknown): v is string {
  const s = String(v ?? '').trim()
  if (!s) return false
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(s)) {
    return s.split('.').every((part) => Number(part) >= 0 && Number(part) <= 255)
  }
  return s.includes(':') && /^[0-9a-f:]+$/i.test(s)
}

async function fetchJson(url: string, ms: number): Promise<any> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    })
    if (!res.ok) throw new Error('HTTP ' + res.status)
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

/** Returns the user's public IP (cached per browser session) or '' if it cannot be detected. */
export async function getClientIp(force = false): Promise<string> {
  if (!force) {
    try {
      const cached = sessionStorage.getItem(CACHE_KEY)
      if (cached && looksLikeIp(cached)) return cached
    } catch {
      /* storage unavailable — fall through to lookup */
    }
  }
  if (inflight) return inflight
  const pending: Promise<string> = (async () => {
    const sources: Array<{ url: string; pick: (d: any) => unknown }> = [
      { url: 'https://api.ipify.org?format=json', pick: (d) => d?.ip },
      { url: 'https://api64.ipify.org?format=json', pick: (d) => d?.ip },
      { url: 'https://ipapi.co/json/', pick: (d) => d?.ip },
      { url: 'https://ipwho.is/', pick: (d) => d?.ip },
    ]
    for (const source of sources) {
      try {
        const data = await fetchJson(source.url, LOOKUP_TIMEOUT_MS)
        const ip = String(source.pick(data) ?? '').trim()
        if (looksLikeIp(ip)) {
          try {
            sessionStorage.setItem(CACHE_KEY, ip)
          } catch {
            /* ignore */
          }
          return ip
        }
      } catch {
        /* try the next provider */
      }
    }
    return ''
  })()
  inflight = pending
  void pending.finally(() => {
    if (inflight === pending) inflight = null
  })
  return pending
}

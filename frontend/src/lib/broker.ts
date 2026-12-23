export function clientBrokerRedirectUrls(username: string) {
  const origin = window.location.origin
  const u = encodeURIComponent(username || '').replace(/%40/g, '')
  return { primary: `${origin}/${u}`, callback: `${origin}/backend/broker/callback/${u}` }
}

export interface BrokerFieldDef {
  key: string
  label: string
  required?: boolean
  secret?: boolean
  ph?: string
  [k: string]: unknown
}

export interface BrokerDef {
  name: string
  label: string
  adapter?: string
  docs?: string
  pdf_url?: string
  fields?: BrokerFieldDef[]
  [k: string]: unknown
}

export interface BrokerDetail {
  broker_name: string
  broker_label?: string
  connected?: boolean
  connected_at?: string
  values?: Record<string, string>
  saved_secrets?: string[]
  [k: string]: unknown
}

/** Legacy-compatible validation of broker credential fields before save. */
export function buildBrokerPayload(
  def: BrokerDef | undefined,
  fields: Record<string, string>,
  detail: BrokerDetail | null,
): { payload?: Record<string, string>; error?: string } {
  if (!def) return { error: 'Please choose a broker.' }
  const oldValues = detail?.values || {}
  const oldSecrets = detail?.saved_secrets || []
  const missing = (def.fields || [])
    .filter((f) => f.required && !fields[f.key] && !oldValues[f.key] && !(detail && oldSecrets.includes(f.key)))
    .map((f) => f.label)
  if (
    def.name === 'GROWW' &&
    !fields.auth_key &&
    !(detail && oldSecrets.includes('auth_key')) &&
    !(fields.api_key && (fields.pwd || (detail && oldSecrets.includes('pwd'))))
  ) {
    missing.push('TOTP Token / API Key and TOTP Secret, or an Access Token')
  }
  if (missing.length) return { error: 'Please enter ' + [...new Set(missing)].join(', ') + '.' }
  return { payload: { BrokerName: def.name, ...fields } }
}

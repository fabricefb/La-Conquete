import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import twilio from 'https://esm.sh/twilio@4.23.0'

/* Envoi de SMS / WhatsApp réservé au back-office.
   L'appelant doit présenter un JWT Supabase valide ET un profil autorisé
   (administration, pastorat, secrétariat ou chef de département actif).
   Les secrets Twilio restent dans l'environnement de la fonction. */

const ALLOWED_ORIGINS = new Set([
  'https://la-conquete-eec.pages.dev',
  'https://laconquete.cd',
  'https://www.laconquete.cd',
])

const SUCCESS_ORIGIN = 'https://la-conquete-eec.pages.dev'
const MAX_MESSAGE_LENGTH = 1600
const RATE_WINDOW_MS = 60_000
const MAX_SENDS_PER_WINDOW = 60

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? ''
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.has(origin) ? origin : SUCCESS_ORIGIN,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  }
}

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(req),
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  })
}

function normalizePhone(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!/^\+?[0-9 ().-]{7,24}$/.test(trimmed)) return null
  const digits = trimmed.replace(/\D/g, '')
  if (digits.length < 8 || digits.length > 15) return null
  return trimmed.startsWith('+') ? `+${digits}` : digits
}

async function fetchWithTimeout(url: string, init: RequestInit, ms = 8000): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

/* Vérifie le JWT auprès de Supabase puis le rôle dans user_profiles.
   Retourne l'identifiant utilisateur autorisé, sinon null. */
async function authorizeBackoffice(
  supabaseUrl: string,
  anonKey: string,
  authorization: string,
): Promise<string | null> {
  const authHeaders = { apikey: anonKey, Authorization: authorization }

  const userRes = await fetchWithTimeout(`${supabaseUrl}/auth/v1/user`, { headers: authHeaders })
  if (!userRes.ok) return null
  const user = (await userRes.json().catch(() => null)) as { id?: string } | null
  if (!user?.id) return null

  const profileUrl =
    `${supabaseUrl}/rest/v1/user_profiles?select=is_admin,role_level,is_principal_pastor,pastor_category` +
    `&id=eq.${encodeURIComponent(user.id)}`
  const profileRes = await fetchWithTimeout(profileUrl, { headers: authHeaders })
  if (!profileRes.ok) return null
  const rows = (await profileRes.json().catch(() => null)) as
    | Array<{
        is_admin?: boolean
        role_level?: number
        is_principal_pastor?: boolean
        pastor_category?: string | null
      }>
    | null
  const profile = Array.isArray(rows) ? rows[0] : null
  if (!profile) return null

  const allowed =
    profile.is_admin === true ||
    profile.is_principal_pastor === true ||
    (profile.role_level ?? 0) >= 3 ||
    profile.pastor_category != null
  return allowed ? user.id : null
}

/* Limitation de débit simple par utilisateur (mémoire de l'isolate). */
const sends = new Map<string, { count: number; resetAt: number }>()

function rateLimited(userId: string): boolean {
  const now = Date.now()
  if (sends.size > 500) {
    for (const [key, entry] of sends) {
      if (entry.resetAt <= now) sends.delete(key)
    }
    if (sends.size > 500) sends.clear()
  }
  const entry = sends.get(userId)
  if (!entry || entry.resetAt <= now) {
    sends.set(userId, { count: 1, resetAt: now + RATE_WINDOW_MS })
    return false
  }
  if (entry.count >= MAX_SENDS_PER_WINDOW) return true
  entry.count += 1
  return false
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(req) })
  }
  if (req.method !== 'POST') {
    return json(req, { error: 'Méthode non autorisée.' }, 405)
  }

  try {
    const authHeader = req.headers.get('Authorization') ?? ''
    if (!/^Bearer\s+\S+$/.test(authHeader)) {
      return json(req, { error: 'Non authentifié.' }, 401)
    }

    const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim().replace(/\/+$/, '')
    const supabaseAnonKey = (Deno.env.get('SUPABASE_ANON_KEY') ?? '').trim()
    if (!supabaseUrl || !supabaseAnonKey) {
      return json(req, { error: 'Service d\'authentification non configuré.' }, 503)
    }

    let userId: string | null = null
    try {
      userId = await authorizeBackoffice(supabaseUrl, supabaseAnonKey, authHeader)
    } catch (err) {
      console.error('[send-sms] Vérification auth impossible:', err)
      return json(req, { error: 'Vérification de la session impossible.' }, 503)
    }
    if (!userId) {
      return json(req, { error: 'Accès réservé aux responsables du back-office.' }, 403)
    }

    let body: Record<string, unknown>
    try {
      const parsed = await req.json()
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return json(req, { error: 'Requête invalide.' }, 400)
      }
      body = parsed as Record<string, unknown>
    } catch {
      return json(req, { error: 'Requête invalide.' }, 400)
    }

    const channel = body.channel === undefined ? 'sms' : body.channel
    if (channel !== 'sms' && channel !== 'whatsapp') {
      return json(req, { error: 'Canal non pris en charge.' }, 400)
    }

    const to = normalizePhone(body.to)
    if (!to) {
      return json(req, { error: 'Numéro de téléphone invalide.' }, 400)
    }

    const message = typeof body.message === 'string' ? body.message.trim() : ''
    if (!message || message.length > MAX_MESSAGE_LENGTH) {
      return json(req, { error: 'Message vide ou trop long (1600 caractères maximum).' }, 400)
    }

    if (rateLimited(userId)) {
      return json(req, { error: 'Trop d\'envois en peu de temps. Réessayez dans une minute.' }, 429)
    }

    const TWILIO_ACCOUNT_SID = Deno.env.get('TWILIO_ACCOUNT_SID')
    const TWILIO_AUTH_TOKEN = Deno.env.get('TWILIO_AUTH_TOKEN')
    const TWILIO_PHONE_NUMBER = Deno.env.get('TWILIO_PHONE_NUMBER')
    const WHATSAPP_PHONE_NUMBER = Deno.env.get('WHATSAPP_BUSINESS_PHONE_NUMBER')

    if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !TWILIO_PHONE_NUMBER) {
      return json(req, { error: 'Service d\'envoi non configuré.' }, 503)
    }

    const client = twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN)
    const from = channel === 'whatsapp'
      ? `whatsapp:${WHATSAPP_PHONE_NUMBER || TWILIO_PHONE_NUMBER}`
      : TWILIO_PHONE_NUMBER
    const toFormatted = channel === 'whatsapp' ? `whatsapp:${to}` : to

    const result = await client.messages.create({ body: message, from, to: toFormatted })

    return json(req, {
      success: true,
      messageSid: result.sid,
      status: result.status,
      channel,
    })
  } catch (err) {
    console.error('[send-sms] Erreur:', err)
    return json(req, { error: 'Erreur lors de l\'envoi du message.' }, 500)
  }
})

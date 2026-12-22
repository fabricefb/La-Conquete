/* Réponse publique (invité sans compte) à un événement.
   Le navigateur n'écrit pas directement dans Supabase : ce handler filtre les
   robots (champ piège + délai minimal), limite le débit par IP et valide les
   champs avant d'appeler la RPC submit_public_event_rsvp().
   La table event_rsvps reste fermée en écriture directe à anon. */

import { sendTransactionalEmail, type EmailEnv } from './_lib/email';

interface Env extends EmailEnv {
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
}

interface EventRsvpContext {
  request: Request;
  env: Env;
  waitUntil?: (promise: Promise<unknown>) => void;
}

const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 5;
const MAX_BODY_BYTES = 10_000;
const MAX_TRACKED_IPS = 5000;
const UPSTREAM_TIMEOUT_MS = 10_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hits = new Map<string, { count: number; resetAt: number }>();

function json(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function clean(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .trim()
    .slice(0, max);
}

function clientIp(request: Request): string {
  return (
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

function pruneHits(now: number) {
  if (hits.size <= MAX_TRACKED_IPS) return;
  for (const [key, entry] of hits) {
    if (entry.resetAt <= now) hits.delete(key);
  }
  if (hits.size > MAX_TRACKED_IPS) hits.clear();
}

function rateLimited(ip: string): boolean {
  const now = Date.now();
  pruneHits(now);
  const current = hits.get(ip);
  if (!current || current.resetAt <= now) {
    hits.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return false;
  }
  if (current.count >= MAX_PER_WINDOW) return true;
  current.count += 1;
  return false;
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function sendRsvpConfirmation(
  baseUrl: string,
  headers: Record<string, string>,
  env: EmailEnv,
  params: { eventId: string; name: string; email: string; status: 'going' | 'maybe' },
): Promise<void> {
  try {
    const response = await fetchWithTimeout(
      `${baseUrl}/rest/v1/events?id=eq.${encodeURIComponent(params.eventId)}&select=title,event_date,location`,
      { method: 'GET', headers },
    );
    if (!response.ok) return;
    const rows = (await response.json().catch(() => null)) as
      | { title?: string; event_date?: string; location?: string }[]
      | null;
    const event = Array.isArray(rows) ? rows[0] : null;
    if (!event?.title) return;

    let dateLine = '';
    if (event.event_date) {
      const date = new Date(event.event_date);
      if (Number.isFinite(date.getTime())) {
        const label = date.toLocaleDateString('fr-FR', {
          weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
          hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lubumbashi',
        });
        dateLine = `\nDate : ${label}`;
      }
    }
    const locationLine = event.location ? `\nLieu : ${event.location}` : '';
    const statusLine = params.status === 'going'
      ? 'Votre présence est bien confirmée.'
      : 'Votre intérêt est bien noté. Nous vous tiendrons informé(e).';

    await sendTransactionalEmail(env, {
      to: params.email,
      subject: `${params.status === 'going' ? 'Présence confirmée' : 'Intérêt noté'} — ${event.title}`,
      text: `Bonjour ${params.name},\n\n${statusLine}\n\nÉvénement : ${event.title}${dateLine}${locationLine}\n\nVous pouvez modifier votre réponse à tout moment depuis la page Événements du site.\n\nÀ bientôt,\nÉglise Évangélique La Conquête`,
    });
  } catch {
    /* silencieux : l'email est un complément non bloquant */
  }
}

export async function onRequest(context: EventRsvpContext): Promise<Response> {
  const { request, env } = context;
  if (request.method !== 'POST') {
    return json({ error: 'Méthode non autorisée.' }, 405, { Allow: 'POST' });
  }

  const ip = clientIp(request);
  if (rateLimited(ip)) {
    return json(
      { error: 'Trop de demandes envoyées. Réessayez dans quelques minutes.' },
      429,
      { 'Retry-After': String(Math.ceil(WINDOW_MS / 1000)) },
    );
  }

  const declaredLength = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    return json({ error: 'Demande trop volumineuse.' }, 413);
  }

  let body: Record<string, unknown>;
  try {
    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {
      return json({ error: 'Demande trop volumineuse.' }, 413);
    }
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return json({ error: 'Requête invalide.' }, 400);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return json({ error: 'Requête invalide.' }, 400);
  }

  /* Champ piège : rempli uniquement par les robots. On répond « succès »
     pour ne pas leur apprendre que le filtre a fonctionné. */
  if (clean(body.website, 200) !== '') return json({ ok: true, status: 'going' });

  /* Un humain a besoin de plus d'1,5 seconde pour remplir le formulaire. */
  const startedAt = typeof body.startedAt === 'number' ? body.startedAt : Number(body.startedAt);
  const now = Date.now();
  if (
    !Number.isFinite(startedAt) ||
    startedAt > now + 5 * 60 * 1000 ||
    now - startedAt < 1500
  ) {
    return json({ ok: true, status: 'going' });
  }

  const eventId = clean(body.eventId, 36);
  const name = clean(body.name, 120);
  const email = clean(body.email, 160).toLowerCase();
  const phone = clean(body.phone, 40);
  const status = clean(body.status, 20).toLowerCase() || 'going';

  if (!UUID_RE.test(eventId)) {
    return json({ error: 'Événement introuvable.' }, 400);
  }
  if (name.length < 2) {
    return json({ error: 'Merci d’indiquer votre nom complet.' }, 400);
  }
  if (email.length < 5 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return json({ error: 'Adresse email invalide.' }, 400);
  }
  if (status !== 'going' && status !== 'maybe') {
    return json({ error: 'Réponse invalide.' }, 400);
  }

  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
    return json({ error: "Les réponses ne sont pas configurées sur ce déploiement." }, 503);
  }

  const baseUrl = env.SUPABASE_URL.replace(/\/+$/, '');
  const headers = {
    apikey: env.SUPABASE_ANON_KEY,
    authorization: `Bearer ${env.SUPABASE_ANON_KEY}`,
    'content-type': 'application/json',
  };

  try {
    const response = await fetchWithTimeout(`${baseUrl}/rest/v1/rpc/submit_public_event_rsvp`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        p_event_id: eventId,
        p_name: name,
        p_email: email,
        p_phone: phone || null,
        p_status: status,
      }),
    });

    if (response.ok) {
      const task = sendRsvpConfirmation(baseUrl, headers, env, { eventId, name, email, status });
      if (typeof context.waitUntil === 'function') {
        try { context.waitUntil(task); } catch { /* promesse laissée courir */ }
      } else {
        await task;
      }
      return json({ ok: true, status });
    }

    if (response.status === 404) {
      const raw = await response.text();
      if (/PGRST202|Could not find the function/i.test(raw)) {
        return json(
          { error: "Les réponses ne sont pas encore activées. Réessayez dans quelques instants." },
          503,
        );
      }
      return json({ error: "Votre réponse n’a pas pu être enregistrée. Réessayez." }, 502);
    }

    if (response.status === 400) {
      const raw = await response.text();
      let messageErreur = '';
      try {
        messageErreur = String((JSON.parse(raw) as { message?: string }).message || '');
      } catch {
        /* réponse non JSON : message générique */
      }
      return json({ error: messageErreur || 'Votre réponse n’a pas pu être enregistrée.' }, 400);
    }

    return json({ error: "Votre réponse n’a pas pu être enregistrée. Réessayez." }, 502);
  } catch {
    return json({ error: "Votre réponse n’a pas pu être enregistrée. Réessayez." }, 502);
  }
}

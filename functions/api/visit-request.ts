/* Réception de la demande « Première visite » (contact / visite pastorale).
   Le navigateur n'écrit pas directement dans Supabase : ce handler filtre
   les robots (champ piège + délai minimal), limite le débit par IP et valide
   les champs avant d'appeler la RPC submit_public_visit_request().
   La clé anon publique est la seule utilisée ; la table visit_requests reste
   fermée en écriture directe à anon (RLS + privilèges). */

import { scheduleTransactionalEmail } from './_lib/email';

interface Env {
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  RESEND_API_KEY?: string;
  MAIL_FROM?: string;
  MAIL_REPLY_TO?: string;
}

interface VisitRequestContext {
  request: Request;
  env: Env;
  waitUntil?: (promise: Promise<unknown>) => void;
}

const VISIT_TYPE_LABELS: Record<string, string> = {
  pastorale: 'Visite pastorale',
  evangelisation: 'Visite d’évangélisation',
  malade: 'Visite à un malade',
  encouragement: 'Visite d’encouragement',
  suivi: 'Visite de suivi',
};

const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 5;
const MAX_BODY_BYTES = 20_000;
const MAX_TRACKED_IPS = 5000;
const UPSTREAM_TIMEOUT_MS = 10_000;
const hits = new Map<string, { count: number; resetAt: number }>();

const ALLOWED_VISIT_TYPES = new Set([
  'pastorale',
  'evangelisation',
  'malade',
  'encouragement',
  'suivi',
]);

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

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export async function onRequest(context: VisitRequestContext): Promise<Response> {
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
  if (clean(body.website, 200) !== '') return json({ ok: true });

  /* Un humain a besoin de plus d'1,5 seconde pour remplir le formulaire. */
  const startedAt = typeof body.startedAt === 'number' ? body.startedAt : Number(body.startedAt);
  const now = Date.now();
  if (
    !Number.isFinite(startedAt) ||
    startedAt > now + 5 * 60 * 1000 ||
    now - startedAt < 1500
  ) {
    return json({ ok: true });
  }

  const name = clean(body.name, 120);
  const phone = clean(body.phone, 40);
  const email = clean(body.email, 160);
  const address = clean(body.address, 300);
  const visitType = clean(body.visitType, 30) || 'suivi';
  const preferredDate = clean(body.preferredDate, 10);
  const message = clean(body.message, 2000);

  if (name.length < 2) return json({ error: 'Indiquez votre nom complet.' }, 400);
  if (phone.replace(/\D/g, '').length < 7) {
    return json({ error: 'Indiquez un numéro de téléphone valide.' }, 400);
  }
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return json({ error: 'Adresse email invalide.' }, 400);
  }
  if (!ALLOWED_VISIT_TYPES.has(visitType)) {
    return json({ error: 'Type de demande invalide.' }, 400);
  }
  if (preferredDate) {
    if (!isValidIsoDate(preferredDate)) {
      return json({ error: 'Date souhaitée invalide.' }, 400);
    }
    const today = new Date().toISOString().slice(0, 10);
    if (preferredDate < today) {
      return json({ error: 'Choisissez une date à partir d’aujourd’hui.' }, 400);
    }
  }

  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
    return json({ error: "Le formulaire n'est pas configuré sur ce déploiement." }, 503);
  }

  const baseUrl = env.SUPABASE_URL.replace(/\/+$/, '');
  const headers = {
    apikey: env.SUPABASE_ANON_KEY,
    authorization: `Bearer ${env.SUPABASE_ANON_KEY}`,
    'content-type': 'application/json',
  };

  try {
    const response = await fetchWithTimeout(`${baseUrl}/rest/v1/rpc/submit_public_visit_request`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        p_name: name,
        p_phone: phone,
        p_email: email,
        p_address: address,
        p_visit_type: visitType,
        p_preferred_date: preferredDate || null,
        p_message: message,
      }),
    });

    if (response.ok) {
      if (email) {
        const visitLabel = VISIT_TYPE_LABELS[visitType] || 'Demande de visite';
        let dateLine = '';
        if (preferredDate) {
          const dateLabel = new Date(`${preferredDate}T00:00:00Z`).toLocaleDateString('fr-FR', {
            day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
          });
          dateLine = `\nDate souhaitée : ${dateLabel}`;
        }
        scheduleTransactionalEmail(context, env, {
          to: email,
          subject: 'Votre demande de visite — Église Évangélique La Conquête',
          text: `Bonjour ${name},\n\nNous avons bien reçu votre demande de visite (${visitLabel}).${dateLine}\n\nLe bureau pastoral vous contactera pour convenir des détails. Pour toute question, répondez à cet email ou appelez-nous.\n\nFraternellement,\nÉglise Évangélique La Conquête`,
        });
      }
      return json({ ok: true });
    }

    if (response.status === 404) {
      const raw = await response.text();
      if (/PGRST202|Could not find the function/i.test(raw)) {
        return json(
          { error: "Le formulaire n'est pas encore activé. Réessayez dans quelques instants." },
          503,
        );
      }
      return json({ error: "L'envoi a échoué. Réessayez ou appelez-nous." }, 502);
    }

    if (response.status === 400) {
      const raw = await response.text();
      let messageErreur = '';
      try {
        messageErreur = String((JSON.parse(raw) as { message?: string }).message || '');
      } catch {
        /* réponse non JSON : message générique */
      }
      if (/Trop de demandes/i.test(messageErreur)) {
        return json({ error: messageErreur }, 429, { 'Retry-After': '3600' });
      }
      return json({ error: messageErreur || 'Vérifiez les champs du formulaire.' }, 400);
    }

    return json({ error: "L'envoi a échoué. Réessayez ou appelez-nous." }, 502);
  } catch {
    return json({ error: "L'envoi a échoué. Réessayez ou appelez-nous." }, 502);
  }
}

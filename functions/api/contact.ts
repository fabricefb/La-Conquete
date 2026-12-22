/* Réception du formulaire de contact.
   Le navigateur n'écrit plus directement dans Supabase : ce handler filtre
   les robots (champ piège + délai minimal), limite le débit par IP et valide
   les champs avant l'insertion. Le jeton utilisé reste la clé anon publique ;
   la politique RLS n'autorise que l'INSERT sur contact_messages. */

import { scheduleTransactionalEmail, type EmailEnv } from './_lib/email';

interface Env extends EmailEnv {
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
}

interface ContactContext {
  request: Request;
  env: Env;
  waitUntil?: (promise: Promise<unknown>) => void;
}

const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 5;
const MAX_BODY_BYTES = 20_000;
const MAX_TRACKED_IPS = 5000;
const UPSTREAM_TIMEOUT_MS = 10_000;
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

export async function onRequest(context: ContactContext): Promise<Response> {
  const { request, env } = context;
  if (request.method !== 'POST') {
    return json({ error: 'Méthode non autorisée.' }, 405, { Allow: 'POST' });
  }

  const ip = clientIp(request);
  if (rateLimited(ip)) {
    return json(
      { error: 'Trop de messages envoyés. Réessayez dans quelques minutes.' },
      429,
      { 'Retry-After': String(Math.ceil(WINDOW_MS / 1000)) },
    );
  }

  const declaredLength = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    return json({ error: 'Message trop volumineux.' }, 413);
  }

  let body: Record<string, unknown>;
  try {
    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {
      return json({ error: 'Message trop volumineux.' }, 413);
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

  /* Un humain a besoin de plus d'1,5 seconde pour remplir le formulaire.
     Un horodatage absent ou invalide est traité comme un robot. */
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
  const subject = clean(body.subject, 160);
  const message = clean(body.message, 5000);
  const visitorType = clean(body.visitorType, 20);

  if (name.length < 2) return json({ error: 'Indiquez votre nom complet.' }, 400);
  if (phone.replace(/\D/g, '').length < 7) {
    return json({ error: 'Indiquez un numéro de téléphone valide.' }, 400);
  }
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return json({ error: 'Adresse email invalide.' }, 400);
  }
  if (subject.length < 2) return json({ error: 'Précisez le sujet.' }, 400);
  if (message.length < 5) return json({ error: 'Votre message est trop court.' }, 400);

  const allowedVisitors = new Set(['nouveau', 'visiteur', 'membre', 'autre']);
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
    return json({ error: "Le formulaire n'est pas configuré sur ce déploiement." }, 503);
  }

  const baseUrl = env.SUPABASE_URL.replace(/\/+$/, '');
  const headers = {
    apikey: env.SUPABASE_ANON_KEY,
    authorization: `Bearer ${env.SUPABASE_ANON_KEY}`,
    'content-type': 'application/json',
  };
  const visitorValue = allowedVisitors.has(visitorType) ? visitorType : null;

  try {
    /* 1. RPC validée côté base (migration 20261214000000) : seule voie
       d'écriture une fois la RLS verrouillée. */
    let response = await fetchWithTimeout(`${baseUrl}/rest/v1/rpc/submit_contact_message`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        p_name: name,
        p_phone: phone,
        p_email: email,
        p_visitor_type: visitorValue,
        p_subject: subject,
        p_message: message,
      }),
    });

    /* 2. Repli transitoire : si la RPC n'existe pas encore, l'ancien INSERT
       direct (autorisé par la politique anon alors en place) prend le relais
       pour ne jamais perdre un message pendant la fenêtre de migration. */
    if (response.status === 404) {
      const raw = await response.text();
      if (!/PGRST202|Could not find the function/i.test(raw)) {
        return json({ error: "L'envoi a échoué. Réessayez ou contactez-nous par téléphone." }, 502);
      }
      response = await fetchWithTimeout(`${baseUrl}/rest/v1/contact_messages`, {
        method: 'POST',
        headers: { ...headers, prefer: 'return=minimal' },
        body: JSON.stringify({
          name,
          phone,
          email,
          visitor_type: visitorValue,
          subject,
          message,
          status: 'nouveau',
        }),
      });
      if (!response.ok) {
        return json(
          { error: "L'envoi a échoué. Réessayez ou contactez-nous par téléphone." },
          502,
        );
      }
      if (email) {
        scheduleTransactionalEmail(context, env, {
          to: email,
          subject: 'Nous avons bien reçu votre message — Église Évangélique La Conquête',
          text: `Bonjour ${name},\n\nNous avons bien reçu votre message (${subject}) et vous répondrons dès que possible.\n\nPour toute question urgente, répondez à cet email ou appelez-nous.\n\nFraternellement,\nÉglise Évangélique La Conquête`,
        });
      }
      return json({ ok: true });
    }

    if (!response.ok) {
      if (response.status === 400) {
        const raw = await response.text();
        let messageErreur = '';
        try {
          messageErreur = String((JSON.parse(raw) as { message?: string }).message || '');
        } catch {
          /* réponse non JSON : message générique */
        }
        return json({ error: messageErreur || 'Vérifiez les champs du formulaire.' }, 400);
      }
      return json(
        { error: "L'envoi a échoué. Réessayez ou contactez-nous par téléphone." },
        502,
      );
    }

    if (email) {
      scheduleTransactionalEmail(context, env, {
        to: email,
        subject: 'Nous avons bien reçu votre message — Église Évangélique La Conquête',
        text: `Bonjour ${name},\n\nNous avons bien reçu votre message (${subject}) et vous répondrons dès que possible.\n\nPour toute question urgente, répondez à cet email ou appelez-nous.\n\nFraternellement,\nÉglise Évangélique La Conquête`,
      });
    }
    return json({ ok: true });
  } catch {
    return json(
      { error: "L'envoi a échoué. Réessayez ou contactez-nous par téléphone." },
      502,
    );
  }
}

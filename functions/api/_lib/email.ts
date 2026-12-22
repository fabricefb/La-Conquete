/* Envoi d'emails transactionnels (confirmations de formulaires publics).
   Fournisseur : Resend (API HTTP). Configuration dans Cloudflare Pages :
     RESEND_API_KEY  (secret)   clé API Resend
     MAIL_FROM       (variable) expéditeur vérifié, ex. "La Conquête <noreply@domaine>"
     MAIL_REPLY_TO   (variable, facultatif) adresse de réponse
   Sans ces variables, l'envoi est simplement ignoré (mode no-op) : les
   formulaires continuent de fonctionner normalement. */

export interface EmailEnv {
  RESEND_API_KEY?: string;
  MAIL_FROM?: string;
  MAIL_REPLY_TO?: string;
}

export interface TransactionalEmail {
  to: string;
  subject: string;
  text: string;
}

const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const EMAIL_TIMEOUT_MS = 8_000;

function isValidEmail(value: string): boolean {
  return value.length >= 5 && value.length <= 160 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value);
}

export async function sendTransactionalEmail(env: EmailEnv, message: TransactionalEmail): Promise<boolean> {
  const apiKey = (env.RESEND_API_KEY || '').trim();
  const from = (env.MAIL_FROM || '').trim();
  const to = (message.to || '').trim();
  if (!apiKey || !from || !isValidEmail(to)) return false;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), EMAIL_TIMEOUT_MS);
  try {
    const response = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject: message.subject,
        text: message.text,
        ...(env.MAIL_REPLY_TO ? { reply_to: env.MAIL_REPLY_TO.trim() } : {}),
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      /* On ne journalise jamais le contenu de l'email ni la clé API. */
      console.warn('[email] envoi refusé par le fournisseur, statut', response.status);
      return false;
    }
    return true;
  } catch {
    console.warn('[email] envoi impossible (réseau ou délai dépassé)');
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Planifie l'envoi sans bloquer la réponse HTTP (waitUntil si disponible). */
export function scheduleTransactionalEmail(
  context: { waitUntil?: (promise: Promise<unknown>) => void },
  env: EmailEnv,
  message: TransactionalEmail,
): void {
  const task = sendTransactionalEmail(env, message).catch(() => false);
  if (typeof context.waitUntil === 'function') {
    try {
      context.waitUntil(task);
      return;
    } catch {
      /* contexte sans waitUntil exploitable : on laisse la promesse courir */
    }
  }
  void task;
}

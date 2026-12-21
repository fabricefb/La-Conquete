/* Proxy d'images Facebook.
   Les vignettes Graph API vivent sur fbcdn/fbsbx. Les servir via notre
   domaine évite les requêtes tierces, protège l'IP des visiteurs et permet
   un cache CDN commun. Liste blanche stricte pour éviter tout SSRF. */

const ALLOWED_HOST = /(^|\.)fbcdn\.net$|(^|\.)fbsbx\.com$/i;
const ALLOWED_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
]);
const MAX_BYTES = 8 * 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 8000;

function error(message: string, status: number): Response {
  return new Response(message, {
    status,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

export async function onRequestGet(context: { request: Request }): Promise<Response> {
  const requestUrl = new URL(context.request.url);
  const raw = requestUrl.searchParams.get('url');
  if (!raw) return error('Paramètre url manquant.', 400);

  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    return error('URL invalide.', 400);
  }

  if (
    target.protocol !== 'https:' ||
    !ALLOWED_HOST.test(target.hostname) ||
    (target.port !== '' && target.port !== '443') ||
    target.username ||
    target.password
  ) {
    return error('Source non autorisée.', 400);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  let upstream: Response;
  try {
    upstream = await fetch(target.toString(), {
      headers: {
        accept: 'image/avif,image/webp,image/jpeg,image/png,image/gif,*/*;q=0.5',
        'user-agent': 'Mozilla/5.0 (compatible; LaConqueteImageProxy/1.0)',
      },
      redirect: 'manual',
      signal: controller.signal,
    });
  } catch {
    return error('Image indisponible.', 502);
  } finally {
    clearTimeout(timer);
  }

  if (upstream.status >= 300 && upstream.status < 400) {
    return error('Redirection non autorisée.', 502);
  }
  if (!upstream.ok) return error('Image indisponible.', upstream.status === 404 ? 404 : 502);

  const contentType = (upstream.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!ALLOWED_TYPES.has(contentType)) return error('Type d\'image non autorisé.', 415);

  const contentLength = Number(upstream.headers.get('content-length') || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_BYTES) {
    return error('Image trop volumineuse.', 413);
  }
  if (!upstream.body) return error('Image indisponible.', 502);

  /* La longueur déclarée peut mentir ou manquer : on plafonne à la lecture. */
  const reader = upstream.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > MAX_BYTES) {
        await reader.cancel().catch(() => undefined);
        return error('Image trop volumineuse.', 413);
      }
      chunks.push(value);
    }
  } catch {
    return error('Image indisponible.', 502);
  }

  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new Response(body, {
    status: 200,
    headers: {
      'content-type': contentType,
      'content-length': String(total),
      'cache-control': 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'",
    },
  });
}

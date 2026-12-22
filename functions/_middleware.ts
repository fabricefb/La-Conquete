import { PAGE_META, SITE_URL } from '../shared/seo-meta';

/* Le site est une SPA : le middleware sert le bon HTML pour les URL
   publiques connues, redirige les anciennes adresses et renvoie un vrai
   statut 404 (avec la page « introuvable ») pour tout le reste. Sans cela,
   Cloudflare renvoyait index.html en 200 pour n'importe quelle URL, ce qui
   créait des soft 404 et dupliquait le canonical de l'accueil. */

interface AssetsBinding {
  fetch(input: Request | string | URL): Promise<Response>;
}

interface MiddlewareContext {
  request: Request;
  env: { ASSETS?: AssetsBinding };
  next: () => Promise<Response>;
}

const NOT_FOUND_META = {
  title: 'Page introuvable — Église Évangélique La Conquête',
  description:
    "La page demandée n'existe pas ou a été déplacée. Retrouvez l'accueil, l'agenda et les coordonnées de l'Église Évangélique La Conquête à Lubumbashi.",
};

/* Pages publiques servies en 200 mais qui ne doivent jamais être indexées
   (pages utilitaires liées à un lien personnel, ex. désinscription). */
const NOINDEX_PATHS = new Set(['/desinscription-newsletter']);

/* Les règles de public/_headers ne s'appliquent pas aux réponses produites
   par une Function : on repose donc les en-têtes de sécurité sur le HTML.
   Garder les deux listes synchronisées avec public/_headers. */
const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy':
    "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; upgrade-insecure-requests; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob: https://*.supabase.co https://*.facebook.com https://*.fbcdn.net https://*.fbsbx.com https://*.ytimg.com https://img.youtube.com https://*.tile.openstreetmap.org https://unpkg.com https://*.r2.dev https://*.workers.dev https://images.laconquete.cd; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.workers.dev https://*.r2.dev https://*.r2.cloudflarestorage.com; media-src 'self' blob: https://*.supabase.co https://*.fbcdn.net https://*.r2.dev https://*.workers.dev; frame-src https://*.facebook.com https://facebook.com https://www.youtube.com https://www.youtube-nocookie.com https://maps.google.com; worker-src 'self' blob:; manifest-src 'self'",
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy':
    'accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=(), interest-cohort=()',
  'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
  'X-XSS-Protection': '0',
};

/* Filet de sécurité si _redirects n'est pas encore pris en compte. */
const LEGACY_REDIRECTS: Record<string, string> = {
  '/vision': '/a-propos',
  '/culte': '/activites',
  '/enseignements': '/articles',
  '/emissions': '/medias',
  '/emision': '/medias',
  '/departments': '/ministeres',
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function replaceMeta(
  html: string,
  attribute: 'name' | 'property',
  key: string,
  content: string,
): string {
  const pattern = new RegExp(`<meta ${attribute}="${key}" content="[^"]*"\\s*/?>`);
  const tag = `<meta ${attribute}="${key}" content="${escapeHtml(content)}" />`;
  return pattern.test(html) ? html.replace(pattern, tag) : html.replace('</head>', `    ${tag}\n  </head>`);
}

/* Les réponses qui ne passent pas par htmlResponse (API, assets, HEAD,
   méthodes non-GET…) doivent aussi porter les en-têtes de sécurité, car
   les règles de public/_headers ne couvrent pas les réponses des Functions. */
function securedResponse(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(key)) headers.set(key, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function htmlResponse(html: string, status: number, source: Response, headOnly: boolean, noindex = false): Response {
  const headers = new Headers(source.headers);
  headers.delete('content-length');
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) headers.set(key, value);
  headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
  if (status === 404 || noindex) {
    headers.set('X-Robots-Tag', 'noindex, follow');
  }
  return new Response(headOnly ? null : html, {
    status,
    statusText: status === 404 ? 'Not Found' : source.statusText,
    headers,
  });
}

export async function onRequest(context: MiddlewareContext): Promise<Response> {
  const url = new URL(context.request.url);
  const method = context.request.method;
  if (method !== 'GET' && method !== 'HEAD') return securedResponse(await context.next());

  const rawPath = url.pathname;

  /* API, fichiers statiques et assets versionnés : comportement inchangé,
     en-têtes de sécurité ajoutés s'ils manquent. */
  if (
    rawPath.startsWith('/api/') ||
    rawPath.startsWith('/assets/') ||
    /\.[a-z0-9]+$/i.test(rawPath)
  ) {
    return securedResponse(await context.next());
  }

  /* Une seule URL par page : pas de doublon avec slash final. */
  const path = rawPath.replace(/\/+$/, '') || '/';
  if (path !== rawPath && rawPath !== '/') {
    return securedResponse(Response.redirect(url.origin + path + url.search, 301));
  }

  const legacy = LEGACY_REDIRECTS[path];
  if (legacy) return securedResponse(Response.redirect(url.origin + legacy + url.search, 301));

  const isHome = path === '/';
  const meta = isHome ? PAGE_META['/'] : PAGE_META[path];
  const notFound = !meta;
  const noindex = notFound || NOINDEX_PATHS.has(path);

  let source: Response;
  try {
    const assetUrl = new URL('/index.html', url);
    source = context.env.ASSETS
      ? await context.env.ASSETS.fetch(assetUrl)
      : await context.next();
  } catch {
    source = await context.next();
  }

  const contentType = source.headers.get('content-type') || '';
  if (!contentType.includes('text/html')) return securedResponse(source);

  let html = await source.text();
  const canonical = SITE_URL + (isHome ? '/' : path);
  const pageMeta = meta ?? NOT_FOUND_META;

  html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(pageMeta.title)}</title>`);
  html = replaceMeta(html, 'name', 'description', pageMeta.description);
  html = replaceMeta(html, 'property', 'og:title', pageMeta.title);
  html = replaceMeta(html, 'property', 'og:description', pageMeta.description);
  html = replaceMeta(html, 'name', 'twitter:title', pageMeta.title);
  html = replaceMeta(html, 'name', 'twitter:description', pageMeta.description);

  if (notFound || NOINDEX_PATHS.has(path)) {
    html = replaceMeta(html, 'name', 'robots', 'noindex, follow');
    html = html.replace(/<link id="canonical-link"[^>]*\/?>\s*/i, '');
    html = html.replace(/<meta property="og:url" content="[^"]*"\s*\/?>\s*/i, '');
  } else {
    html = replaceMeta(html, 'name', 'robots', 'index, follow, max-image-preview:large');
    html = replaceMeta(html, 'property', 'og:url', canonical);
    html = html.replace(
      /(<link id="canonical-link" rel="canonical" href=")[^"]*(")/,
      `$1${canonical}$2`,
    );
  }

  /* L'image du héros est le LCP de l'accueil : la précharger évite
     d'attendre l'exécution du JavaScript pour découvrir la ressource. */
  if (isHome) {
    html = html.replace(
      '</head>',
      [
        '    <link rel="preload" as="image" href="/church-photo-3.webp" imagesrcset="/church-photo-3-800.webp 800w, /church-photo-3.webp 1400w" imagesizes="100vw" fetchpriority="high" />',
        '    <link rel="preload" href="/fonts/playfair-display-400-900-italic-latin.woff2" as="font" type="font/woff2" crossorigin />',
        '  </head>',
      ].join('\n'),
    );
  }

  return htmlResponse(html, notFound ? 404 : 200, source, method === 'HEAD', noindex);
}

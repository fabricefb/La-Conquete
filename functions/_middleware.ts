import { PAGE_META, SITE_URL } from '../shared/seo-meta';

/* Le site est une SPA : sans ce middleware, toutes les URL renvoient le même
   <head> (canonical « / »), ce qui pousse Google à fusionner /contact et
   /a-propos avec l'accueil. On réécrit ici les balises de la page demandée
   dans le HTML brut, avant même l'exécution du JavaScript. */

interface MiddlewareContext {
  request: Request;
  next: () => Promise<Response>;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function replaceMeta(html: string, attribute: 'name' | 'property', key: string, content: string): string {
  const pattern = new RegExp(`<meta ${attribute}="${key}" content="[^"]*"\\s*/?>`);
  const tag = `<meta ${attribute}="${key}" content="${escapeHtml(content)}" />`;
  return pattern.test(html) ? html.replace(pattern, tag) : html.replace('</head>', `    ${tag}\n  </head>`);
}

export async function onRequest(context: MiddlewareContext): Promise<Response> {
  const url = new URL(context.request.url);
  const trimmed = url.pathname.replace(/\/+$/, '');
  const path = trimmed === '' ? '/' : trimmed;
  const meta = PAGE_META[path];

  const response = await context.next();
  if (!meta || context.request.method !== 'GET') return response;

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/html')) return response;

  let html = await response.text();
  const canonical = SITE_URL + path;

  html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(meta.title)}</title>`);
  html = replaceMeta(html, 'name', 'description', meta.description);
  html = replaceMeta(html, 'property', 'og:title', meta.title);
  html = replaceMeta(html, 'property', 'og:description', meta.description);
  html = replaceMeta(html, 'property', 'og:url', canonical);
  html = replaceMeta(html, 'name', 'twitter:title', meta.title);
  html = replaceMeta(html, 'name', 'twitter:description', meta.description);
  html = html.replace(
    /(<link id="canonical-link" rel="canonical" href=")[^"]*(")/,
    `$1${canonical}$2`,
  );

  const headers = new Headers(response.headers);
  headers.delete('content-length');

  return new Response(html, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

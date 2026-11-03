import { fetchFacebookFeed, type FacebookFeed } from '../../shared/facebook-feed';

interface Env {
  FB_PAGE_TOKEN?: string;
  FB_PAGE_ID?: string;
}

interface FeedPayload extends FacebookFeed {
  configured: boolean;
  syncedAt: string;
  source: 'facebook-live' | 'facebook-cache';
}

let lastGood: FeedPayload | null = null;

function json(body: unknown, status = 200, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

export async function onRequestGet(context: any) {
  const token = String(context.env?.FB_PAGE_TOKEN ?? '').trim();

  if (!token) {
    return json(
      {
        configured: false,
        error:
          'Flux Facebook non configuré : ajoutez le jeton de Page dans les variables FB_PAGE_TOKEN du projet Cloudflare Pages.',
        videos: [],
        photos: [],
        posts: [],
      },
      503,
    );
  }

  const cache = (globalThis as any).caches?.default as Cache | undefined;
  const cacheKey = new Request('https://la-conquete.internal/api/facebook-feed');

  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }

  let payload: FeedPayload;
  try {
    const feed = await fetchFacebookFeed({
      token,
      pageId: String(context.env?.FB_PAGE_ID ?? '').trim() || undefined,
    });
    payload = {
      ...feed,
      configured: true,
      syncedAt: new Date().toISOString(),
      source: 'facebook-live',
    };
    lastGood = payload;
  } catch (error) {
    if (!lastGood) {
      return json(
        {
          configured: true,
          error: error instanceof Error ? error.message : 'Flux Facebook indisponible.',
          videos: [],
          photos: [],
          posts: [],
        },
        502,
      );
    }
    payload = { ...lastGood, source: 'facebook-cache' };
  }

  const response = json(payload, 200, {
    'Cache-Control': 'public, max-age=300, s-maxage=600, stale-while-revalidate=86400',
  });

  if (cache && payload.source === 'facebook-live') {
    context.waitUntil?.(cache.put(cacheKey, response.clone()));
  }

  return response;
}

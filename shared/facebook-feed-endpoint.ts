/* Handler partagé des flux Facebook (église + jeunesse).
   Un seul jeton de Page par flux, uniquement côté serveur. */

import { fetchFacebookFeed, type FacebookFeed } from './facebook-feed';

export interface FacebookFeedPayload extends FacebookFeed {
  configured: boolean;
  syncedAt: string;
  source: 'facebook-live' | 'facebook-cache';
}

interface EndpointOptions {
  tokenEnv: string;
  pageIdEnv: string;
  defaultPageId: string;
  cacheUrl: string;
  notConfiguredMessage: string;
}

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

export function createFacebookFeedEndpoint({
  tokenEnv,
  pageIdEnv,
  defaultPageId,
  cacheUrl,
  notConfiguredMessage,
}: EndpointOptions) {
  let lastGood: FacebookFeedPayload | null = null;

  return async function onRequestGet(context: any) {
    const env = context?.env ?? {};
    const token = String(env[tokenEnv] ?? '').trim();

    if (!token) {
      return json(
        {
          configured: false,
          error: notConfiguredMessage,
          videos: [],
          photos: [],
          posts: [],
        },
        503,
      );
    }

    const cache = (globalThis as any).caches?.default as Cache | undefined;
    const cacheKey = new Request(cacheUrl);

    if (cache) {
      const hit = await cache.match(cacheKey);
      if (hit) return hit;
    }

    let payload: FacebookFeedPayload;
    try {
      const feed = await fetchFacebookFeed({
        token,
        pageId: String(env[pageIdEnv] ?? '').trim() || defaultPageId,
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
  };
}

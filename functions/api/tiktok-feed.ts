import { fetchTikTokFeed, type TikTokFeedVideo } from '../../shared/tiktok-feed';

interface Env {
  TIKTOK_ACCESS_TOKEN?: string;
}

interface FeedPayload {
  videos: TikTokFeedVideo[];
  configured: boolean;
  syncedAt: string;
  source: 'tiktok-live' | 'tiktok-cache';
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
  const token = String(context.env?.TIKTOK_ACCESS_TOKEN ?? '').trim();

  if (!token) {
    return json(
      {
        configured: false,
        error:
          'Flux TikTok non configuré : ajoutez le jeton dans les variables TIKTOK_ACCESS_TOKEN du projet Cloudflare Pages.',
        videos: [],
      },
      503,
    );
  }

  const cache = (globalThis as any).caches?.default as Cache | undefined;
  const cacheKey = new Request('https://la-conquete.internal/api/tiktok-feed');

  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }

  let payload: FeedPayload;
  try {
    const videos = await fetchTikTokFeed({ token });
    payload = {
      videos,
      configured: true,
      syncedAt: new Date().toISOString(),
      source: 'tiktok-live',
    };
    lastGood = payload;
  } catch (error) {
    if (!lastGood) {
      return json(
        {
          configured: true,
          error: error instanceof Error ? error.message : 'Flux TikTok indisponible.',
          videos: [],
        },
        502,
      );
    }
    payload = { ...lastGood, source: 'tiktok-cache' };
  }

  const response = json(payload, 200, {
    'Cache-Control': 'public, max-age=300, s-maxage=600, stale-while-revalidate=86400',
  });

  if (cache && payload.source === 'tiktok-live') {
    context.waitUntil?.(cache.put(cacheKey, response.clone()));
  }

  return response;
}

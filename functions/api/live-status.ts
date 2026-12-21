/* État « en direct » calculé côté serveur.
   Aucun jeton de Page ni clé YouTube n'est envoyé au navigateur : le client
   n'interroge que ce handler, qui lit les secrets dans l'environnement. */

import { FACEBOOK_PAGE_ID } from '../../shared/facebook-feed';
import { YOUTUBE_CHANNEL_ID } from '../../shared/youtube-feed';

interface Env {
  FB_PAGE_ID?: string;
  FB_PAGE_TOKEN?: string;
  YOUTUBE_API_KEY?: string;
  YOUTUBE_CHANNEL_ID?: string;
}

async function fetchJson(url: string, init: RequestInit = {}): Promise<any | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: { accept: 'application/json', ...(init.headers || {}) },
    });
    if (!response.ok) return null;
    return await response.json().catch(() => null);
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function youtubeIsLive(env: Env): Promise<boolean> {
  const key = String(env.YOUTUBE_API_KEY || '').trim();
  const channel = String(env.YOUTUBE_CHANNEL_ID || YOUTUBE_CHANNEL_ID).trim();
  if (!key || !channel) return false;

  const url = new URL('https://www.googleapis.com/youtube/v3/search');
  url.searchParams.set('part', 'snippet');
  url.searchParams.set('channelId', channel);
  url.searchParams.set('type', 'video');
  url.searchParams.set('eventType', 'live');
  url.searchParams.set('maxResults', '1');
  url.searchParams.set('key', key);

  const json = await fetchJson(url.toString());
  return Array.isArray(json?.items) && json.items.length > 0;
}

async function facebookIsLive(env: Env): Promise<boolean> {
  const token = String(env.FB_PAGE_TOKEN || '').trim();
  const pageId = String(env.FB_PAGE_ID || '').trim() || FACEBOOK_PAGE_ID;
  if (!token) return false;

  const url = new URL(`https://graph.facebook.com/v21.0/${pageId}/live_videos`);
  url.searchParams.set('fields', 'status,is_live_broadcast');
  url.searchParams.set('limit', '10');

  const json = await fetchJson(url.toString(), {
    headers: { authorization: `Bearer ${token}` },
  });
  const rows = Array.isArray(json?.data) ? json.data : [];
  return rows.some(
    (row: { status?: string; is_live_broadcast?: boolean }) =>
      row.status === 'LIVE' || row.is_live_broadcast === true,
  );
}

export async function onRequestGet(context: { env: Env }): Promise<Response> {
  const [youtube, facebook] = await Promise.all([
    youtubeIsLive(context.env),
    facebookIsLive(context.env),
  ]);

  return new Response(JSON.stringify({ youtube, facebook, checkedAt: new Date().toISOString() }), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'public, max-age=60, s-maxage=60, stale-while-revalidate=120',
      'x-content-type-options': 'nosniff',
    },
  });
}

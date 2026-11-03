/* Flux TikTok — Display API v2, jeton côté serveur uniquement.
   Le jeton vient de TIKTOK_ACCESS_TOKEN (Cloudflare Pages → Variables,
   ou .env.local en développement). Aucune clé n'est exposée au navigateur. */

export const TIKTOK_VIDEO_LIST_URL = 'https://open.tiktokapis.com/v2/video/list/';
const TIKTOK_FIELDS =
  'id,title,video_description,duration,cover_image_url,share_url,create_time';

export interface TikTokFeedVideo {
  id: string;
  title: string;
  description: string;
  publishedAt: string;
  duration: string;
  thumbnail: string;
  videoUrl: string;
}

export interface TikTokFeedOptions {
  token: string;
  limit?: number;
}

interface TikTokNode {
  id?: string;
  title?: string;
  video_description?: string;
  duration?: number;
  cover_image_url?: string;
  share_url?: string;
  create_time?: number;
}

interface TikTokResponse {
  data?: { videos?: TikTokNode[] };
  error?: { code?: string; message?: string };
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function firstLine(value: string, max = 120): string {
  const line = value.split(/\r?\n/).map((part) => part.trim()).find(Boolean) ?? '';
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  const total = Math.round(seconds);
  const minutes = Math.floor(total / 60);
  return `${minutes}:${String(total % 60).padStart(2, '0')}`;
}

export function normalizeTikTokVideos(json: TikTokResponse | null): TikTokFeedVideo[] {
  const data = Array.isArray(json?.data?.videos) ? json.data.videos : [];

  return data.flatMap((node) => {
    const id = text(node.id);
    const url = text(node.share_url);
    if (!id || !url) return [];
    const description = text(node.video_description);
    const created = Number(node.create_time);
    return [
      {
        id,
        title: text(node.title) || firstLine(description) || 'Vidéo TikTok',
        description: firstLine(description, 240),
        publishedAt: Number.isFinite(created) && created > 0
          ? new Date(created * 1000).toISOString().slice(0, 10)
          : '',
        duration: formatDuration(Number(node.duration)),
        thumbnail: text(node.cover_image_url),
        videoUrl: url,
      },
    ];
  });
}

export async function fetchTikTokFeed({
  token,
  limit = 20,
}: TikTokFeedOptions): Promise<TikTokFeedVideo[]> {
  if (!token.trim()) {
    throw new Error('Flux TikTok non configuré : jeton absent (TIKTOK_ACCESS_TOKEN).');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const url = new URL(TIKTOK_VIDEO_LIST_URL);
    url.searchParams.set('fields', TIKTOK_FIELDS);

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({ max_count: limit }),
      signal: controller.signal,
    });

    const json = (await response.json().catch(() => null)) as TikTokResponse | null;
    const code = json?.error?.code;
    if (!response.ok || (code && code !== 'ok')) {
      throw new Error(
        json?.error?.message || `TikTok Display API indisponible (${response.status})`,
      );
    }

    return normalizeTikTokVideos(json);
  } finally {
    clearTimeout(timeout);
  }
}

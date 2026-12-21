/* Flux Facebook automatique — Graph API, jeton de Page côté serveur uniquement.
   Le jeton n'est jamais exposé au navigateur : il vient de FB_PAGE_TOKEN
   (Cloudflare Pages → Variables, ou .env.local en développement). */

export const FACEBOOK_PAGE_ID = '524036004121342';
export const FACEBOOK_GRAPH_VERSION = 'v21.0';

export type FacebookVideoKind = 'video' | 'reel' | 'live';

export interface FacebookFeedVideo {
  id: string;
  title: string;
  description: string;
  publishedAt: string;
  thumbnail: string;
  videoUrl: string;
  isLive: boolean;
  kind: FacebookVideoKind;
}

export interface FacebookFeedPhoto {
  id: string;
  caption: string;
  publishedAt: string;
  thumbnail: string;
  image: string;
  postUrl: string;
}

export interface FacebookFeedPost {
  id: string;
  message: string;
  excerpt: string;
  image: string;
  publishedAt: string;
  postUrl: string;
}

export interface FacebookFeed {
  videos: FacebookFeedVideo[];
  photos: FacebookFeedPhoto[];
  posts: FacebookFeedPost[];
}

export interface FacebookFeedOptions {
  token: string;
  pageId?: string;
  videoLimit?: number;
  photoLimit?: number;
  postLimit?: number;
}

interface GraphNode {
  id?: string;
  title?: string;
  name?: string;
  alt_text?: string;
  description?: string;
  created_time?: string;
  creation_time?: string;
  permalink_url?: string;
  link?: string;
  picture?: string;
  status?: string;
  is_live_broadcast?: boolean;
  thumbnails?: { data?: GraphImage[] };
  images?: GraphImage[];
  [key: string]: unknown;
}

interface GraphImage {
  uri?: string;
  source?: string;
  width?: number;
  height?: number;
  is_preferred?: boolean;
}

interface GraphResponse {
  data?: GraphNode[];
  error?: { message?: string; code?: number };
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function firstLine(value: string, max = 120): string {
  const line = value.split(/\r?\n/).map((part) => part.trim()).find(Boolean) ?? '';
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

/* Publications de démonstration ou de test parfois laissées sur la Page :
   elles ne doivent jamais apparaître sur le site public. */
const TEST_CONTENT = /\b(test|tests|essai|dummy|lorem ipsum|hello world|ceci est un test|exemple de publication)\b/i;

function isTestContent(...values: string[]): boolean {
  return values.some((value) => TEST_CONTENT.test(value));
}

function publishedDay(node: GraphNode): string {
  return text(node.created_time || node.creation_time).slice(0, 10);
}

function pickThumbnail(node: GraphNode): string {
  const thumbs = (node.thumbnails?.data ?? []).filter(
    (item) => text(item.uri) && Number(item.width) > 0,
  );
  if (thumbs.length > 0) {
    const sorted = [...thumbs].sort((a, b) => Number(a.width) - Number(b.width));
    const chosen =
      sorted.find((item) => item.is_preferred) ??
      sorted.find((item) => Number(item.width) >= 640) ??
      sorted[sorted.length - 1];
    return text(chosen?.uri);
  }
  return text(node.picture);
}

function absoluteFacebookUrl(value: string): string {
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) return value;
  return `https://www.facebook.com/${value.replace(/^\/+/, '')}`;
}

function mediaUrl(node: GraphNode, id: string, kind: FacebookVideoKind): string {
  const permalink = absoluteFacebookUrl(text(node.permalink_url));
  if (permalink) return permalink;
  if (kind === 'reel') return `https://www.facebook.com/reel/${id}`;
  return `https://www.facebook.com/${id}`;
}

export function normalizeFacebookVideos(
  json: GraphResponse | null,
  kind: FacebookVideoKind = 'video',
): FacebookFeedVideo[] {
  const data = Array.isArray(json?.data) ? json.data : [];

  return data.flatMap((node) => {
    const id = text(node.id);
    if (!id) return [];
    const description = text(node.description);
    if (isTestContent(text(node.title), description)) return [];
    return [
      {
        id,
        title: text(node.title) || firstLine(description) || 'Vidéo Facebook',
        description: firstLine(description, 240),
        publishedAt: publishedDay(node),
        thumbnail: pickThumbnail(node),
        videoUrl: mediaUrl(node, id, kind),
        isLive: node.status === 'LIVE' || node.is_live_broadcast === true,
        kind,
      },
    ];
  });
}

function pickPhotoSize(images: GraphImage[] | undefined, minWidth: number): string {
  const usable = (images ?? []).filter(
    (item) => text(item.source) && Number(item.width) > 0,
  );
  if (usable.length === 0) return '';
  const sorted = [...usable].sort((a, b) => Number(a.width) - Number(b.width));
  const chosen = sorted.find((item) => Number(item.width) >= minWidth) ?? sorted[sorted.length - 1];
  return text(chosen?.source);
}

function photoCaption(node: GraphNode): string {
  const raw = text(node.name) || text(node.alt_text);
  if (/^(aucune description de photo disponible|no photo description available)\.?$/i.test(raw)) {
    return '';
  }
  return firstLine(raw, 90);
}

export function normalizeFacebookPhotos(json: GraphResponse | null): FacebookFeedPhoto[] {
  const data = Array.isArray(json?.data) ? json.data : [];

  return data.flatMap((node) => {
    const id = text(node.id);
    if (!id) return [];
    const caption = photoCaption(node);
    if (isTestContent(caption)) return [];
    const image = pickPhotoSize(node.images, 960);
    const thumbnail = pickPhotoSize(node.images, 480) || image || text(node.picture);
    if (!image && !thumbnail) return [];
    return [
      {
        id,
        caption,
        publishedAt: publishedDay(node),
        thumbnail,
        image: image || thumbnail,
        postUrl: absoluteFacebookUrl(text(node.link)) || `https://www.facebook.com/${id}`,
      },
    ];
  });
}

function truncateWords(value: string, max: number): string {
  if (value.length <= max) return value;
  const cut = value.slice(0, max);
  const at = cut.lastIndexOf(' ');
  return `${cut.slice(0, at > max * 0.6 ? at : max).trimEnd()}…`;
}

export function normalizeFacebookPosts(json: GraphResponse | null): FacebookFeedPost[] {
  const data = Array.isArray(json?.data) ? json.data : [];

  return data.flatMap((node) => {
    const id = text(node.id);
    const message = text(node.message).replace(/\s+/g, ' ');
    if (!id || !message || isTestContent(message)) return [];
    return [
      {
        id,
        message,
        excerpt: truncateWords(message, 220),
        image: text(node.full_picture),
        publishedAt: publishedDay(node),
        postUrl: absoluteFacebookUrl(text(node.permalink_url)) || `https://www.facebook.com/${id}`,
      },
    ];
  });
}

export function mergeFacebookVideos(
  ...lists: FacebookFeedVideo[][]
): FacebookFeedVideo[] {
  const byId = new Map<string, FacebookFeedVideo>();
  for (const list of lists) {
    for (const video of list) {
      if (!byId.has(video.id)) byId.set(video.id, video);
    }
  }
  return [...byId.values()].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}

async function graph(url: string, signal: AbortSignal): Promise<GraphResponse> {
  const response = await fetch(url, {
    headers: { accept: 'application/json' },
    signal,
  });
  const json = (await response.json().catch(() => null)) as GraphResponse | null;
  if (!response.ok || json?.error) {
    throw new Error(json?.error?.message || `Graph API indisponible (${response.status})`);
  }
  return json ?? { data: [] };
}

function endpoint(path: string, fields: string, limit: number, token: string, extra: Record<string, string> = {}): string {
  const url = new URL(`https://graph.facebook.com/${FACEBOOK_GRAPH_VERSION}/${path}`);
  url.searchParams.set('fields', fields);
  url.searchParams.set('limit', String(limit));
  for (const [key, value] of Object.entries(extra)) url.searchParams.set(key, value);
  url.searchParams.set('access_token', token);
  return url.toString();
}

export async function fetchFacebookFeed({
  token,
  pageId = FACEBOOK_PAGE_ID,
  videoLimit = 15,
  photoLimit = 30,
  postLimit = 8,
}: FacebookFeedOptions): Promise<FacebookFeed> {
  if (!token.trim()) {
    throw new Error('Flux Facebook non configuré : jeton de Page absent (FB_PAGE_TOKEN).');
  }

  const videoFields =
    'id,title,description,created_time,permalink_url,picture,thumbnails{uri,width,height,is_preferred}';
  const liveFields =
    'id,title,description,creation_time,permalink_url,picture,status,is_live_broadcast,thumbnails{uri,width,height,is_preferred}';
  const reelFields =
    'id,description,created_time,permalink_url,picture,thumbnails{uri,width,height,is_preferred}';
  const photoFields = 'id,name,alt_text,created_time,link,picture,images{source,width,height}';
  const postFields = 'id,message,created_time,permalink_url,full_picture';

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const [videos, live, reels, photos, posts] = await Promise.allSettled([
      graph(endpoint(`${pageId}/videos`, videoFields, videoLimit, token), controller.signal),
      graph(endpoint(`${pageId}/live_videos`, liveFields, 10, token), controller.signal),
      graph(endpoint(`${pageId}/video_reels`, reelFields, 10, token), controller.signal),
      graph(endpoint(`${pageId}/photos`, photoFields, photoLimit, token, { type: 'uploaded' }), controller.signal),
      graph(endpoint(`${pageId}/posts`, postFields, postLimit, token), controller.signal),
    ]);

    const results = [videos, live, reels, photos, posts];
    const errors = results
      .filter((result): result is PromiseRejectedResult => result.status === 'rejected')
      .map((result) =>
        result.reason instanceof Error ? result.reason.message : 'Flux Facebook indisponible.',
      );

    if (errors.length === results.length) {
      throw new Error(errors[0] || 'Flux Facebook indisponible.');
    }

    return {
      videos: mergeFacebookVideos(
        live.status === 'fulfilled' ? normalizeFacebookVideos(live.value, 'live') : [],
        reels.status === 'fulfilled' ? normalizeFacebookVideos(reels.value, 'reel') : [],
        videos.status === 'fulfilled' ? normalizeFacebookVideos(videos.value, 'video') : [],
      ),
      photos: photos.status === 'fulfilled' ? normalizeFacebookPhotos(photos.value) : [],
      posts: posts.status === 'fulfilled' ? normalizeFacebookPosts(posts.value) : [],
    };
  } finally {
    clearTimeout(timeout);
  }
}

import { useCallback, useEffect, useState } from 'react';

export interface FacebookVideo {
  id: string;
  title: string;
  description: string;
  publishedAt: string;
  thumbnail: string;
  videoUrl: string;
  isLive: boolean;
  kind: 'video' | 'reel' | 'live';
}

export interface FacebookPhoto {
  id: string;
  caption: string;
  publishedAt: string;
  thumbnail: string;
  image: string;
  postUrl: string;
}

export interface FacebookPost {
  id: string;
  message: string;
  excerpt: string;
  image: string;
  publishedAt: string;
  postUrl: string;
}

export interface FacebookFeedState {
  videos: FacebookVideo[];
  photos: FacebookPhoto[];
  posts: FacebookPost[];
  syncedAt: string | null;
  configured: boolean;
  source: string | null;
}

const MEMORY_TTL = 5 * 60 * 1000;

function createFeedLoader(endpoint: string, cacheKey: string) {
  const EMPTY: FacebookFeedState = {
    videos: [],
    photos: [],
    posts: [],
    syncedAt: null,
    configured: true,
    source: null,
  };

  let memory: { state: FacebookFeedState; at: number } | null = null;
  let inflight: Promise<FacebookFeedState> | null = null;

  function readStoredFeed(): FacebookFeedState | null {
    try {
      const raw = window.localStorage.getItem(cacheKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<FacebookFeedState>;
      if (!Array.isArray(parsed.videos) || !Array.isArray(parsed.photos)) return null;
      return { ...EMPTY, ...parsed, posts: Array.isArray(parsed.posts) ? parsed.posts : [] } as FacebookFeedState;
    } catch {
      return null;
    }
  }

  function writeStoredFeed(state: FacebookFeedState): void {
    try {
      window.localStorage.setItem(cacheKey, JSON.stringify(state));
    } catch {
      /* quota / navigation privée : le cache mémoire suffit */
    }
  }

  async function load(force = false): Promise<FacebookFeedState> {
    if (!force && memory && Date.now() - memory.at < MEMORY_TTL) return memory.state;
    if (inflight) return inflight;

    inflight = fetch(endpoint, { headers: { accept: 'application/json' } })
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as Partial<FacebookFeedState> & {
          error?: string;
        };
        const configured = data.configured !== false;
        if (!response.ok && configured) {
          throw new Error(data.error || 'Flux Facebook indisponible.');
        }
        const state: FacebookFeedState = {
          videos: configured && Array.isArray(data.videos) ? data.videos : [],
          photos: configured && Array.isArray(data.photos) ? data.photos : [],
          posts: configured && Array.isArray(data.posts) ? data.posts : [],
          syncedAt: data.syncedAt ?? null,
          configured,
          source: data.source ?? null,
        };
        memory = { state, at: Date.now() };
        writeStoredFeed(state);
        return state;
      })
      .finally(() => {
        inflight = null;
      });

    return inflight;
  }

  function useFeed() {
    const [state, setState] = useState<FacebookFeedState>(
      () => memory?.state ?? readStoredFeed() ?? EMPTY,
    );
    const [refreshing, setRefreshing] = useState(false);

    const refresh = useCallback(async () => {
      setRefreshing(true);
      try {
        const next = await load(true);
        setState(next);
        return next;
      } catch {
        return null;
      } finally {
        setRefreshing(false);
      }
    }, []);

    useEffect(() => {
      let cancelled = false;
      load()
        .then((next) => {
          if (!cancelled) setState(next);
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }, []);

    return { ...state, refreshing, refresh };
  }

  return { load, useFeed };
}

/* Les images Facebook passent par notre proxy : pas de requête directe vers
   fbcdn, pas de fuite de l'IP des visiteurs vers Meta, et cache mutualisé. */
export function facebookImage(url: string | null | undefined): string {
  if (!url) return '';
  try {
    const parsed = new URL(url, window.location.origin);
    if (!/(^|\.)fbcdn\.net$|(^|\.)fbsbx\.com$/i.test(parsed.hostname)) return url;
    return `/api/fb-image?url=${encodeURIComponent(parsed.toString())}`;
  } catch {
    return url;
  }
}

const churchFeed = createFeedLoader('/api/facebook-feed', 'lc-facebook-feed-v3');

export const loadFacebookFeed = churchFeed.load;
export const useFacebookFeed = churchFeed.useFeed;

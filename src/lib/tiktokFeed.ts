import { useEffect, useState } from 'react';

export interface TikTokVideo {
  id: string;
  title: string;
  description: string;
  publishedAt: string;
  duration: string;
  thumbnail: string;
  videoUrl: string;
}

export interface TikTokFeedState {
  videos: TikTokVideo[];
  syncedAt: string | null;
  configured: boolean;
  source: string | null;
}

const FEED_CACHE_KEY = 'lc-tiktok-feed-v1';
const MEMORY_TTL = 5 * 60 * 1000;

const EMPTY: TikTokFeedState = {
  videos: [],
  syncedAt: null,
  configured: true,
  source: null,
};

let memory: { state: TikTokFeedState; at: number } | null = null;
let inflight: Promise<TikTokFeedState> | null = null;

function readStoredFeed(): TikTokFeedState | null {
  try {
    const raw = window.localStorage.getItem(FEED_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TikTokFeedState>;
    if (!Array.isArray(parsed.videos)) return null;
    return { ...EMPTY, ...parsed } as TikTokFeedState;
  } catch {
    return null;
  }
}

function writeStoredFeed(state: TikTokFeedState): void {
  try {
    window.localStorage.setItem(FEED_CACHE_KEY, JSON.stringify(state));
  } catch {
    /* quota / navigation privée : le cache mémoire suffit */
  }
}

async function loadTikTokFeed(force = false): Promise<TikTokFeedState> {
  if (!force && memory && Date.now() - memory.at < MEMORY_TTL) return memory.state;
  if (inflight) return inflight;

  inflight = fetch('/api/tiktok-feed', { headers: { accept: 'application/json' } })
    .then(async (response) => {
      const data = (await response.json().catch(() => ({}))) as Partial<TikTokFeedState> & {
        error?: string;
      };
      const configured = data.configured !== false;
      if (!response.ok && configured) {
        throw new Error(data.error || 'Flux TikTok indisponible.');
      }
      const state: TikTokFeedState = {
        videos: configured && Array.isArray(data.videos) ? data.videos : [],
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

export function useTikTokFeed() {
  const [state, setState] = useState<TikTokFeedState>(
    () => memory?.state ?? readStoredFeed() ?? EMPTY,
  );

  useEffect(() => {
    let cancelled = false;
    loadTikTokFeed()
      .then((next) => {
        if (!cancelled) setState(next);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}

import { useEffect, useState } from 'react';

interface LiveStatus {
  youtube: boolean;
  facebook: boolean;
  loading: boolean;
}

/**
 * Détecte le direct YouTube / Facebook via notre handler /api/live-status.
 *
 * Aucun jeton de Page ni clé API n'est exposé au navigateur : tout est
 * vérifié côté serveur (Cloudflare Pages Functions), puis mis en cache.
 */
export function useLiveStatus(): LiveStatus {
  const [status, setStatus] = useState<LiveStatus>({ youtube: false, facebook: false, loading: true });

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function check() {
      try {
        const response = await fetch('/api/live-status', {
          signal: controller.signal,
          headers: { accept: 'application/json' },
        });
        if (!response.ok) throw new Error('Statut indisponible.');
        const data = (await response.json()) as { youtube?: boolean; facebook?: boolean };
        if (!cancelled) {
          setStatus({
            youtube: data.youtube === true,
            facebook: data.facebook === true,
            loading: false,
          });
        }
      } catch {
        if (!cancelled) setStatus({ youtube: false, facebook: false, loading: false });
      }
    }

    check();
    const interval = setInterval(check, 120_000);

    return () => {
      cancelled = true;
      controller.abort();
      clearInterval(interval);
    };
  }, []);

  return status;
}

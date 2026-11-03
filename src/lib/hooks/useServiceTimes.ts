import { useEffect, useState } from 'react';
import { db } from '../supabase';
import {
  SERVICE_TIMES,
  SERVICE_TIMES_SETTING_KEY,
  parseServiceTimes,
  type ServiceTime,
} from '../services';

/* Le programme hebdomadaire est lu une seule fois pour toutes les sections
   de la page : sans ce cache, l'accueil déclenchait un appel par composant. */
let cache: ServiceTime[] | null = null;
let pending: Promise<ServiceTime[]> | null = null;

function loadOnce(): Promise<ServiceTime[]> {
  if (cache) return Promise.resolve(cache);
  if (!pending) {
    pending = db
      .getSettings()
      .then((settings) => {
        const row = settings.find((s) => s.key === SERVICE_TIMES_SETTING_KEY);
        cache = parseServiceTimes(row?.value);
        return cache;
      })
      .catch(() => [...SERVICE_TIMES])
      .finally(() => {
        pending = null;
      });
  }
  return pending;
}

/** Programme hebdomadaire piloté depuis le back-office, repli sur la source unique. */
export function useServiceTimes(): ServiceTime[] {
  const [times, setTimes] = useState<ServiceTime[]>(cache ?? [...SERVICE_TIMES]);

  useEffect(() => {
    let cancelled = false;
    loadOnce().then((value) => {
      if (!cancelled) setTimes(value);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return times;
}

/** À appeler après un enregistrement au back-office pour recharger les pages. */
export function invalidateServiceTimes(): void {
  cache = null;
  pending = null;
}

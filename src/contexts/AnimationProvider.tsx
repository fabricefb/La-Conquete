import { useEffect } from 'react';
import { supabase } from '../lib/supabase';

/**
 * Applique sur le site public les réglages enregistrés dans
 * site_settings.animation_settings (onglet Animations du back-office).
 * Passe par la façade `supabase` pour fonctionner aussi en mode local.
 */
export function applyAnimationSettings(s: Record<string, unknown>) {
  const root = document.documentElement;

  if (typeof s.revealDuration === 'number') root.style.setProperty('--anim-reveal-duration', `${s.revealDuration}s`);
  if (typeof s.hoverDuration === 'number') root.style.setProperty('--anim-hover-duration', `${s.hoverDuration}s`);
  if (typeof s.pageTransition === 'number') root.style.setProperty('--anim-page-duration', `${s.pageTransition}s`);
  if (typeof s.marqueeDuration === 'number') root.style.setProperty('--anim-marquee-duration', `${s.marqueeDuration}s`);
  if (typeof s.revealEasing === 'string' && s.revealEasing) root.style.setProperty('--anim-reveal-ease', s.revealEasing);
  if (typeof s.hoverEasing === 'string' && s.hoverEasing) root.style.setProperty('--anim-hover-ease', s.hoverEasing);

  root.classList.toggle('anim-no-reveal', s.scrollReveal === false);
  root.classList.toggle('anim-no-hover', s.hoverEffects === false);
}

export function AnimationProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const { data } = await supabase
          .from('site_settings')
          .select('value')
          .eq('key', 'animation_settings')
          .maybeSingle();

        if (cancelled || !data?.value) return;

        const parsed = typeof data.value === 'string'
          ? JSON.parse(data.value)
          : data.value;

        if (cancelled || !parsed) return;
        applyAnimationSettings(parsed as Record<string, unknown>);
      } catch {
        // Le site reste utilisable avec les valeurs par défaut.
      }
    }

    void load();
    return () => { cancelled = true; };
  }, []);

  return <>{children}</>;
}

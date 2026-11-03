import { useEffect, useState } from 'react';
import { ArrowRight, CalendarDays } from '../lib/icons';
import { SiteHeader } from '../components/SiteHeader';
import { SiteFooter } from '../components/SiteFooter';
import { MobileNav } from '../components/MobileNav';
import { VerseQuote } from '../components/VerseDayCard';
import { db, buildSettingsMap, isSupabaseConfigured } from '../lib/supabase';
import {
  parseVerseConfig, VERSE_DAY_SETTING_KEY,
  DEFAULT_VERSE_CONFIG, type VerseDayConfig,
} from '../lib/verseDay';
import type { Page } from '../lib/navigation';

/* Page d'atterrissage du lien partagé sur les statuts/récits :
   le verset du jour en plein écran + un chemin clair vers le site. */
export function VerseDayPage({ onNavigate }: { onNavigate: (page: Page) => void }) {
  const [config, setConfig] = useState<VerseDayConfig>(DEFAULT_VERSE_CONFIG);

  useEffect(() => {
    let cancelled = false;
    if (!isSupabaseConfigured) return;
    db.getSettings()
      .then((settings) => {
        if (cancelled) return;
        const map = buildSettingsMap(settings);
        setConfig(parseVerseConfig(map[VERSE_DAY_SETTING_KEY]));
      })
      .catch(() => { /* défauts */ });
    return () => { cancelled = true; };
  }, []);

  return (
    <>
      <SiteHeader onNavigate={onNavigate} />
      <MobileNav onNavigate={onNavigate} active="verset" />
      <div className="min-h-screen bg-bg">
        <section className="mx-auto max-w-2xl px-4 py-14 sm:py-20">
          <div className="text-center">
            <p className="section-label">Verset du jour</p>
            <h1 className="section-title mt-3">Médite ce verset</h1>
            <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-muted">
              Un verset biblique est proposé chaque jour par l’Église Évangélique
              La Conquête. Reviens demain pour le suivant.
            </p>
          </div>

          <div className="mt-10">
            <VerseQuote config={config} />
          </div>

          <div className="mt-12 flex flex-col items-center gap-3">
            <p className="text-center text-xs uppercase tracking-[0.22em] text-muted">
              Tu as cliqué depuis un statut ? Bienvenue.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('activities')}
                className="btn-primary inline-flex items-center gap-2 px-6 py-3 text-xs font-semibold uppercase tracking-[0.14em]"
              >
                <CalendarDays className="h-4 w-4" />
                Consulter nos activités
              </button>
              <button
                type="button"
                onClick={() => onNavigate('home')}
                className="btn-ghost inline-flex items-center gap-2 px-6 py-3 text-xs font-semibold uppercase tracking-[0.14em]"
              >
                Visiter le site
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </section>
      </div>
      <div className="footer-spacer" />
      <SiteFooter onNavigate={onNavigate} />
    </>
  );
}

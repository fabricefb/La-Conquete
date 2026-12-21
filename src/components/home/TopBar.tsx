import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { CHURCH } from '../../lib/church';
import { useServiceTimes } from '../../lib/hooks/useServiceTimes';
import { Phone, Mail } from '../../lib/icons';

/* ═══════════════════════════════════════════════════════════════════
   TOPBAR — Bande passante après le Hero
   - Marquee alimenté par les communiqués (Supabase)
   - Compte à rebours vers le prochain live (admin-programmable)
   - Visible sur mobile ET desktop
   - Plus fixe en haut — coule naturellement après le Hero
   ═══════════════════════════════════════════════════════════════════ */

/* ------------------------------------------------------------------ */
/*  Live window helper                                                 */
/*  off       → aucun direct programmé (ou direct terminé)             */
/*  upcoming  → compte à rebours avant le culte                        */
/*  live      → fenêtre de diffusion : bouton EN DIRECT                */
/* ------------------------------------------------------------------ */
const LIVE_FALLBACK_HOURS = 4;

function useLiveStatus(startDate: string | null, endDate: string | null, label: string) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!startDate) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [startDate]);

  const start = startDate ? new Date(startDate).getTime() : NaN;
  if (!Number.isFinite(start)) {
    return { phase: 'off' as const, label, days: 0, hours: 0, mins: 0, secs: 0 };
  }

  const configuredEnd = endDate ? new Date(endDate).getTime() : NaN;
  const end = Number.isFinite(configuredEnd) && configuredEnd > start
    ? configuredEnd
    : start + LIVE_FALLBACK_HOURS * 3600000;

  if (now >= end) {
    return { phase: 'off' as const, label, days: 0, hours: 0, mins: 0, secs: 0 };
  }

  if (now >= start) {
    return { phase: 'live' as const, label, days: 0, hours: 0, mins: 0, secs: 0 };
  }

  const diff = start - now;
  return {
    phase: 'upcoming' as const,
    label,
    days: Math.floor(diff / 86400000),
    hours: Math.floor((diff % 86400000) / 3600000),
    mins: Math.floor((diff % 3600000) / 60000),
    secs: Math.floor((diff % 60000) / 1000),
  };
}

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */
interface TopBarProps {
  onNavigate?: (page: string) => void;
  onLiveClick?: () => void;
  phone?: string;
  email?: string;
  marqueeOverride?: string;
  textColor?: string;
  bgColor?: string;
}

const UPCOMING_ANNOUNCEMENTS: string[] = [];
if (Date.now() < new Date('2026-12-01T00:00:00+02:00').getTime()) {
  UPCOMING_ANNOUNCEMENTS.push(
    "Marathon de prière — du 1er au 30 novembre 2026 · thème : « La mission de l'Église locale face au monde moderne »",
  );
}

export function TopBar({ onLiveClick, phone, email, marqueeOverride, textColor, bgColor }: TopBarProps) {
  const serviceTimes = useServiceTimes();
  const [communiques, setCommuniques] = useState<string[]>([]);
  const [liveTargetDate, setLiveTargetDate] = useState<string | null>(null);
  const [liveEndDate, setLiveEndDate] = useState<string | null>(null);
  const [liveLabel, setLiveLabel] = useState('Prochain direct');
  const live = useLiveStatus(liveTargetDate, liveEndDate, liveLabel);

  /* ── Fetch communiqués & live window (refreshed every minute) ── */
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | undefined;

    async function load() {
      try {
        // Communiqués publics retenus pour la bande passante
        const { data: commData } = await supabase
          .from('communications')
          .select('title,marquee_text')
          .eq('status', 'published')
          .eq('is_active', true)
          .eq('show_in_marquee', true)
          .in('audience', ['public', 'both'])
          .order('published_at', { ascending: false })
          .limit(10);

        if (!cancelled && commData && commData.length > 0) {
          setCommuniques(commData.map((c: any) => (c.marquee_text || c.title)));
        }

        // Fetch the live window from site_settings
        const { data: liveRows } = await supabase
          .from('site_settings')
          .select('key, value')
          .in('key', ['next_live_datetime', 'live_end_datetime', 'next_live_label']);

        if (cancelled) return;

        if (liveRows) {
          const map: Record<string, string> = {};
          for (const row of liveRows) map[row.key] = row.value;
          setLiveTargetDate(map['next_live_datetime'] || null);
          setLiveEndDate(map['live_end_datetime'] || null);
          setLiveLabel(map['next_live_label'] || 'Prochain direct');
        }

        // Keep open pages in sync when the admin starts or stops the live
        if (!timer) timer = setInterval(() => { void load(); }, 60000);
      } catch {
        // Keep defaults
      }
    }

    void load();
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, []);

  /* ── Build marquee items (duplicate for seamless loop) ── */
  // If admin set a custom marquee text, use it; otherwise communiqués + horaires
  const scheduleItems = serviceTimes.map(
    (s) => `${s.service} — ${s.day}, ${s.time.replace(' – ', ' à ')}`,
  );
  const defaultAnnouncements = [
    ...UPCOMING_ANNOUNCEMENTS,
    `Bienvenue à l'Église Évangélique La Conquête — ${CHURCH.address.city}, ${CHURCH.address.country}`,
    ...scheduleItems,
  ];
  const announcements = communiques.length > 0
    ? [...UPCOMING_ANNOUNCEMENTS, ...communiques, ...scheduleItems]
    : defaultAnnouncements;
  const customItems = marqueeOverride
    ? marqueeOverride.split('|').map(s => s.trim()).filter(Boolean)
    : [];
  const marqueeItems = customItems.length > 0
    ? [...customItems, ...customItems]
    : [...announcements, ...announcements];

  return (
    <div
      className="relative w-full overflow-hidden"
      style={{
        backgroundColor: bgColor || 'rgb(var(--brand-red-rgb))',
        color: textColor || undefined,
      }}
      role="banner"
      aria-label="Bande d'informations"
    >
      {/* ---- Main content row ---- */}
      <div className="flex items-center justify-between px-3 md:px-6 py-2.5">
        {/* ---- Left: live window (countdown → EN DIRECT) ---- */}
        <div className="flex items-center gap-2 shrink-0">
          {live.phase === 'upcoming' && (
            <>
              <span className="live-dot" aria-hidden="true" />
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] md:text-xs font-bold uppercase tracking-wider text-white hidden sm:inline">
                  {live.label}
                </span>
                <div className="flex items-center gap-0.5 font-mono text-[10px] md:text-xs font-bold text-white">
                  {live.days > 0 && (
                    <span className="border border-white/25 px-1.5 py-0.5">{live.days}j</span>
                  )}
                  <span className="border border-white/25 px-1.5 py-0.5">
                    {String(live.hours).padStart(2, '0')}h
                  </span>
                  <span className="border border-white/25 px-1.5 py-0.5">
                    {String(live.mins).padStart(2, '0')}m
                  </span>
                  <span className="border border-white/25 px-1.5 py-0.5">
                    {String(live.secs).padStart(2, '0')}s
                  </span>
                </div>
              </div>
            </>
          )}
          {live.phase === 'live' && (
            <>
              <span className="live-dot" aria-hidden="true" />
              <button
                type="button"
                onClick={onLiveClick}
                className="flex cursor-pointer items-center gap-2 transition-opacity hover:opacity-80"
                aria-label={`Suivre le direct — ${live.label}`}
              >
                <span className="hidden text-[11px] font-medium text-white/75 md:inline">
                  {live.label}
                </span>
                <span className="text-[10px] md:text-xs font-bold uppercase tracking-wider text-white animate-pulse">
                  EN DIRECT
                </span>
                <span className="hidden border border-white/30 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white sm:inline">
                  Regarder
                </span>
              </button>
            </>
          )}
        </div>

        {/* ---- Center: Scrolling Marquee (hidden on very small, shown on sm+) ---- */}
        <div
          className="hidden sm:flex flex-1 mx-4 md:mx-8 overflow-hidden scrollbar-hide"
          aria-live="polite"
          aria-label="Communiqués de l'église"
        >
          <div key={marqueeOverride || 'communiques'} className="animate-marquee flex whitespace-nowrap">
            {marqueeItems.map((text, i) => (
              <span key={i} className="mx-6 md:mx-8 text-white text-[11px] md:text-xs font-medium">
                {text}
              </span>
            ))}
          </div>
        </div>

        {/* ---- Right: Phone + Email ---- */}
        <div className="flex items-center gap-2 md:gap-3 shrink-0">
          <a
            href={phone ? `tel:${phone.replace(/\s/g, '')}` : CHURCH.phone.href}
            className="hidden md:flex items-center gap-1 text-white hover:underline transition-colors text-[11px]"
          >
            <Phone size={11} aria-hidden="true" />
            <span className="whitespace-nowrap">{phone || CHURCH.phone.display}</span>
          </a>

          <a
            href={`mailto:${email || CHURCH.email}`}
            className="hidden lg:flex items-center gap-1 text-white hover:underline transition-colors text-[11px]"
          >
            <Mail size={11} aria-hidden="true" />
            <span className="whitespace-nowrap">{email || CHURCH.email}</span>
          </a>
        </div>
      </div>

      {/* ---- Mobile-only: Show announcements as a single line below ---- */}
      <div className="sm:hidden overflow-hidden border-t border-white/20">
        <div key={marqueeOverride || 'communiques'} className="animate-marquee flex whitespace-nowrap py-1.5">
          {marqueeItems.map((text, i) => (
            <span key={i} className="mx-6 text-white text-[11px] font-medium">
              {text}
            </span>
          ))}
        </div>
      </div>

      {/* ---- Bottom shimmer line ---- */}
      <div className="shimmer-line absolute bottom-0 left-0 h-px w-full" aria-hidden="true" />
    </div>
  );
}
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Quote, User } from '../lib/icons';

export interface YouthTestimonial {
  quote: string;
  name: string;
  role: string;
  photo: string;
}

interface YouthTestimonialsProps {
  label: string;
  title: string;
  intro: string;
  items: YouthTestimonial[];
  emptyText: string;
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Petit carrousel de témoignages de la jeunesse, alimenté par le back-office.
 * Avance seule toutes les 7 secondes, se met en pause au survol et au focus.
 */
export function YouthTestimonials({ label, title, intro, items, emptyText }: YouthTestimonialsProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const touchStartX = useRef<number | null>(null);

  const count = items.length;

  const goTo = useCallback(
    (index: number) => {
      if (count === 0) return;
      setCurrentIndex((index + count) % count);
    },
    [count],
  );

  useEffect(() => {
    if (currentIndex > count - 1) setCurrentIndex(Math.max(0, count - 1));
  }, [currentIndex, count]);

  useEffect(() => {
    if (count <= 1 || paused || prefersReducedMotion()) return;
    const timer = window.setInterval(() => {
      setCurrentIndex((index) => (index + 1) % count);
    }, 7000);
    return () => window.clearInterval(timer);
  }, [count, paused]);

  const current = items[currentIndex];

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      goTo(currentIndex - 1);
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      goTo(currentIndex + 1);
    }
  };

  const handleTouchStart = (event: React.TouchEvent) => {
    touchStartX.current = event.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (event: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const delta = (event.changedTouches[0]?.clientX ?? touchStartX.current) - touchStartX.current;
    if (Math.abs(delta) > 48) goTo(delta < 0 ? currentIndex + 1 : currentIndex - 1);
    touchStartX.current = null;
  };

  return (
    <section className="px-4 py-16 md:py-24" aria-label="Témoignages de la jeunesse">
      <div className="mx-auto max-w-6xl">
        <div className="reveal max-w-2xl">
          <p className="section-label">{label}</p>
          <h2 className="section-title mt-4">{title}</h2>
          <div className="rule-accent mt-6" />
          {intro ? (
            <p className="mt-4 text-sm leading-relaxed text-muted sm:text-base">{intro}</p>
          ) : null}
        </div>

        {!current ? (
          <div className="panel mt-10 p-6 md:p-8">
            <span className="inline-flex h-11 w-11 items-center justify-center border border-line text-evangile-600">
              <Quote className="h-5 w-5" />
            </span>
            <p className="mt-5 max-w-2xl text-sm leading-relaxed text-muted">{emptyText}</p>
          </div>
        ) : (
          <div
            className="panel relative mt-10 overflow-hidden"
            role="region"
            aria-roledescription="carrousel"
            aria-label="Témoignages de la jeunesse"
            tabIndex={0}
            onKeyDown={handleKeyDown}
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
            onFocus={() => setPaused(true)}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPaused(false);
            }}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
          >
            <span className="rule-accent absolute left-0 top-0 w-24" />

            <div className="p-7 sm:p-10">
              <div key={currentIndex} className="verse-enter" aria-live="polite">
                <Quote className="h-7 w-7 text-evangile-600/40" aria-hidden="true" />
                <blockquote className="verse-quote mt-4 max-w-3xl text-[clamp(1.15rem,2.2vw,1.7rem)] leading-[1.45] text-cream">
                  &ldquo;{current.quote}&rdquo;
                </blockquote>

                <div className="mt-7 flex flex-wrap items-center gap-4 border-t border-line pt-6">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden border border-line bg-bg font-hero text-base text-evangile-600">
                    {current.photo ? (
                      <img
                        src={current.photo}
                        alt=""
                        width={44}
                        height={44}
                        loading="lazy"
                        decoding="async"
                        className="photo-claro h-full w-full object-cover object-top"
                      />
                    ) : current.name ? (
                      initials(current.name)
                    ) : (
                      <User className="h-4 w-4" />
                    )}
                  </div>
                  <div>
                    <p className="person-name">{current.name || 'Jeune de la Génération Espoir'}</p>
                    {current.role ? <p className="person-role mt-1">{current.role}</p> : null}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-line px-7 py-4 sm:px-10">
              <div className="flex items-center gap-4">
                <button
                  type="button"
                  onClick={() => goTo(currentIndex - 1)}
                  disabled={count <= 1}
                  className="flex h-9 w-9 items-center justify-center border border-line text-muted transition-colors hover:border-evangile-600 hover:text-evangile-600 disabled:opacity-40 focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-evangile-600"
                  aria-label="Témoignage précédent"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>

                <div className="flex items-center gap-2">
                  {items.map((item, index) => (
                    <button
                      key={`${item.name}-${index}`}
                      type="button"
                      aria-current={index === currentIndex ? 'true' : undefined}
                      aria-label={`Témoignage ${index + 1}`}
                      onClick={() => goTo(index)}
                      className={`h-0.5 transition-all duration-300 ${
                        index === currentIndex ? 'w-8 bg-evangile-600' : 'w-5 bg-line hover:bg-muted'
                      }`}
                    />
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => goTo(currentIndex + 1)}
                  disabled={count <= 1}
                  className="flex h-9 w-9 items-center justify-center border border-line text-muted transition-colors hover:border-evangile-600 hover:text-evangile-600 disabled:opacity-40 focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-evangile-600"
                  aria-label="Témoignage suivant"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
                {String(currentIndex + 1).padStart(2, '0')} / {String(count).padStart(2, '0')}
              </span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

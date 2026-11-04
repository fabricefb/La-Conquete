import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { ArrowRight } from 'lucide-react';
import { imageSrcSet } from '../lib/images';
import type { HeroSlide } from '../lib/heroSlides';

/* ═══════════════════════════════════════════════════════════════════
   HÉRO — diaporama plein écran
   ───────────────────────────────────────────────────────────────────
   Chaque diapositive glisse horizontalement et arrive avec sa propre
   parallaxe : la photo se déplace moins vite que le texte, ce qui donne
   de la profondeur au passage. On l'utilise au doigt (glissement), à la
   souris, au clavier ou avec les flèches.

   La diapositive est large de tout l'écran mais la section n'a pas de
   hauteur fixe : elle grandit si le texte est long, ce qui évite les
   coupures sur téléphone. La barre de navigation mobile est contournée
   par un rembourrage bas dédié.
   ═══════════════════════════════════════════════════════════════════ */

interface HeroSliderProps {
  slides: HeroSlide[];
  onNavigate: (page: string) => void;
  watermark?: string;
  autoPlayMs?: number;
  ariaLabel?: string;
  renderExtra?: (index: number) => ReactNode;
  className?: string;
}

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => setReduced(query.matches);
    apply();
    query.addEventListener?.('change', apply);
    return () => query.removeEventListener?.('change', apply);
  }, []);

  return reduced;
}

const formatCounter = (value: number) => String(value).padStart(2, '0');

export function HeroSlider({
  slides,
  onNavigate,
  watermark = '',
  autoPlayMs = 8000,
  ariaLabel = 'À la une',
  renderExtra,
  className = '',
}: HeroSliderProps) {
  const count = slides.length;
  const [index, setIndex] = useState(0);
  const [drag, setDrag] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [hoverPaused, setHoverPaused] = useState(false);
  const [documentHidden, setDocumentHidden] = useState(false);
  const reduced = usePrefersReducedMotion();

  const rootRef = useRef<HTMLElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const widthRef = useRef(1);
  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const pointerActiveRef = useRef(false);
  const movedRef = useRef(false);
  const suppressClickRef = useRef(false);

  const safeIndex = count > 0 ? ((index % count) + count) % count : 0;

  const goTo = useCallback(
    (next: number) => {
      if (count <= 0) return;
      setIndex(((next % count) + count) % count);
    },
    [count],
  );

  const goNext = useCallback(() => goTo(safeIndex + 1), [goTo, safeIndex]);
  const goPrev = useCallback(() => goTo(safeIndex - 1), [goTo, safeIndex]);

  /* Autoplay : s'arrête au survol, au focus clavier, pendant un glissement,
     quand l'onglet est en arrière-plan, et si l'utilisateur préfère moins
     d'animations. */
  const paused = hoverPaused || dragging || documentHidden || reduced;

  useEffect(() => {
    if (count <= 1 || autoPlayMs <= 0 || paused) return;
    const timer = window.setInterval(() => {
      setIndex((current) => (current + 1) % count);
    }, autoPlayMs);
    return () => window.clearInterval(timer);
  }, [count, autoPlayMs, paused, safeIndex]);

  useEffect(() => {
    const onVisibility = () => setDocumentHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    if (safeIndex > count - 1) setIndex(0);
  }, [count, safeIndex]);

  const onPointerDown = useCallback((event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('button, a, video, input, select, textarea')) return;

    pointerActiveRef.current = true;
    movedRef.current = false;
    startXRef.current = event.clientX;
    startYRef.current = event.clientY;
    widthRef.current = rootRef.current?.clientWidth || 1;
    event.currentTarget.setPointerCapture(event.pointerId);
  }, []);

  const onPointerMove = useCallback((event: PointerEvent<HTMLDivElement>) => {
    if (!pointerActiveRef.current) return;
    const dx = event.clientX - startXRef.current;
    const dy = event.clientY - startYRef.current;

    if (!movedRef.current) {
      if (Math.abs(dx) < 7 || Math.abs(dx) < Math.abs(dy)) return;
      movedRef.current = true;
      setDragging(true);
    }

    setDrag(dx);
  }, []);

  const finishDrag = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (!pointerActiveRef.current) return;
      pointerActiveRef.current = false;

      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }

      const dx = event.clientX - startXRef.current;
      const threshold = Math.min(96, widthRef.current * 0.16);
      const wasMoved = movedRef.current;

      setDragging(false);
      setDrag(0);
      movedRef.current = false;

      if (!wasMoved) return;

      /* Le navigateur émet un clic après le relâchement : on l'étouffe pour
         qu'un glissement terminé sur un bouton ne déclenche pas la page. */
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 150);

      if (dx <= -threshold) goNext();
      else if (dx >= threshold) goPrev();
    },
    [goNext, goPrev],
  );

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        goNext();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        goPrev();
      } else if (event.key === 'Home') {
        event.preventDefault();
        goTo(0);
      } else if (event.key === 'End') {
        event.preventDefault();
        goTo(count - 1);
      }
    },
    [count, goNext, goPrev, goTo],
  );

  const progress = useMemo(() => {
    if (count <= 1) return 0;
    const width = widthRef.current || 1;
    let value = safeIndex - drag / width;
    if (value < 0) value /= 3;
    if (value > count - 1) value = count - 1 + (value - (count - 1)) / 3;
    return Math.max(-0.35, Math.min(count - 1 + 0.35, value));
  }, [count, drag, safeIndex]);

  if (count === 0) return null;

  return (
    <section
      ref={rootRef}
      className={`hero-slider relative isolate w-full overflow-hidden bg-[#060d1d] ${className}`}
      style={{ color: '#FAF8F2' }}
      aria-roledescription="carrousel"
      aria-label={ariaLabel}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onMouseEnter={() => setHoverPaused(true)}
      onMouseLeave={() => setHoverPaused(false)}
      onFocusCapture={() => setHoverPaused(true)}
      onBlurCapture={() => setHoverPaused(false)}
    >
      <div
        ref={trackRef}
        className={`hero-slider-track relative flex w-full ${dragging ? 'is-dragging' : ''}`}
        style={{
          transform: `translate3d(${-progress * 100}%, 0, 0)`,
          transition: dragging
            ? 'none'
            : reduced
              ? 'none'
              : 'transform 900ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onClickCapture={(event) => {
          if (suppressClickRef.current) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
      >
        {slides.map((slide, i) => {
          const isActive = i === safeIndex;
          const offset = i - progress;
          const bgShift = reduced ? 0 : Math.max(-14, Math.min(14, offset * -6));
          const contentShift = reduced ? 0 : Math.max(-40, Math.min(40, offset * 18));

          return (
            <article
              key={slide.id}
              className={`hero-slide relative flex w-full shrink-0 items-end ${isActive ? 'is-active' : ''}`}              role="group"
              aria-roledescription="diapositive"
              aria-label={`${i + 1} sur ${count}`}
              aria-hidden={!isActive}
              style={{ opacity: 1 - Math.min(0.35, Math.abs(offset) * 0.16) }}
            >
              {/* ── Photo / vidéo : enveloppe parallaxe + zoom lent interne ── */}
              <div className="absolute inset-0 overflow-hidden">
                <div
                  className="absolute inset-[-12%] will-change-transform"
                  style={{
                    transform: `translate3d(${bgShift}%, 0, 0) scale(1.06)`,
                    transition: dragging ? 'none' : 'transform 900ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                >
                  {slide.image ? (
                    <img
                      src={slide.image}
                      srcSet={imageSrcSet(slide.image)}
                      sizes="100vw"
                      alt=""
                      aria-hidden="true"
                      {...{ fetchpriority: i === 0 ? 'high' : 'low' }}
                      loading={i <= 1 ? 'eager' : 'lazy'}
                      decoding="async"
                      className="photo-claro-strong hero-slide-zoom h-full w-full object-cover object-center"
                    />
                  ) : (
                    <div className="h-full w-full bg-radial-primary" />
                  )}
                  {isActive && slide.video && (
                    <video
                      key={slide.video}
                      src={slide.video}
                      poster={slide.image || undefined}
                      autoPlay={!reduced}
                      muted
                      loop
                      playsInline
                      preload="metadata"
                      aria-hidden="true"
                      className="absolute inset-0 h-full w-full object-cover"
                      onError={(event) => {
                        event.currentTarget.style.display = 'none';
                      }}
                    />
                  )}
                </div>
              </div>

              <div className="hero-scrim absolute inset-0" />
              <div className="grid-lines pointer-events-none absolute inset-0" />

              {/* ── Contenu, aligné en bas à gauche ── */}
              <div className="relative z-10 w-full pb-[calc(7rem+env(safe-area-inset-bottom))] pt-28 sm:pb-20 sm:pt-32 lg:pb-24">
                <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
                  <div
                    className="max-w-3xl"
                    style={{
                      transform: `translate3d(${contentShift}px, 0, 0)`,
                      transition: dragging ? 'none' : 'transform 900ms cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                  >
                    {slide.eyebrow && (
                      <div className="hero-in hero-in-1 flex items-center gap-3 sm:gap-4">
                        <span className="rule-accent w-8 shrink-0 sm:w-16" />
                        <p className="section-eyebrow text-[10px] leading-snug sm:text-[11px]">
                          {slide.eyebrow}
                        </p>
                      </div>
                    )}

                    {(slide.titleLine1 || slide.titleLine2) && (
                      <h1 className="hero-in hero-in-2 hero-display-title mt-4 sm:mt-5">
                        {slide.titleLine1 && <span className="block">{slide.titleLine1}</span>}
                        {slide.titleLine2 && <span className="block">{slide.titleLine2}</span>}
                      </h1>
                    )}

                    {slide.text && (
                      <p className="hero-in hero-in-3 mt-4 max-w-xl text-[14px] leading-relaxed text-cream/80 sm:mt-5 sm:text-[15px]">
                        {slide.text}
                      </p>
                    )}

                    {slide.verse && (
                      <div
                        className="hero-in hero-in-4 mt-5 max-w-xl border-l-2 pl-4 sm:mt-6 sm:pl-5"
                        style={{ borderColor: 'rgb(var(--brand-red-rgb))' }}
                      >
                        <blockquote className="verse-quote text-[0.95rem] sm:text-[1.0625rem]">
                          {slide.verse}
                        </blockquote>
                      </div>
                    )}

                    {isActive && renderExtra ? (
                      <div className="hero-in hero-in-4 mt-6">{renderExtra(i)}</div>
                    ) : null}

                    {(slide.cta || slide.cta2) && (
                      <div className="hero-in hero-in-5 mt-6 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
                        {slide.cta && (
                          <button
                            type="button"
                            tabIndex={isActive ? 0 : -1}
                            onClick={() => onNavigate(slide.ctaLink)}
                            className="btn-primary w-full px-6 py-3 text-[12.5px] sm:w-auto"
                          >
                            {slide.cta}
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                        {slide.cta2 && (
                          <button
                            type="button"
                            tabIndex={isActive ? 0 : -1}
                            onClick={() => onNavigate(slide.cta2Link)}
                            className="btn-ghost w-full px-6 py-3 text-[12.5px] sm:w-auto"
                          >
                            {slide.cta2}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {/* Signature du fond — le mot géant en filigrane, hors cadre. */}
      {watermark && (
        <span className="watermark pointer-events-none absolute -right-8 top-1/2 z-[2] hidden -translate-y-1/2 text-[22vw] leading-none lg:block">
          {watermark}
        </span>
      )}

      {/* Rotation automatique : le changement est annoncé aux lecteurs d’écran
          sans afficher de compteur ni de flèches sur le visuel. */}
      <p className="sr-only" aria-live="polite">
        Diapositive {formatCounter(safeIndex + 1)} sur {formatCounter(count)}
      </p>

      {/* Filet de progression de la lecture automatique, au bas du héro. */}
      {count > 1 && !reduced && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[2px] bg-cream/10">
          <span
            key={`${safeIndex}-${paused}`}
            className="hero-progress-bar block h-full bg-evangile-600"
            style={{ animationDuration: `${autoPlayMs}ms`, animationPlayState: paused ? 'paused' : 'running' }}
          />
        </div>
      )}

      {/* Indice de défilement discret */}
      <span className="pointer-events-none absolute bottom-24 left-1/2 z-10 hidden -translate-x-1/2 sm:block">
        <span className="hero-scroll-hint block h-8 w-px bg-cream/30" />
      </span>
    </section>
  );
}

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ImagePlus,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Video,
} from 'lucide-react';
import { buildContentMap, supabase } from '../../lib/supabase';
import { useToast } from '../../contexts/ToastContext';
import {
  HERO_SLIDES_MAX,
  HERO_SLIDE_DB_KEYS,
  MARATHON_HERO_VIDEO,
  activitiesHeroDefaults,
  buildHeroSlides,
  homeHeroDefaults,
  withMarathonExample,
  type HeroSlide,
  type HeroSlideContent,
  type HeroSlideKey,
} from '../../lib/heroSlides';
import ImageUpload from './ImageUpload';
import VideoUpload from './VideoUpload';
import type { PageContent } from '../../types';

/* ═══════════════════════════════════════════════════════════════════
   ÉDITEUR DU DIAPORAMA — accueil et activités
   ───────────────────────────────────────────────────────────────────
   Chaque diapositive porte sa photo ou sa vidéo, son sur-titre, son
   titre en deux lignes, son paragraphe, son verset et deux boutons.
   L'enregistrement écrit les clés `slide_N_*` dans `page_contents`,
   le nombre de diapositives et la liste des photos (compatibilité avec
   les anciens carrousels).
   ═══════════════════════════════════════════════════════════════════ */

const LINK_OPTIONS = [
  { value: 'activities', label: 'Activités' },
  { value: 'culte', label: 'Culte & rassemblements' },
  { value: 'events', label: 'Événements' },
  { value: 'predications', label: 'Prédications' },
  { value: 'media', label: 'Médias' },
  { value: 'missions', label: 'Missions & extensions' },
  { value: 'ministeres', label: 'Ministères' },
  { value: 'about', label: 'À propos' },
  { value: 'pasteurs', label: 'Équipe pastorale' },
  { value: 'jeunesse', label: 'Jeunesse' },
  { value: 'evangelisation', label: 'Évangélisation' },
  { value: 'blog', label: 'Actualités' },
  { value: 'dons', label: 'Faire un don' },
  { value: 'contact', label: 'Contact' },
];

const FIELD_LABELS: Record<HeroSlideKey, string> = {
  image: 'Photo de fond',
  video: 'Petite vidéo de fond',
  eyebrow: 'Sur-titre',
  titleLine1: 'Titre — 1re ligne',
  titleLine2: 'Titre — 2e ligne',
  text: 'Paragraphe',
  verse: 'Verset / citation',
  cta: 'Bouton principal — texte',
  ctaLink: 'Bouton principal — destination',
  cta2: 'Bouton secondaire — texte',
  cta2Link: 'Bouton secondaire — destination',
};

const SLIDE_KEYS = Object.keys(HERO_SLIDE_DB_KEYS) as HeroSlideKey[];

const pageDefaults = (page: string, content: Record<string, string>) =>
  page === 'activities' ? activitiesHeroDefaults(content) : homeHeroDefaults(content);

const stripMeta = (slide: HeroSlide) => {
  const { id: _id, number: _number, ...content } = slide;
  return content;
};

const asContent = (slide: HeroSlide): HeroSlideContent => stripMeta(slide);

interface HeroSlidesEditorProps {
  page: 'home' | 'activities';
  section?: string;
  disabled?: boolean;
}

export function HeroSlidesEditor({ page, section = 'hero', disabled = false }: HeroSlidesEditorProps) {
  const { addToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [slides, setSlides] = useState<HeroSlide[]>([]);
  const [initial, setInitial] = useState<HeroSlide[]>([]);
  const [defaults, setDefaults] = useState<HeroSlideContent>(() => pageDefaults(page, {}));
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(
    async (showSpinner = true) => {
      if (showSpinner) setLoading(true);
      setError(null);
      try {
        const { data, error: loadError } = await supabase
          .from('page_contents')
          .select('*')
          .eq('page', page)
          .eq('section_key', section)
          .order('sort_order');

        if (loadError) throw loadError;

        const loaded = (data ?? []) as PageContent[];
        const content = buildContentMap(loaded);
        const nextDefaults = pageDefaults(page, content);
        const built = buildHeroSlides(content, nextDefaults, section);
        const next = page === 'home' ? withMarathonExample(built, content, section) : built;

        setSlides(next);
        setInitial(next);
        setDefaults(nextDefaults);
        setOpenId((current) => current ?? next[0]?.id ?? null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Chargement du diaporama impossible.');
      } finally {
        setLoading(false);
      }
    },
    [page, section],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const dirty = useMemo(
    () => JSON.stringify(slides.map(stripMeta)) !== JSON.stringify(initial.map(stripMeta)),
    [slides, initial],
  );

  const update = useCallback((id: string, key: HeroSlideKey, value: string) => {
    setSlides((prev) => prev.map((slide) => (slide.id === id ? { ...slide, [key]: value } : slide)));
  }, []);

  const move = useCallback((index: number, direction: -1 | 1) => {
    setSlides((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next.map((slide, position) => ({ ...slide, number: position + 1 }));
    });
  }, []);

  const addSlide = useCallback(() => {
    setSlides((prev) => {
      if (prev.length >= HERO_SLIDES_MAX) return prev;
      const reference = prev[prev.length - 1];
      const base = reference ? asContent(reference) : pageDefaults(page, {});
      const next: HeroSlide = {
        ...base,
        id: `slide-new-${Date.now()}`,
        number: prev.length + 1,
        video: '',
        eyebrow: base.eyebrow,
        titleLine1: '',
        titleLine2: '',
        text: '',
        verse: '',
      };
      setOpenId(next.id);
      return [...prev, next];
    });
  }, [page]);

  const removeSlide = useCallback((index: number) => {
    setSlides((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.filter((_, position) => position !== index);
      setOpenId((current) =>
        current === prev[index]?.id ? next[Math.max(0, index - 1)]?.id ?? null : current,
      );
      return next.map((slide, position) => ({ ...slide, number: position + 1 }));
    });
  }, []);

  const reset = useCallback(() => {
    setSlides(initial);
    setError(null);
  }, [initial]);

  const save = useCallback(async () => {
    if (disabled || saving) return;
    setSaving(true);
    setError(null);

    const payload = slides.flatMap((slide, index) =>
      SLIDE_KEYS.map((key, order) => {
        const value = (slide[key] ?? '').trim();
        return {
          page,
          section_key: section,
          field_key: `slide_${index + 1}_${HERO_SLIDE_DB_KEYS[key]}`,
          label: `Diapositive ${index + 1} — ${FIELD_LABELS[key]}`,
          /* Une valeur identique au repli de la section n'est pas figée :
             la diapositive continue de suivre les réglages par défaut. */
          value: value === (defaults[key] ?? '').trim() ? '' : value,
          type: key === 'image' ? 'image_url' : key === 'video' ? 'url' : 'text',
          sort_order: 100 + index * SLIDE_KEYS.length + order,
        };
      }),
    );

    payload.push({
      page,
      section_key: section,
      field_key: 'slide_count',
      label: 'Nombre de diapositives',
      value: String(slides.length),
      type: 'text',
      sort_order: 90,
    });

    payload.push({
      page,
      section_key: section,
      field_key: 'bg_images',
      label: 'Photos du diaporama (compatibilité)',
      value: slides.map((slide) => slide.image.trim()).filter(Boolean).join(','),
      type: 'image_url',
      sort_order: 91,
    });

    const { error: saveError } = await supabase
      .from('page_contents')
      .upsert(payload, { onConflict: 'page,section_key,field_key' });

    if (saveError) {
      setError(saveError.message);
      addToast(`Diaporama non enregistré : ${saveError.message}`, 'error');
      setSaving(false);
      return;
    }

    addToast('Diaporama enregistré', 'success');
    await load(false);
    setSaving(false);
  }, [disabled, saving, slides, page, section, defaults, addToast, load]);

  if (loading) {
    return (
      <div className="flex h-40 items-center justify-center border border-line bg-bg/30">
        <Loader2 className="h-5 w-5 animate-spin text-amber-400" />
      </div>
    );
  }

  return (
    <div className="border border-line bg-bg/25">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-4 py-4 sm:px-5">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-amber-400">
            Diaporama du héro
          </p>
          <p className="mt-1 text-xs leading-relaxed text-muted/70">
            {slides.length} diapositive{slides.length > 1 ? 's' : ''} · chaque écran a sa photo ou
            sa vidéo, ses textes et ses deux boutons. Le glissement, le tactile et la lecture
            automatique sont automatiques.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={addSlide}
            disabled={disabled || slides.length >= HERO_SLIDES_MAX}
            className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-2 text-[11px] text-cream/80 transition-colors hover:border-amber-500/50 hover:text-amber-300 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            Ajouter
          </button>
          <button
            type="button"
            onClick={reset}
            disabled={!dirty || disabled}
            className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-2 text-[11px] text-muted transition-colors hover:text-cream disabled:opacity-40"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Annuler
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={!dirty || disabled || saving}
            className="btn-gold flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[11px] font-medium disabled:cursor-not-allowed disabled:opacity-40"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            Enregistrer le diaporama
          </button>
        </div>
      </div>

      <div className="divide-y divide-line">
        {slides.map((slide, index) => {
          const open = openId === slide.id;
          const title = slide.titleLine1 || slide.titleLine2 || `Diapositive ${index + 1}`;
          return (
            <div key={slide.id} className="bg-bg/10">
              <div className="flex items-center gap-3 px-3 py-3 sm:px-4">
                <button
                  type="button"
                  onClick={() => setOpenId(open ? null : slide.id)}
                  aria-expanded={open}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center border border-line text-[10px] font-semibold tabular-nums text-muted">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  {slide.image ? (
                    <img
                      src={slide.image}
                      alt=""
                      className="h-11 w-[4.5rem] shrink-0 object-cover"
                    />
                  ) : (
                    <span className="flex h-11 w-[4.5rem] shrink-0 items-center justify-center bg-white/5 text-muted/50">
                      <ImagePlus className="h-4 w-4" />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-cream">{title}</span>
                    <span className="mt-0.5 flex items-center gap-2 text-[10px] text-muted/60">
                      {slide.video ? (
                        <span className="flex items-center gap-1 text-amber-400/80">
                          <Video className="h-3 w-3" /> vidéo
                        </span>
                      ) : (
                        <span>photo</span>
                      )}
                      <span>·</span>
                      <span className="truncate">{slide.cta || 'sans bouton'}</span>
                    </span>
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`}
                  />
                </button>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => move(index, -1)}
                    disabled={index === 0 || disabled}
                    aria-label="Monter la diapositive"
                    className="flex h-7 w-7 items-center justify-center text-muted transition-colors hover:text-cream disabled:opacity-25"
                  >
                    <ChevronUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => move(index, 1)}
                    disabled={index === slides.length - 1 || disabled}
                    aria-label="Descendre la diapositive"
                    className="flex h-7 w-7 items-center justify-center text-muted transition-colors hover:text-cream disabled:opacity-25"
                  >
                    <ChevronDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeSlide(index)}
                    disabled={slides.length <= 1 || disabled}
                    aria-label="Supprimer la diapositive"
                    className="flex h-7 w-7 items-center justify-center text-muted transition-colors hover:text-red-400 disabled:opacity-25"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {open && (
                <div className="grid gap-4 border-t border-line/60 px-3 py-4 sm:px-4 md:grid-cols-2">
                  <div className="md:col-span-2">
                    <label className="mb-1.5 block text-[11px] font-medium text-cream/70">
                      Photo de fond (paysage, 1600 px de large conseillés)
                    </label>
                    <ImageUpload
                      value={slide.image}
                      onChange={(url) => update(slide.id, 'image', url)}
                      label=""
                      folder={`${page}/${section}`}
                      allowReplace
                      previewClassName="h-44"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <VideoUpload
                      value={slide.video}
                      onChange={(url) => update(slide.id, 'video', url)}
                      folder={`${page}/videos`}
                      disabled={disabled}
                    />
                    {page === 'home' && slide.video === MARATHON_HERO_VIDEO && (
                      <p className="mt-2 text-[10px] leading-relaxed text-amber-300/80">
                        Vidéo actuelle du héros (Marathon de prière) — remplacez-la par
                        votre propre clip, ou retirez-la pour revenir à la photo.
                      </p>
                    )}
                    {page === 'home' && !slide.video && (
                      <button
                        type="button"
                        onClick={() => update(slide.id, 'video', MARATHON_HERO_VIDEO)}
                        disabled={disabled}
                        className="mt-2 flex items-center gap-1.5 text-[10px] text-muted transition-colors hover:text-amber-300 disabled:opacity-40"
                      >
                        <Video className="h-3 w-3" />
                        Utiliser la vidéo du Marathon
                      </button>
                    )}
                  </div>

                  <div>
                    <label className="mb-1.5 block text-[11px] font-medium text-cream/70">
                      Sur-titre
                    </label>
                    <input
                      type="text"
                      value={slide.eyebrow}
                      onChange={(event) => update(slide.id, 'eyebrow', event.target.value)}
                      disabled={disabled}
                      className="input-surface w-full px-3 py-2.5 text-sm disabled:opacity-60"
                      placeholder="Église Évangélique La Conquête"
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-[11px] font-medium text-cream/70">
                      Titre — 1re ligne
                    </label>
                    <input
                      type="text"
                      value={slide.titleLine1}
                      onChange={(event) => update(slide.id, 'titleLine1', event.target.value)}
                      disabled={disabled}
                      className="input-surface w-full px-3 py-2.5 text-sm disabled:opacity-60"
                      placeholder="La Conquête"
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-[11px] font-medium text-cream/70">
                      Titre — 2e ligne
                    </label>
                    <input
                      type="text"
                      value={slide.titleLine2}
                      onChange={(event) => update(slide.id, 'titleLine2', event.target.value)}
                      disabled={disabled}
                      className="input-surface w-full px-3 py-2.5 text-sm disabled:opacity-60"
                      placeholder="des Âmes"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label className="mb-1.5 block text-[11px] font-medium text-cream/70">
                      Paragraphe
                    </label>
                    <textarea
                      value={slide.text}
                      onChange={(event) => update(slide.id, 'text', event.target.value)}
                      disabled={disabled}
                      rows={3}
                      className="input-surface w-full resize-y px-3 py-2.5 text-sm disabled:opacity-60"
                      placeholder="Texte de présentation affiché sous le titre"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label className="mb-1.5 block text-[11px] font-medium text-cream/70">
                      Verset / citation
                    </label>
                    <textarea
                      value={slide.verse}
                      onChange={(event) => update(slide.id, 'verse', event.target.value)}
                      disabled={disabled}
                      rows={2}
                      className="input-surface w-full resize-y px-3 py-2.5 text-sm disabled:opacity-60"
                      placeholder="Psaumes 2:8 — « Demande-moi, et je te donnerai les nations pour héritage »"
                    />
                  </div>

                  <div className="rounded-lg border border-line/70 p-3">
                    <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted/70">
                      Bouton principal
                    </p>
                    <label className="mb-1 block text-[10px] text-muted/60">Texte</label>
                    <input
                      type="text"
                      value={slide.cta}
                      onChange={(event) => update(slide.id, 'cta', event.target.value)}
                      disabled={disabled}
                      className="input-surface mb-2 w-full px-3 py-2 text-sm disabled:opacity-60"
                      placeholder="Rejoindre le culte"
                    />
                    <label className="mb-1 block text-[10px] text-muted/60">Destination</label>
                    <select
                      value={slide.ctaLink}
                      onChange={(event) => update(slide.id, 'ctaLink', event.target.value)}
                      disabled={disabled}
                      className="input-surface w-full px-3 py-2 text-sm disabled:opacity-60"
                    >
                      {LINK_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="rounded-lg border border-line/70 p-3">
                    <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted/70">
                      Bouton secondaire
                    </p>
                    <label className="mb-1 block text-[10px] text-muted/60">Texte</label>
                    <input
                      type="text"
                      value={slide.cta2}
                      onChange={(event) => update(slide.id, 'cta2', event.target.value)}
                      disabled={disabled}
                      className="input-surface mb-2 w-full px-3 py-2 text-sm disabled:opacity-60"
                      placeholder="Notre vision"
                    />
                    <label className="mb-1 block text-[10px] text-muted/60">Destination</label>
                    <select
                      value={slide.cta2Link}
                      onChange={(event) => update(slide.id, 'cta2Link', event.target.value)}
                      disabled={disabled}
                      className="input-surface w-full px-3 py-2 text-sm disabled:opacity-60"
                    >
                      {LINK_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3">
        <p className="text-[11px] text-muted/60">
          {dirty ? 'Modifications non enregistrées.' : 'Diaporama à jour.'}
          {error ? ` — ${error}` : ''}
        </p>
        <button
          type="button"
          onClick={() => void save()}
          disabled={!dirty || disabled || saving}
          className="btn-gold flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[11px] font-medium disabled:cursor-not-allowed disabled:opacity-40"
        >
          {saving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Save className="h-3.5 w-3.5" />
          )}
          Enregistrer le diaporama
        </button>
      </div>
    </div>
  );
}

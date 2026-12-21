/* ═══════════════════════════════════════════════════════════════════
   DIAPORAMA DU HÉRO — modèle partagé entre le site et le back-office
   ───────────────────────────────────────────────────────────────────
   Chaque diapositive possède sa photo (ou sa vidéo), son sur-titre, ses
   deux lignes de titre, son paragraphe, son verset et ses deux boutons.
   Les anciennes données restent lues : la liste `bg_images` fournit les
   photos, et `slide_N_cta / slide_N_link / slide_N_video` les boutons.
   Les textes globaux du héro servent de repli tant qu'une diapositive
   n'a pas été personnalisée.
   ═══════════════════════════════════════════════════════════════════ */

export const HERO_SLIDES_MAX = 6;

export interface HeroSlideContent {
  image: string;
  video: string;
  eyebrow: string;
  titleLine1: string;
  titleLine2: string;
  text: string;
  verse: string;
  cta: string;
  ctaLink: string;
  cta2: string;
  cta2Link: string;
}

export interface HeroSlide extends HeroSlideContent {
  id: string;
  /** Rang affiché (1 à 6). */
  number: number;
}

export type HeroSlideKey = keyof HeroSlideContent;

/** Clé enregistrée dans `page_contents` pour chaque champ d'une diapositive. */
export const HERO_SLIDE_DB_KEYS: Record<HeroSlideKey, string> = {
  image: 'image',
  video: 'video',
  eyebrow: 'eyebrow',
  titleLine1: 'title_line1',
  titleLine2: 'title_line2',
  text: 'text',
  verse: 'verse',
  cta: 'cta',
  ctaLink: 'link',
  cta2: 'cta2',
  cta2Link: 'link2',
};

const clean = (value?: string | null) => (value && value.trim() ? value.trim() : '');

/* Clip fourni par l'église pour la campagne Marathon de prière.
   Il s'affiche tant que la 1re diapositive de l'accueil n'a pas de vidéo
   enregistrée ; dès qu'une vidéo est enregistrée (même vide), la base fait foi. */
export const MARATHON_HERO_VIDEO = '/videos/marathon-hero.mp4';

export function withMarathonExample(
  slides: HeroSlide[],
  content: Record<string, string>,
  section = 'hero',
): HeroSlide[] {
  if (`${section}.slide_1_video` in content) return slides;
  if (!slides.length || slides[0].video) return slides;
  return slides.map((slide, index) =>
    index === 0 ? { ...slide, video: MARATHON_HERO_VIDEO } : slide,
  );
}

export const splitImageList = (value: string) =>
  value
    .split(',')
    .map((url) => url.trim())
    .filter(Boolean);

export function homeHeroDefaults(content: Record<string, string>): HeroSlideContent {
  const read = (key: string, fallback: string) => {
    const value = content[`hero.${key}`];
    return clean(value) || fallback;
  };

  return {
    image: read('bg_image', '/church-photo-3.webp'),
    video: '',
    eyebrow: read('subtitle', 'Église Évangélique La Conquête'),
    titleLine1: read('title_line1', 'La Conquête'),
    titleLine2: read('title_line2', 'des Âmes'),
    text: read(
      'positioning',
      "Église évangélique à Lubumbashi depuis 2004. Un culte le dimanche, une Parole enseignée sans détour, une équipe pastorale présente.",
    ),
    verse: read(
      'bible_verse',
      'Matthieu 28:19-20 — "Allez, faites de toutes les nations des disciples, les baptisant au nom du Père, du Fils et du Saint-Esprit"',
    ),
    cta: read('cta_primary', 'Rejoindre le culte'),
    ctaLink: read('cta_primary_link', 'activities'),
    cta2: read('cta_secondary', 'Notre vision'),
    cta2Link: read('cta_secondary_link', 'about'),
  };
}

export function activitiesHeroDefaults(content: Record<string, string>): HeroSlideContent {
  const read = (key: string, fallback: string) => {
    const value = content[`hero.${key}`];
    return clean(value) || fallback;
  };

  return {
    image: read('bg_image', '/church-photo-1.webp'),
    video: '',
    eyebrow: read('badge', 'Vie communautaire'),
    titleLine1: read('title', 'Nos activités'),
    titleLine2: '',
    text: read(
      'subtitle',
      'Cultes, prière, jeunesse et service : une communauté qui vit sa foi toute la semaine, au cœur de Lubumbashi.',
    ),
    verse: '',
    cta: read('cta_primary', "Voir l'agenda"),
    ctaLink: read('cta_primary_link', 'events'),
    cta2: read('cta_secondary', 'Nous contacter'),
    cta2Link: read('cta_secondary_link', 'contact'),
  };
}

/**
 * Construit les diapositives à partir de la carte `section.field` du site.
 * - `slide_count` fait foi s'il est présent (les diapositives supprimées ne
 *   réapparaissent donc pas à cause d'anciennes lignes restées en base).
 * - Sinon, on déduit le nombre de photos de `bg_images` et des champs
 *   `slide_N_*` déjà renseignés.
 */
export function buildHeroSlides(
  content: Record<string, string>,
  defaults: HeroSlideContent,
  section = 'hero',
): HeroSlide[] {
  const read = (key: string) => clean(content[`${section}.${key}`]);
  const legacyImages = splitImageList(read('bg_images'));

  const explicitKeys: Array<keyof typeof HERO_SLIDE_DB_KEYS> = [
    'image',
    'video',
    'eyebrow',
    'titleLine1',
    'titleLine2',
    'text',
    'verse',
    'cta',
  ];

  const declared = Number.parseInt(read('slide_count'), 10);
  let count: number;
  if (Number.isFinite(declared) && declared > 0) {
    count = declared;
  } else {
    count = 1;
    for (let n = 1; n <= HERO_SLIDES_MAX; n += 1) {
      const used = explicitKeys.some((key) =>
        read(`slide_${n}_${HERO_SLIDE_DB_KEYS[key]}`),
      );
      if (used) count = Math.max(count, n);
    }
    count = Math.max(count, legacyImages.length);
  }
  count = Math.min(HERO_SLIDES_MAX, Math.max(1, count));

  const slides: HeroSlide[] = [];
  for (let index = 0; index < count; index += 1) {
    const number = index + 1;
    const own = (key: keyof typeof HERO_SLIDE_DB_KEYS) =>
      read(`slide_${number}_${HERO_SLIDE_DB_KEYS[key]}`);

    slides.push({
      id: `slide-${number}`,
      number,
      image: own('image') || legacyImages[index] || defaults.image,
      video: own('video'),
      eyebrow: own('eyebrow') || defaults.eyebrow,
      titleLine1: own('titleLine1') || defaults.titleLine1,
      titleLine2: own('titleLine2') || defaults.titleLine2,
      text: own('text') || defaults.text,
      verse: own('verse') || defaults.verse,
      cta: own('cta') || defaults.cta,
      ctaLink: own('ctaLink') || defaults.ctaLink,
      cta2: own('cta2') || defaults.cta2,
      cta2Link: own('cta2Link') || defaults.cta2Link,
    });
  }

  return slides;
}

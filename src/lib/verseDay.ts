/* ═══════════════════════════════════════════════════════════════════════
   VERSET DU JOUR — automatisation quotidienne
   ───────────────────────────────────────────────────────────────────────
   La Bible Louis Segond 1910 (domaine public) est embarquée dans le site :
   public/bible-lsg/NN.json, un fichier par livre, chargé à la demande
   (connexions lentes). Ce module est l'« API interne » : sélection
   déterministe du verset du jour, identique pour tous les visiteurs,
   puisque la graine dépend uniquement de la date. */
import { BIBLE_INDEX, BIBLE_TOTAL_VERSES, findBook } from './bibleIndex';

// ─── Configuration (stockée dans site_settings.verse_day_config) ──────

export const VERSE_DAY_SETTING_KEY = 'verse_day_config';

export interface VerseDayConfig {
  /** aléatoire : un verset différent chaque jour, tiré de toute la Bible.
      program : lecture séquentielle d'un périmètre (livre + chapitres). */
  mode: 'random' | 'program';
  book: string;
  chapter_from: number;
  chapter_to: number;
  /** Date de départ de la lecture programmée, YYYY-MM-DD. */
  start_date: string;
  /** Fond : default:0..3 (images fournies), color:#hex, ou data:/https: URL. */
  bg: string;
  overlay_color: string;
  /** 0–100 */
  overlay_opacity: number;
  /** Signature affichée sous la référence (ex. « Pst Josué R. Kazadi »). */
  signature: string;
  /** Police de la carte (n'importe quelle famille disponible ou Google Font). */
  font: string;
  /** Couleur du texte du verset, #hex. */
  text_color: string;
  /** Couleur des guillemets, des mots surlignés et de la référence, #hex. */
  accent_color: string;
  /** Mode aléatoire : nombre de versets consécutifs (1 à 3). */
  passage_length: number;
  /** Commentaire court sous la référence (facultatif, mode programmé). */
  note: string;
  /** Citation libre qui remplace le verset pendant une plage de dates. */
  citation: string;
  citation_ref: string;
  /** Bornes de la citation, YYYY-MM-DD (vides = sans limite). */
  citation_from: string;
  citation_to: string;
  /** Ornement PNG transparent posé sur le fond, sous le texte. */
  ornament: string;
  /** 0–100 */
  ornament_opacity: number;
  /** Fondu linéaire du bas vers le haut sur l'ornement importé (0–100). */
  ornament_fade: number;
  /** Cadrage de la photo : décalage horizontal/vertical en % (−30 à 30). */
  bg_x: number;
  bg_y: number;
  /** Zoom de la photo, en % (100 à 220). */
  bg_scale: number;
  /** Décalage et échelle du bloc de texte. */
  text_x: number;
  text_y: number;
  text_scale: number;
  /** Décalage et échelle de l'ornement. */
  ornament_x: number;
  ornament_y: number;
  ornament_scale: number;
  /** Décalage et échelle du logo. */
  logo_x: number;
  logo_y: number;
  logo_scale: number;
  /** Décalage et échelle de la signature. */
  signature_x: number;
  signature_y: number;
  signature_scale: number;
  /** Décalage et échelle du bandeau. */
  ribbon_x: number;
  ribbon_y: number;
  ribbon_scale: number;
  /** Bandeau bas de la carte. */
  ribbon_color: string;
  ribbon_label: string;
}

export const DEFAULT_VERSE_CONFIG: VerseDayConfig = {
  mode: 'random',
  book: 'Jean',
  chapter_from: 1,
  chapter_to: 3,
  start_date: '',
  bg: 'default:1',
  overlay_color: '#070932',
  overlay_opacity: 72,
  signature: '',
  font: 'Playfair Display',
  text_color: '#ffffff',
  accent_color: '#4f7cff',
  passage_length: 1,
  note: '',
  citation: '',
  citation_ref: '',
  citation_from: '',
  citation_to: '',
  ornament: '',
  ornament_opacity: 18,
  ornament_fade: 0,
  bg_x: 0,
  bg_y: 0,
  bg_scale: 100,
  text_x: 0,
  text_y: 0,
  text_scale: 100,
  ornament_x: 0,
  ornament_y: 0,
  ornament_scale: 100,
  logo_x: 0,
  logo_y: 0,
  logo_scale: 100,
  signature_x: 0,
  signature_y: 0,
  signature_scale: 100,
  ribbon_x: 0,
  ribbon_y: 0,
  ribbon_scale: 100,
  ribbon_color: '#0b1f4d',
  ribbon_label: 'Verset du jour',
};

/** Polices proposées dans le back-office ; toute autre famille reste acceptée. */
export const VERSE_FONT_SUGGESTIONS = [
  'Playfair Display', 'Poppins', 'Bebas Neue', 'Cormorant Garamond', 'Lora',
  'Merriweather', 'Montserrat', 'Inter', 'Cinzel', 'Libre Baskerville',
  'Georgia', 'Garamond', 'Palatino', 'Cambria', 'Constantia',
  'Times New Roman', 'Arial', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Segoe UI',
];

const SYSTEM_FONTS = new Set([
  'Georgia', 'Garamond', 'Palatino', 'Cambria', 'Constantia', 'Times New Roman',
  'Arial', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Segoe UI', 'Courier New',
  'Impact', 'Comic Sans MS', 'sans-serif', 'serif', 'monospace',
]);

const loadedFonts = new Set<string>();

/** Polices manuscrites proposées pour la signature / le nom du pasteur. */
export const SIGNATURE_FONT_SUGGESTIONS = [
  'Great Vibes', 'Dancing Script', 'Parisienne', 'Allura', 'Sacramento',
  'Pinyon Script', 'Italianno', 'Alex Brush', 'Playfair Display', 'Cormorant Garamond',
];

/** Injecte la feuille Google Fonts ; résout false si la famille refuse la
    variante demandée (ex. une police manuscrite sans graisse 700). */
function injectFontLink(family: string, variant: string): Promise<boolean> {
  const attr = `data-verse-font="${family}"`;
  const existing = document.querySelector<HTMLLinkElement>(`link${attr}`);
  if (existing) return Promise.resolve(true);

  const url =
    `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, '+')}` +
    (variant ? `:${variant}` : '') +
    '&display=swap';

  return new Promise((resolve) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = url;
    link.dataset.verseFont = family;
    link.addEventListener('load', () => resolve(true), { once: true });
    link.addEventListener('error', () => { link.remove(); resolve(false); }, { once: true });
    document.head.appendChild(link);
  });
}

/** Charge la police choisie si besoin : famille système, déjà chargée par le
    site, ou récupérée à la demande sur Google Fonts. */
export async function ensureVerseFont(font: string): Promise<void> {
  const family = font.trim();
  if (!family || typeof document === 'undefined' || loadedFonts.has(family)) return;
  loadedFonts.add(family);
  try {
    if (!SYSTEM_FONTS.has(family)) {
      // Variante complète, puis repli sur la famille nue : beaucoup de polices
      // manuscrites n'exposent qu'une seule graisse et renvoient une erreur 400.
      const styled = await injectFontLink(family, 'ital,wght@0,400;0,700;1,400');
      if (!styled) await injectFontLink(family, '');
    }
    await document.fonts.load(`400 24px "${family}"`);
    await document.fonts.load(`italic 24px "${family}"`);
    await document.fonts.load(`700 24px "${family}"`);
  } catch {
    /* police indisponible : le repli serif/sans prend le relais */
  }
}

export function parseVerseConfig(raw: string | undefined | null): VerseDayConfig {
  if (!raw) return { ...DEFAULT_VERSE_CONFIG };
  try {
    const parsed = JSON.parse(raw) as Partial<VerseDayConfig>;
    const merged = { ...DEFAULT_VERSE_CONFIG, ...parsed };
    const text = (value: unknown, fallback: string, max: number) =>
      typeof value === 'string' ? value.slice(0, max) : fallback;
    const isoDate = (value: unknown) =>
      typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '';
    const hex = (value: unknown, fallback: string) =>
      typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;
    const num = (value: unknown, fallback: number, min: number, max: number) => {
      const n = Number(value);
      if (!Number.isFinite(n)) return fallback;
      return Math.min(max, Math.max(min, Math.round(n)));
    };
    return {
      ...merged,
      font: typeof merged.font === 'string' && merged.font.trim() ? merged.font.trim() : DEFAULT_VERSE_CONFIG.font,
      text_color: hex(merged.text_color, DEFAULT_VERSE_CONFIG.text_color),
      accent_color: hex(merged.accent_color, DEFAULT_VERSE_CONFIG.accent_color),
      passage_length: Math.min(3, Math.max(1, Math.round(Number(merged.passage_length) || 1))),
      note: text(merged.note, '', 160),
      citation: text(merged.citation, '', 600),
      citation_ref: text(merged.citation_ref, '', 60),
      citation_from: isoDate(merged.citation_from),
      citation_to: isoDate(merged.citation_to),
      ornament: typeof merged.ornament === 'string' ? merged.ornament : '',
      ornament_opacity: num(merged.ornament_opacity, 18, 0, 80),
      ornament_fade: num(merged.ornament_fade, 0, 0, 100),
      bg_x: num(merged.bg_x, 0, -30, 30),
      bg_y: num(merged.bg_y, 0, -30, 30),
      bg_scale: num(merged.bg_scale, 100, 100, 220),
      text_x: num(merged.text_x, 0, -25, 25),
      text_y: num(merged.text_y, 0, -25, 25),
      text_scale: num(merged.text_scale, 100, 70, 130),
      ornament_x: num(merged.ornament_x, 0, -50, 50),
      ornament_y: num(merged.ornament_y, 0, -50, 50),
      ornament_scale: num(merged.ornament_scale, 100, 40, 200),
      logo_x: num(merged.logo_x, 0, -40, 40),
      logo_y: num(merged.logo_y, 0, -30, 30),
      logo_scale: num(merged.logo_scale, 100, 50, 180),
      signature_x: num(merged.signature_x, 0, -30, 30),
      signature_y: num(merged.signature_y, 0, -30, 30),
      signature_scale: num(merged.signature_scale, 100, 70, 160),
      ribbon_x: num(merged.ribbon_x, 0, -30, 30),
      ribbon_y: num(merged.ribbon_y, 0, -30, 30),
      ribbon_scale: num(merged.ribbon_scale, 100, 70, 130),
      ribbon_color: hex(merged.ribbon_color, DEFAULT_VERSE_CONFIG.ribbon_color),
      ribbon_label: text(merged.ribbon_label, DEFAULT_VERSE_CONFIG.ribbon_label, 40).trim()
        || DEFAULT_VERSE_CONFIG.ribbon_label,
    };
  } catch {
    return { ...DEFAULT_VERSE_CONFIG };
  }
}

// ─── Fonds d'arrière-plan par défaut (images fournies par l'église) ───

export interface VerseBg {
  id: string;
  label: string;
  /** Variante légère servie par défaut. */
  src: string;
  /** Original (JPEG), utilisé pour l'export de la carte en image. */
  full: string;
}

export const VERSE_DEFAULT_BACKGROUNDS: VerseBg[] = [
  { id: 'default:0', label: 'Chaises du temple', src: '/versets/bg-chaises-1080.webp', full: '/versets/bg-chaises.jpg' },
  { id: 'default:1', label: 'Lumière bleue', src: '/versets/bg-lumiere-1080.webp', full: '/versets/bg-lumiere.jpg' },
  { id: 'default:2', label: 'Bibles ouvertes', src: '/versets/bg-bibles-1080.webp', full: '/versets/bg-bibles.jpg' },
  { id: 'default:3', label: 'Pages de la Bible', src: '/versets/bg-bible-pages-1080.webp', full: '/versets/bg-bible-pages.jpg' },
];

export function resolveBgSrc(bg: string, full = false): string | null {
  const def = VERSE_DEFAULT_BACKGROUNDS.find((b) => b.id === bg);
  if (def) return full ? def.full : def.src;
  if (bg.startsWith('color:')) return null;
  return bg || null; // URL personnalisée (data: ou https:)
}

export function resolveBgColor(bg: string): string | null {
  return bg.startsWith('color:') ? bg.slice('color:'.length) : null;
}

// ─── Graine quotidienne déterministe ──────────────────────────────────

/** Nombre du jour local, YYYYMMDD — même verset pour tous, toute la journée. */
export function daySeed(d = new Date()): number {
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ─── Localisation d'un verset (livre, chapitre, numéro) ───────────────

export interface VerseLocation {
  book: number;      // 1–66
  bookName: string;
  chapter: number;   // 1-based
  verse: number;     // 1-based
}

export function verseReference(loc: VerseLocation): string {
  return `${loc.bookName} ${loc.chapter}:${loc.verse}`;
}

/** Décode un index global (0..BIBLE_TOTAL_VERSES-1) en localisation. */
function locateByGlobalIndex(index: number): VerseLocation {
  let rest = index;
  for (const book of BIBLE_INDEX) {
    const bookVerses = book.chapters.reduce((a, c) => a + c, 0);
    if (rest < bookVerses) {
      for (let ci = 0; ci < book.chapters.length; ci++) {
        if (rest < book.chapters[ci]) {
          return { book: book.n, bookName: book.name, chapter: ci + 1, verse: rest + 1 };
        }
        rest -= book.chapters[ci];
      }
    }
    rest -= bookVerses;
  }
  const last = BIBLE_INDEX[BIBLE_INDEX.length - 1];
  return { book: last.n, bookName: last.name, chapter: last.chapters.length, verse: last.chapters[last.chapters.length - 1] };
}

function daysBetween(fromIso: string, to = new Date()): number {
  const from = new Date(`${fromIso}T00:00:00`);
  if (Number.isNaN(from.getTime())) return 0;
  const a = new Date(to.getFullYear(), to.getMonth(), to.getDate()).getTime();
  const b = new Date(from.getFullYear(), from.getMonth(), from.getDate()).getTime();
  return Math.floor((a - b) / 86400000);
}

/**
 * Résout la localisation du verset du jour selon la configuration.
 * Déterministe : même date → même verset, partout.
 */
export function locateDailyVerse(config: VerseDayConfig, d = new Date()): VerseLocation {
  if (config.mode === 'program') {
    const book = findBook(config.book) ?? BIBLE_INDEX[41]; // Luc en repli
    const lastChapter = book.chapters.length;
    const from = Math.min(Math.max(1, config.chapter_from), lastChapter);
    const to = Math.min(Math.max(from, config.chapter_to), lastChapter);

    // Séquence : tous les versets du périmètre, dans l'ordre.
    const chapters: number[] = [];
    for (let c = from; c <= to; c++) chapters.push(book.chapters[c - 1]);
    const total = chapters.reduce((a, b) => a + b, 0);

    const startIso = config.start_date || d.toISOString().slice(0, 10);
    const offset = Math.max(0, daysBetween(startIso, d)) % total;
    let rest = offset;
    for (let ci = 0; ci < chapters.length; ci++) {
      if (rest < chapters[ci]) {
        return { book: book.n, bookName: book.name, chapter: from + ci, verse: rest + 1 };
      }
      rest -= chapters[ci];
    }
  }

  // Mode aléatoire (défaut) : un verset différent chaque jour, toute la Bible.
  const rand = mulberry32(daySeed(d));
  return locateByGlobalIndex(Math.floor(rand() * BIBLE_TOTAL_VERSES));
}

// ─── Chargement des textes (un livre à la fois, cache en mémoire) ─────

type Chapter = Record<string, string>;
const bookCache = new Map<number, Promise<Chapter[]>>();

export function fetchBook(bookNumber: number): Promise<Chapter[]> {
  let cached = bookCache.get(bookNumber);
  if (!cached) {
    cached = fetch(`${import.meta.env.BASE_URL}bible-lsg/${String(bookNumber).padStart(2, '0')}.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`Livre ${bookNumber} indisponible`);
        return r.json() as Promise<Chapter[]>;
      });
    bookCache.set(bookNumber, cached);
    cached.catch(() => bookCache.delete(bookNumber));
  }
  return cached;
}

export interface DailyVerse {
  text: string;
  reference: string;
  location: VerseLocation;
  /** Dernier verset du passage (égal à `verse` pour un verset seul). */
  verse_end: number;
  /** Libellé du mode, pour l'affichage. */
  mode: 'random' | 'program' | 'citation';
  /** Commentaire court affiché sous la référence (facultatif). */
  note: string;
}

function isoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Une citation programmée remplace-t-elle le verset ce jour-là ?
    Bornes incluses ; une borne vide signifie « sans limite ». */
export function citationActive(config: VerseDayConfig, d = new Date()): boolean {
  if (!config.citation.trim()) return false;
  const day = isoDay(d);
  if (config.citation_from && day < config.citation_from) return false;
  if (config.citation_to && day > config.citation_to) return false;
  return true;
}

/** API interne : verset complet (texte + référence) pour une date donnée.
    En mode aléatoire, `passage_length` permet de méditer 2 ou 3 versets
    consécutifs (référence du type « Jean 8:49-51 »). Une citation
    programmée prend le dessus sur le verset pendant sa plage de dates. */
export async function getDailyVerse(
  config: VerseDayConfig,
  d = new Date(),
): Promise<DailyVerse> {
  if (citationActive(config, d)) {
    return {
      text: config.citation.trim(),
      reference: config.citation_ref.trim(),
      location: { book: 0, bookName: '', chapter: 0, verse: 0 },
      verse_end: 0,
      mode: 'citation',
      note: config.note.trim(),
    };
  }

  const loc = locateDailyVerse(config, d);
  const chapters = await fetchBook(loc.book);
  const chapter = chapters[loc.chapter - 1] ?? {};
  const verseNumbers = Object.keys(chapter).map(Number).filter(Number.isFinite);
  const lastVerse = verseNumbers.length ? Math.max(...verseNumbers) : 0;
  const length = config.mode === 'random'
    ? Math.min(3, Math.max(1, Math.round(Number(config.passage_length) || 1)))
    : 1;
  const end = lastVerse > 0
    ? Math.min(loc.verse + length - 1, lastVerse)
    : loc.verse + length - 1;

  const parts: string[] = [];
  for (let v = loc.verse; v <= end; v++) {
    const t = chapter[String(v)] ?? chapter[v];
    if (t) parts.push(t);
  }
  const reference = end > loc.verse
    ? `${loc.bookName} ${loc.chapter}:${loc.verse}-${end}`
    : verseReference(loc);
  return {
    text: parts.join(' '),
    reference,
    location: loc,
    verse_end: end,
    mode: config.mode,
    note: config.note.trim(),
  };
}

/** Lien de retour vers le site, utilisé dans les partages (statut/story). */
export function verseShareLink(): string {
  return `${window.location.origin}${window.location.pathname}#verset`;
}

/** Texte accompagnant le partage de la carte. */
export function verseShareText(verse: DailyVerse): string {
  const attribution = verse.mode === 'citation'
    ? verse.reference ? ` — ${verse.reference}` : ''
    : ` — ${verse.reference} (Louis Segond)`;
  const note = verse.note ? `\n\n${verse.note}` : '';
  return (
    `« ${verse.text} »${attribution}${note}\n\n` +
    `Voici le verset du jour à méditer. Clique ici pour consulter nos activités :\n` +
    `${verseShareLink()}`
  );
}

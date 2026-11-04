import { useEffect, useRef, useState } from 'react';
import { Save, Quote, Shuffle, ListOrdered, ImagePlus, Trash2, Layers, RefreshCw } from '../../../lib/icons';
import { db } from '../../../lib/supabase';
import { useToast } from '../../../contexts/ToastContext';
import { VerseCardVisual } from '../../VerseDayCard';
import { BIBLE_INDEX, findBook } from '../../../lib/bibleIndex';
import {
  parseVerseConfig, getDailyVerse, locateDailyVerse, verseReference, citationActive,
  VERSE_DAY_SETTING_KEY, VERSE_DEFAULT_BACKGROUNDS, VERSE_FONT_SUGGESTIONS,
  DEFAULT_VERSE_CONFIG, type DailyVerse, type VerseDayConfig,
} from '../../../lib/verseDay';

const OVERLAY_PRESETS = ['#070932', '#0b1e3a', '#000000', '#1a0533', '#3a0d0d', '#0d3325'];

type NumberKey = {
  [K in keyof VerseDayConfig]: VerseDayConfig[K] extends number ? K : never
}[keyof VerseDayConfig];

interface LayerControl {
  id: string;
  label: string;
  hint: string;
  x: NumberKey;
  y: NumberKey;
  scale: NumberKey;
  xLabel: string;
  yLabel: string;
  scaleLabel: string;
  rangeX: [number, number];
  rangeY: [number, number];
  rangeScale: [number, number];
}

const LAYER_CONTROLS: LayerControl[] = [
  {
    id: 'bg', label: 'Photo', hint: 'Cadrage et zoom du fond importé ou fourni.',
    x: 'bg_x', y: 'bg_y', scale: 'bg_scale',
    xLabel: 'Cadrage horizontal', yLabel: 'Cadrage vertical', scaleLabel: 'Zoom',
    rangeX: [-30, 30], rangeY: [-30, 30], rangeScale: [100, 220],
  },
  {
    id: 'text', label: 'Texte', hint: 'Déplace et agrandis le verset, la référence et le commentaire.',
    x: 'text_x', y: 'text_y', scale: 'text_scale',
    xLabel: 'Décalage horizontal', yLabel: 'Décalage vertical', scaleLabel: 'Échelle du texte',
    rangeX: [-25, 25], rangeY: [-25, 25], rangeScale: [70, 130],
  },
  {
    id: 'ornament', label: 'Ornement', hint: 'Positionne le PNG importé et soude-le au fond avec le fondu.',
    x: 'ornament_x', y: 'ornament_y', scale: 'ornament_scale',
    xLabel: 'Décalage horizontal', yLabel: 'Décalage vertical', scaleLabel: 'Échelle de l’ornement',
    rangeX: [-50, 50], rangeY: [-50, 50], rangeScale: [40, 200],
  },
  {
    id: 'logo', label: 'Logo', hint: 'Position et taille du logo de l’église.',
    x: 'logo_x', y: 'logo_y', scale: 'logo_scale',
    xLabel: 'Décalage horizontal', yLabel: 'Décalage vertical', scaleLabel: 'Échelle du logo',
    rangeX: [-40, 40], rangeY: [-30, 30], rangeScale: [50, 180],
  },
  {
    id: 'ribbon', label: 'Bandeau', hint: 'Position et taille du bandeau « Verset du jour ».',
    x: 'ribbon_x', y: 'ribbon_y', scale: 'ribbon_scale',
    xLabel: 'Décalage horizontal', yLabel: 'Décalage vertical', scaleLabel: 'Échelle du bandeau',
    rangeX: [-30, 30], rangeY: [-30, 30], rangeScale: [70, 130],
  },
  {
    id: 'signature', label: 'Signature', hint: 'Position et taille de la signature sous le verset.',
    x: 'signature_x', y: 'signature_y', scale: 'signature_scale',
    xLabel: 'Décalage horizontal', yLabel: 'Décalage vertical', scaleLabel: 'Échelle de la signature',
    rangeX: [-30, 30], rangeY: [-30, 30], rangeScale: [70, 160],
  },
];

/* Redimensionne côté navigateur : le fond importé voyage dans le réglage
   (data URL), donc il doit rester léger — et ça marche en mode local. */
function fileToDownscaledDataUrl(file: File, max = 1080): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas indisponible'));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => reject(new Error('Image illisible'));
      img.src = reader.result as string;
    };
    reader.onerror = () => reject(new Error('Lecture impossible'));
    reader.readAsDataURL(file);
  });
}

/* Ornement : conserve la transparence (PNG/WebP), donc surtout pas de JPEG. */
function fileToPngDataUrl(file: File, max = 900): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas indisponible'));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/png'));
      };
      img.onerror = () => reject(new Error('Image illisible'));
      img.src = reader.result as string;
    };
    reader.onerror = () => reject(new Error('Lecture impossible'));
    reader.readAsDataURL(file);
  });
}

export function VerseDayTab() {
  const { addToast } = useToast();
  const [config, setConfig] = useState<VerseDayConfig>({ ...DEFAULT_VERSE_CONFIG });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState<DailyVerse | null>(null);
  const [activeLayer, setActiveLayer] = useState('bg');
  const fileRef = useRef<HTMLInputElement>(null);
  const ornamentRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    db.getSetting(VERSE_DAY_SETTING_KEY)
      .then((raw) => {
        if (!cancelled) setConfig(parseVerseConfig(raw));
      })
      .catch(() => { /* défauts */ })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  /* Aperçu en direct : le verset affiché suit chaque changement de config. */
  useEffect(() => {
    let cancelled = false;
    getDailyVerse(config)
      .then((v) => { if (!cancelled) setPreview(v); })
      .catch(() => { if (!cancelled) setPreview(null); });
    return () => { cancelled = true; };
  }, [config]);

  const update = <K extends keyof VerseDayConfig>(key: K, value: VerseDayConfig[K]) => {
    setConfig((prev) => ({ ...prev, [key]: value }));
  };

  const updateNumber = (key: NumberKey, value: number) => {
    setConfig((prev) => ({ ...prev, [key]: value } as VerseDayConfig));
  };

  const layer = LAYER_CONTROLS.find((item) => item.id === activeLayer) ?? LAYER_CONTROLS[0];

  function resetLayer() {
    setConfig((prev) => ({
      ...prev,
      [layer.x]: DEFAULT_VERSE_CONFIG[layer.x],
      [layer.y]: DEFAULT_VERSE_CONFIG[layer.y],
      [layer.scale]: DEFAULT_VERSE_CONFIG[layer.scale],
      ...(layer.id === 'ornament' ? { ornament_fade: DEFAULT_VERSE_CONFIG.ornament_fade } : {}),
    } as VerseDayConfig));
  }

  const selectedBook = findBook(config.book);
  const maxChapter = selectedBook?.chapters.length ?? 1;

  const programInfo = (() => {
    if (config.mode !== 'program' || !selectedBook) return null;
    const from = Math.min(Math.max(1, config.chapter_from), maxChapter);
    const to = Math.min(Math.max(from, config.chapter_to), maxChapter);
    let total = 0;
    for (let c = from; c <= to; c++) total += selectedBook.chapters[c - 1];
    const today = locateDailyVerse({ ...config, chapter_from: from, chapter_to: to });
    return { total, today };
  })();

  async function handleUpload(file: File | undefined) {
    if (!file) return;
    try {
      const dataUrl = await fileToDownscaledDataUrl(file);
      if (dataUrl.length > 900_000) {
        addToast('Image trop lourde même compressée — choisis une photo plus simple.', 'error');
        return;
      }
      update('bg', dataUrl);
      addToast('Fond importé — pense à enregistrer.', 'success');
    } catch {
      addToast('Import impossible — format non supporté.', 'error');
    }
  }

  async function handleOrnamentUpload(file: File | undefined) {
    if (!file) return;
    try {
      const dataUrl = await fileToPngDataUrl(file);
      if (dataUrl.length > 900_000) {
        addToast('Ornement trop lourd — réduis le PNG avant de le réimporter.', 'error');
        return;
      }
      update('ornament', dataUrl);
      addToast('Ornement ajouté — pense à enregistrer.', 'success');
    } catch {
      addToast('Import impossible — utilise un PNG transparent.', 'error');
    }
  }

  async function handleSave() {
    setSaving(true);
    try {
      const clean: VerseDayConfig = {
        ...config,
        chapter_from: Math.min(Math.max(1, config.chapter_from), maxChapter),
        chapter_to: Math.min(Math.max(config.chapter_from, config.chapter_to), maxChapter),
        font: config.font.trim() || DEFAULT_VERSE_CONFIG.font,
        passage_length: Math.min(3, Math.max(1, config.passage_length || 1)),
      };
      await db.upsertSetting(VERSE_DAY_SETTING_KEY, JSON.stringify(clean));
      setConfig(clean);
      addToast('Verset du jour enregistré', 'success');
    } catch (err) {
      addToast('Enregistrement impossible : ' + (err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <div className="glass rounded-2xl p-6 animate-pulse h-64" />;
  }

  return (
    <div className="space-y-6">
      {/* ── En-tête ── */}
      <div className="glass rounded-2xl p-6">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent-400/10">
            <Quote className="h-5 w-5 text-accent-500" />
          </span>
          <div>
            <h2 className="text-lg font-semibold text-cream">Verset du jour</h2>
            <p className="text-xs text-muted">
              La carte du jour : fond, ornement, logo centré, bandeau « Verset du jour ».
              Un commentaire court et une citation programmée peuvent accompagner le verset ;
              la carte se partage en image sur les statuts avec un lien de retour vers le site.
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* ── Colonne réglages ── */}
        <div className="space-y-6">
          {/* Mode de lecture */}
          <div className="glass rounded-2xl p-6 space-y-4">
            <h3 className="text-sm font-semibold uppercase tracking-[0.16em] text-cream">Mode de lecture</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => update('mode', 'random')}
                className={`rounded-xl border p-4 text-left transition-colors ${
                  config.mode === 'random'
                    ? 'border-accent-400/60 bg-accent-400/10'
                    : 'border-line bg-white/[0.03] hover:border-accent-400/30'
                }`}
              >
                <Shuffle className="h-5 w-5 text-accent-500" />
                <p className="mt-2 text-sm font-semibold text-cream">Aléatoire</p>
                <p className="mt-1 text-xs text-muted">
                  Un verset différent chaque jour, tiré de toute la Bible. Mode par défaut.
                </p>
              </button>
              <button
                type="button"
                onClick={() => update('mode', 'program')}
                className={`rounded-xl border p-4 text-left transition-colors ${
                  config.mode === 'program'
                    ? 'border-accent-400/60 bg-accent-400/10'
                    : 'border-line bg-white/[0.03] hover:border-accent-400/30'
                }`}
              >
                <ListOrdered className="h-5 w-5 text-accent-500" />
                <p className="mt-2 text-sm font-semibold text-cream">Programmé</p>
                <p className="mt-1 text-xs text-muted">
                  Lecture en ordre, un verset par jour, dans le périmètre choisi.
                </p>
              </button>
            </div>

            {config.mode === 'program' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block sm:col-span-2">
                  <span className="mb-1.5 block text-xs font-medium text-muted">Livre</span>
                  <select
                    value={config.book}
                    onChange={(e) => update('book', e.target.value)}
                    className="input-surface w-full px-4 py-2.5 text-sm"
                  >
                    {BIBLE_INDEX.map((b) => (
                      <option key={b.n} value={b.name}>{b.name}</option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium text-muted">Chapitre de début</span>
                  <input
                    type="number" min={1} max={maxChapter} value={config.chapter_from}
                    onChange={(e) => update('chapter_from', Number(e.target.value) || 1)}
                    className="input-surface w-full px-4 py-2.5 text-sm"
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium text-muted">Chapitre de fin</span>
                  <input
                    type="number" min={1} max={maxChapter} value={config.chapter_to}
                    onChange={(e) => update('chapter_to', Number(e.target.value) || 1)}
                    className="input-surface w-full px-4 py-2.5 text-sm"
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="mb-1.5 block text-xs font-medium text-muted">
                    Date de départ de la lecture
                  </span>
                  <input
                    type="date"
                    value={config.start_date}
                    onChange={(e) => update('start_date', e.target.value)}
                    className="input-surface w-full px-4 py-2.5 text-sm"
                  />
                </label>
                {programInfo && (
                  <p className="text-xs text-muted sm:col-span-2">
                    Périmètre : {selectedBook?.name} {Math.min(config.chapter_from, maxChapter)}–
                    {Math.min(Math.max(config.chapter_from, config.chapter_to), maxChapter)} ·{' '}
                    {programInfo.total} versets au rythme d’un par jour.
                    Aujourd’hui : <span className="text-cream">{verseReference(programInfo.today)}</span>
                    {programInfo.total < 7 && ' — périmètre court : la lecture boucle.'}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Fond de la carte */}
          <div className="glass rounded-2xl p-6 space-y-4">
            <h3 className="text-sm font-semibold uppercase tracking-[0.16em] text-cream">Fond de la carte</h3>

            <div className="grid grid-cols-4 gap-2">
              {VERSE_DEFAULT_BACKGROUNDS.map((bg) => (
                <button
                  key={bg.id}
                  type="button"
                  title={bg.label}
                  onClick={() => update('bg', bg.id)}
                  className={`relative aspect-square overflow-hidden rounded-lg border-2 transition-colors ${
                    config.bg === bg.id ? 'border-accent-400' : 'border-transparent hover:border-accent-400/40'
                  }`}
                >
                  <img src={bg.src} alt={bg.label} className="h-full w-full object-cover" loading="lazy" />
                  {config.bg === bg.id && (
                    <span className="absolute inset-0 bg-accent-400/20" />
                  )}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-xs text-muted">
                <input
                  type="color"
                  value={resolveColorValue(config.bg)}
                  onChange={(e) => update('bg', `color:${e.target.value}`)}
                  className="h-8 w-10 cursor-pointer rounded border border-line bg-transparent"
                />
                Couleur unie
              </label>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="btn-ghost flex items-center gap-2 px-3 py-2 text-[11px] uppercase tracking-[0.12em]"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                Importer une photo
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => { void handleUpload(e.target.files?.[0]); e.target.value = ''; }}
              />
            </div>

            {isCustomBg(config.bg) && (
              <div className="flex items-center gap-3">
                <img
                  src={config.bg}
                  alt="Fond importé"
                  className="h-14 w-14 rounded-lg object-cover border border-line"
                />
                <button
                  type="button"
                  onClick={() => update('bg', 'default:1')}
                  className="btn-ghost flex items-center gap-2 px-3 py-2 text-[11px] uppercase tracking-[0.12em]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Retirer l’import
                </button>
              </div>
            )}

            {/* Overlay unique */}
            <div className="space-y-2 border-t border-line pt-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted">Overlay unique (lisibilité du texte)</span>
                <span className="text-xs text-cream">{config.overlay_opacity}%</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {OVERLAY_PRESETS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    title={c}
                    onClick={() => update('overlay_color', c)}
                    className={`h-7 w-7 rounded-full border-2 ${
                      config.overlay_color.toLowerCase() === c ? 'border-accent-400' : 'border-white/20'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
                <input
                  type="color"
                  value={normalizeHex(config.overlay_color, '#070932')}
                  onChange={(e) => update('overlay_color', e.target.value)}
                  className="h-7 w-9 cursor-pointer rounded border border-line bg-transparent"
                  title="Couleur d’overlay personnalisée"
                />
              </div>
              <input
                type="range"
                min={0}
                max={95}
                value={config.overlay_opacity}
                onChange={(e) => update('overlay_opacity', Number(e.target.value))}
                className="w-full accent-[rgb(var(--accent-red-rgb))]"
              />
            </div>
          </div>

          {/* Composition des calques */}
          <div className="glass rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-accent-500" />
              <h3 className="text-sm font-semibold uppercase tracking-[0.16em] text-cream">
                Composition des calques
              </h3>
            </div>
            <p className="text-[11px] leading-relaxed text-muted">
              Déplace et redimensionne chaque élément comme sur une affiche.
              Les réglages s’appliquent à l’aperçu et à l’image partagée.
            </p>

            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
              {LAYER_CONTROLS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveLayer(item.id)}
                  className={`px-2 py-2 text-[10px] font-semibold uppercase tracking-[0.1em] transition-colors ${
                    item.id === layer.id
                      ? 'border border-accent-400/60 bg-accent-400/10 text-cream'
                      : 'border border-line bg-white/[0.03] text-muted hover:text-cream'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <p className="text-[11px] text-muted">{layer.hint}</p>

            <div className="space-y-4 border-t border-line pt-4">
              {[
                { label: layer.xLabel, key: layer.x, min: layer.rangeX[0], max: layer.rangeX[1] },
                { label: layer.yLabel, key: layer.y, min: layer.rangeY[0], max: layer.rangeY[1] },
                { label: layer.scaleLabel, key: layer.scale, min: layer.rangeScale[0], max: layer.rangeScale[1] },
              ].map((control) => (
                <label key={control.key} className="block">
                  <span className="flex items-center justify-between text-xs font-medium text-muted">
                    {control.label}
                    <span className="text-cream">{config[control.key]}%</span>
                  </span>
                  <input
                    type="range"
                    min={control.min}
                    max={control.max}
                    value={config[control.key]}
                    onChange={(e) => updateNumber(control.key, Number(e.target.value))}
                    className="mt-2 w-full accent-[rgb(var(--accent-red-rgb))]"
                  />
                </label>
              ))}

              {layer.id === 'ornament' && (
                <label className="block border-t border-line pt-4">
                  <span className="flex items-center justify-between text-xs font-medium text-muted">
                    Fondu linéaire du bas vers le haut
                    <span className="text-cream">{config.ornament_fade}%</span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={config.ornament_fade}
                    onChange={(e) => updateNumber('ornament_fade', Number(e.target.value))}
                    className="mt-2 w-full accent-[rgb(var(--accent-red-rgb))]"
                  />
                  <span className="mt-1.5 block text-[10px] leading-relaxed text-muted">
                    Le bas du PNG devient transparent et se fond dans la photo.
                    Utile pour un aiguillage, une arabesque ou un filigrane.
                  </span>
                </label>
              )}
            </div>

            <button
              type="button"
              onClick={resetLayer}
              className="btn-ghost inline-flex items-center gap-2 px-3 py-2 text-[10px] uppercase tracking-[0.12em]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Réinitialiser ce calque
            </button>
          </div>

          {/* Police & couleurs */}
          <div className="glass rounded-2xl p-6 space-y-4">
            <h3 className="text-sm font-semibold uppercase tracking-[0.16em] text-cream">Police & couleurs</h3>

            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-muted">
                Police de la carte (toute famille installée ou Google Font)
              </span>
              <input
                type="text"
                list="verse-fonts"
                value={config.font}
                maxLength={48}
                placeholder="Ex. Playfair Display, Poppins, Georgia…"
                onChange={(e) => update('font', e.target.value)}
                className="input-surface w-full px-4 py-2.5 text-sm"
                style={{ fontFamily: `"${config.font}", Georgia, serif` }}
              />
              <datalist id="verse-fonts">
                {VERSE_FONT_SUGGESTIONS.map((f) => <option key={f} value={f} />)}
              </datalist>
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex items-center justify-between gap-3 rounded-xl border border-line bg-white/[0.03] px-4 py-3">
                <span className="text-xs font-medium text-muted">Couleur du texte</span>
                <span className="flex items-center gap-2">
                  <span className="text-[11px] uppercase text-cream">{config.text_color}</span>
                  <input
                    type="color"
                    value={normalizeHex(config.text_color, '#ffffff')}
                    onChange={(e) => update('text_color', e.target.value)}
                    className="h-8 w-10 cursor-pointer rounded border border-line bg-transparent"
                  />
                </span>
              </label>
              <label className="flex items-center justify-between gap-3 rounded-xl border border-line bg-white/[0.03] px-4 py-3">
                <span className="text-xs font-medium text-muted">Guillemets & surlignage</span>
                <span className="flex items-center gap-2">
                  <span className="text-[11px] uppercase text-cream">{config.accent_color}</span>
                  <input
                    type="color"
                    value={normalizeHex(config.accent_color, '#4f7cff')}
                    onChange={(e) => update('accent_color', e.target.value)}
                    className="h-8 w-10 cursor-pointer rounded border border-line bg-transparent"
                  />
                </span>
              </label>
            </div>

            <div className="border-t border-line pt-4">
              <span className="mb-2 block text-xs font-medium text-muted">
                Longueur du passage aléatoire
              </span>
              <div className="flex gap-2">
                {[1, 2, 3].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => update('passage_length', n)}
                    className={`flex-1 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                      config.passage_length === n
                        ? 'border-accent-400/60 bg-accent-400/10 text-cream'
                        : 'border-line bg-white/[0.03] text-muted hover:border-accent-400/30'
                    }`}
                  >
                    {n} verset{n > 1 ? 's' : ''}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[11px] text-muted">
                En mode aléatoire : 2 ou 3 versets consécutifs, référence du type
                «&nbsp;Jean 8:49-51&nbsp;». Le mode programmé lit un verset par jour.
              </p>
            </div>
          </div>

          {/* Signature */}
          <div className="glass rounded-2xl p-6 space-y-3">
            <h3 className="text-sm font-semibold uppercase tracking-[0.16em] text-cream">Signature (facultatif)</h3>
            <input
              type="text"
              value={config.signature}
              maxLength={60}
              placeholder="Ex. Pst Josué R. Kazadi"
              onChange={(e) => update('signature', e.target.value)}
              className="input-surface w-full px-4 py-2.5 text-sm"
            />
            <p className="text-xs text-muted">
              Apparaît sous la référence du verset, sur la carte et sur l’image partagée.
            </p>
          </div>

          {/* Commentaire & citation programmée */}
          <div className="glass rounded-2xl p-6 space-y-4">
            <h3 className="text-sm font-semibold uppercase tracking-[0.16em] text-cream">Commentaire & citation</h3>

            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-muted">
                Commentaire court (facultatif)
              </span>
              <textarea
                rows={2}
                maxLength={160}
                value={config.note}
                placeholder="Ex. Une parole pour tenir ferme cette semaine…"
                onChange={(e) => update('note', e.target.value)}
                className="input-surface w-full resize-y px-4 py-2.5 text-sm"
              />
              <span className="mt-1.5 block text-[11px] text-muted">
                {config.note.length}/160 · s’affiche sous la référence, sur la carte et l’image partagée.
              </span>
            </label>

            <div className="space-y-3 border-t border-line pt-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-muted">
                  Citation programmée (remplace le verset)
                </span>
                {config.citation && (
                  <button
                    type="button"
                    onClick={() => update('citation', '')}
                    className="flex items-center gap-1.5 text-[11px] uppercase tracking-[0.1em] text-muted hover:text-cream"
                  >
                    <Trash2 className="h-3 w-3" /> Retirer
                  </button>
                )}
              </div>
              <textarea
                rows={3}
                maxLength={600}
                value={config.citation}
                placeholder="Texte affiché à la place du verset pendant la plage de dates…"
                onChange={(e) => update('citation', e.target.value)}
                className="input-surface w-full resize-y px-4 py-2.5 text-sm"
              />
              <input
                type="text"
                maxLength={60}
                value={config.citation_ref}
                placeholder="Référence (ex. Michée 1:1)"
                onChange={(e) => update('citation_ref', e.target.value)}
                className="input-surface w-full px-4 py-2.5 text-sm"
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium text-muted">Du</span>
                  <input
                    type="date"
                    value={config.citation_from}
                    onChange={(e) => update('citation_from', e.target.value)}
                    className="input-surface w-full px-4 py-2.5 text-sm"
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium text-muted">Au</span>
                  <input
                    type="date"
                    value={config.citation_to}
                    onChange={(e) => update('citation_to', e.target.value)}
                    className="input-surface w-full px-4 py-2.5 text-sm"
                  />
                </label>
              </div>
              <p className="text-[11px] text-muted">
                {config.citation.trim()
                  ? citationActive(config)
                    ? 'La citation remplace le verset aujourd’hui.'
                    : 'La citation est enregistrée mais n’est pas active aujourd’hui : le verset reprend son cours.'
                  : 'Sans citation, le verset choisi garde sa place tous les jours. À la fin de la plage, le verset aléatoire reprend automatiquement.'}
              </p>
            </div>
          </div>

          {/* Bandeau & ornement */}
          <div className="glass rounded-2xl p-6 space-y-4">
            <h3 className="text-sm font-semibold uppercase tracking-[0.16em] text-cream">Bandeau & ornement</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1.5 block text-xs font-medium text-muted">Libellé du bandeau</span>
                <input
                  type="text"
                  maxLength={40}
                  value={config.ribbon_label}
                  onChange={(e) => update('ribbon_label', e.target.value)}
                  className="input-surface w-full px-4 py-2.5 text-sm"
                />
              </label>
              <label className="flex items-center justify-between gap-3 rounded-xl border border-line bg-white/[0.03] px-4 py-3">
                <span className="text-xs font-medium text-muted">Couleur du bandeau</span>
                <span className="flex items-center gap-2">
                  <span className="text-[11px] uppercase text-cream">{config.ribbon_color}</span>
                  <input
                    type="color"
                    value={normalizeHex(config.ribbon_color, '#0b1f4d')}
                    onChange={(e) => update('ribbon_color', e.target.value)}
                    className="h-8 w-10 cursor-pointer rounded border border-line bg-transparent"
                  />
                </span>
              </label>
            </div>

            <div className="space-y-3 border-t border-line pt-4">
              <span className="block text-xs font-medium text-muted">
                Ornement PNG transparent (facultatif)
              </span>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => ornamentRef.current?.click()}
                  className="btn-ghost flex items-center gap-2 px-3 py-2 text-[11px] uppercase tracking-[0.12em]"
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  {config.ornament ? 'Remplacer' : 'Importer un PNG'}
                </button>
                <input
                  ref={ornamentRef}
                  type="file"
                  accept="image/png,image/webp"
                  className="hidden"
                  onChange={(e) => { void handleOrnamentUpload(e.target.files?.[0]); e.target.value = ''; }}
                />
                {config.ornament && (
                  <>
                    <img
                      src={config.ornament}
                      alt="Ornement"
                      className="h-12 w-12 rounded-lg border border-line bg-white/10 object-contain"
                    />
                    <button
                      type="button"
                      onClick={() => update('ornament', '')}
                      className="flex items-center gap-1.5 text-[11px] uppercase tracking-[0.1em] text-muted hover:text-cream"
                    >
                      <Trash2 className="h-3 w-3" /> Retirer
                    </button>
                  </>
                )}
              </div>
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted">Opacité de l’ornement</span>
                  <span className="text-xs text-cream">{config.ornament_opacity}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={80}
                  value={config.ornament_opacity}
                  onChange={(e) => update('ornament_opacity', Number(e.target.value))}
                  className="mt-2 w-full accent-[rgb(var(--accent-red-rgb))]"
                />
              </div>
              <p className="text-[11px] text-muted">
                Le PNG est posé sur le fond, sous le texte : aiguillage, arabesque ou filigrane.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="btn-gold flex w-full items-center justify-center gap-2 py-3 text-sm disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Enregistrement…' : 'Enregistrer le verset du jour'}
          </button>
        </div>

        {/* ── Colonne aperçu ── */}
        <div className="space-y-4">
          <div className="glass rounded-2xl p-6">
            <h3 className="text-sm font-semibold uppercase tracking-[0.16em] text-cream">Aperçu — carte d’aujourd’hui</h3>
            <p className="mt-1 text-xs text-muted">
              Exactement ce que les visiteurs voient sur l’accueil et ce qui sera publié en statut.
            </p>
            <div className="mt-5">
              {preview ? (
                <VerseCardVisual verse={preview} config={config} />
              ) : (
                <div className="animate-pulse rounded-3xl bg-white/5" style={{ aspectRatio: '4 / 5' }} />
              )}
            </div>
            {preview && (
              <p className="mt-3 text-center text-xs text-muted">
                {preview.mode === 'citation'
                  ? 'Citation programmée'
                  : `Mode ${preview.mode === 'random' ? 'aléatoire' : 'programmé'}`}
                {preview.reference && <> · <span className="text-cream">{preview.reference}</span></>}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function isCustomBg(bg: string): boolean {
  return !bg.startsWith('default:') && !bg.startsWith('color:');
}

function resolveColorValue(bg: string): string {
  if (bg.startsWith('color:')) return normalizeHex(bg.slice(6), '#070932');
  return '#070932';
}

function normalizeHex(value: string, fallback: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;
}

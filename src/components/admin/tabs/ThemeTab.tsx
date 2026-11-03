import { useState, useEffect, useCallback } from 'react';
import { db } from '../../../lib/supabase';
import { useToast } from '../../../contexts/ToastContext';
import { useDynamicTheme, applyPalette, loadThemeFonts } from '../../../contexts/DynamicTheme';
import { Save, RotateCcw, Palette, Type, RectangleHorizontal, Square, Minus, Maximize, Loader2, Sparkles } from 'lucide-react';
import type { ThemeSettings, ButtonStyle, CardStyle, BorderRadius } from '../../../types';

// ─── Defaults ───────────────────────────────────────────────────
// « default » = charte en ligne intacte (Bebas Neue + Poppins, boutons
// et verres actuels). La charte repose sur le logo : rouge #E3221F,
// marine #070932, accent bleu pâle #D8E3FB.
const DEFAULT_THEME: ThemeSettings = {
  id: 1,
  primary_color: '#E3221F',
  secondary_color: '#070932',
  accent_color: '#D8E3FB',
  button_style: 'default',
  card_style: 'default',
  border_radius: 'default',
  title_font: 'default',
  body_font: 'default',
  updated_at: new Date().toISOString(),
};

// ─── Color presets ─────────────────────────────────────────────
interface ColorPreset {
  name: string;
  primary: string;
  secondary: string;
  accent: string;
  preview: string[]; // 3 color swatches
}

const COLOR_PRESETS: ColorPreset[] = [
  {
    name: 'Conquête (défaut)',
    primary: '#E3221F',
    secondary: '#070932',
    accent: '#D8E3FB',
    preview: ['#E3221F', '#070932', '#D8E3FB'],
  },
  {
    name: 'Bleu Royal',
    primary: '#3056D3',
    secondary: '#0A1128',
    accent: '#C7D7FB',
    preview: ['#3056D3', '#0A1128', '#C7D7FB'],
  },
  {
    name: 'Bleu Ciel',
    primary: '#0E7EC7',
    secondary: '#0B2949',
    accent: '#CDE8FC',
    preview: ['#0E7EC7', '#0B2949', '#CDE8FC'],
  },
  {
    name: 'Violet Spirituel',
    primary: '#6D28D9',
    secondary: '#17123B',
    accent: '#D9C9FD',
    preview: ['#6D28D9', '#17123B', '#D9C9FD'],
  },
  {
    name: 'Vert Éternel',
    primary: '#047857',
    secondary: '#062E23',
    accent: '#C6F2DD',
    preview: ['#047857', '#062E23', '#C6F2DD'],
  },
  {
    name: 'Or & Noir',
    primary: '#C9A227',
    secondary: '#12100C',
    accent: '#F6E7B2',
    preview: ['#C9A227', '#12100C', '#F6E7B2'],
  },
  {
    name: 'Rose Grâce',
    primary: '#BE185D',
    secondary: '#2A0E22',
    accent: '#FBD0E3',
    preview: ['#BE185D', '#2A0E22', '#FBD0E3'],
  },
  {
    name: 'Gris Moderne',
    primary: '#3F4A5A',
    secondary: '#10151D',
    accent: '#D3DAE3',
    preview: ['#3F4A5A', '#10151D', '#D3DAE3'],
  },
];

// ─── Font catalogues ────────────────────────────────────────────
// Familles premium, toutes lisibles en grand comme en corps de texte.
// « default » = charte actuelle (Bebas Neue en titres, Poppins en corps) :
// aucune police supplémentaire n'est chargée et le site reste tel quel.
interface FontOption {
  value: string;
  label: string;
  css: string;
}

const TITLE_FONTS: FontOption[] = [
  { value: 'default', label: 'Charte actuelle — Bebas Neue', css: "'Bebas Neue', sans-serif" },
  { value: 'Playfair Display', label: 'Playfair Display', css: "'Playfair Display', serif" },
  { value: 'Cormorant Garamond', label: 'Cormorant Garamond', css: "'Cormorant Garamond', serif" },
  { value: 'Marcellus', label: 'Marcellus', css: "'Marcellus', serif" },
  { value: 'DM Serif Display', label: 'DM Serif Display', css: "'DM Serif Display', serif" },
  { value: 'Fraunces', label: 'Fraunces', css: "'Fraunces', serif" },
];

const BODY_FONTS: FontOption[] = [
  { value: 'default', label: 'Charte actuelle — Poppins', css: "'Poppins', sans-serif" },
  { value: 'DM Sans', label: 'DM Sans', css: "'DM Sans', sans-serif" },
  { value: 'Outfit', label: 'Outfit', css: "'Outfit', sans-serif" },
  { value: 'Manrope', label: 'Manrope', css: "'Manrope', sans-serif" },
  { value: 'Inter', label: 'Inter', css: "'Inter', sans-serif" },
  { value: 'Source Sans 3', label: 'Source Sans 3', css: "'Source Sans 3', sans-serif" },
];

// ─── Border-radius map ──────────────────────────────────────────
const RADIUS_MAP: Record<BorderRadius, string> = {
  default: '—', // inutilisé : « Charte actuelle » retire la variable
  none: '0px',
  small: '4px',
  medium: '12px',
  large: '20px',
  full: '9999px',
};

const RADIUS_LABELS: Record<BorderRadius, string> = {
  default: 'Charte actuelle',
  none: 'Aucun',
  small: 'Petit',
  medium: 'Moyen',
  large: 'Grand',
  full: 'Complet',
};

// ─── Button style config ────────────────────────────────────────
const BUTTON_STYLES: { value: ButtonStyle; label: string }[] = [
  { value: 'default', label: 'Charte actuelle' },
  { value: 'pill', label: 'Pillule' },
  { value: 'rounded', label: 'Arrondi' },
  { value: 'sharp', label: 'Carré' },
  { value: 'outline', label: 'Contour' },
  { value: 'gradient', label: 'Dégradé' },
];

// ─── Card style config ──────────────────────────────────────────
const CARD_STYLES: { value: CardStyle; label: string }[] = [
  { value: 'default', label: 'Charte actuelle' },
  { value: 'glass', label: 'Verre' },
  { value: 'flat', label: 'Plat' },
  { value: 'bordered', label: 'Bordé' },
  { value: 'shadowed', label: 'Ombré' },
  { value: 'glass-bordered', label: 'Verre bordé' },
];

// ─── CSS custom properties applier ──────────────────────────────
/* Miroir des gardes de DynamicTheme.applyTheme : « default » retire la
   variable pour que la charte en ligne reste intacte, et seules les
   polices réellement choisies sont chargées. */
function applyThemeToDOM(settings: ThemeSettings): void {
  const style = document.documentElement.style;

  applyPalette(style, settings);

  style.setProperty('--custom-primary', settings.primary_color);
  style.setProperty('--custom-secondary', settings.secondary_color);
  style.setProperty('--custom-accent', settings.accent_color);
  if (settings.button_style === 'default') style.removeProperty('--custom-btn-style');
  else style.setProperty('--custom-btn-style', settings.button_style);
  if (settings.card_style === 'default') style.removeProperty('--custom-card-style');
  else style.setProperty('--custom-card-style', settings.card_style);
  if (settings.border_radius === 'default') style.removeProperty('--custom-radius');
  else style.setProperty('--custom-radius', RADIUS_MAP[settings.border_radius]);
  if (settings.title_font === 'default') style.removeProperty('--custom-title-font');
  else style.setProperty('--custom-title-font', settings.title_font);
  if (settings.body_font === 'default') style.removeProperty('--custom-body-font');
  else style.setProperty('--custom-body-font', settings.body_font);
  style.setProperty('--custom-theme-active', '1');

  const fontsToLoad: string[] = [];
  if (settings.title_font !== 'default') fontsToLoad.push(settings.title_font);
  if (settings.body_font !== 'default') fontsToLoad.push(settings.body_font);
  loadThemeFonts(fontsToLoad);
}

// ─── Helper: get button preview classes ─────────────────────────
function getButtonPreviewClasses(style: ButtonStyle): string {
  const base = 'px-5 py-2 text-sm font-medium transition-all';
  switch (style) {
    case 'default': // charte en ligne : angle droit, aplat brand
      return `${base} rounded-none bg-evangile-600 text-white hover:brightness-110`;
    case 'pill':
      return `${base} rounded-full bg-gradient-to-r from-evangile-400 to-accent-700 text-charcoal-900 hover:from-evangile-300 hover:to-evangile-600`;
    case 'rounded':
      return `${base} rounded-xl bg-gradient-to-r from-evangile-400 to-accent-700 text-charcoal-900 hover:from-evangile-300 hover:to-evangile-600`;
    case 'sharp':
      return `${base} rounded-none bg-gradient-to-r from-evangile-400 to-accent-700 text-charcoal-900 hover:from-evangile-300 hover:to-evangile-600`;
    case 'outline':
      return `${base} rounded-full border-2 border-evangile-600 text-accent-400 bg-transparent hover:bg-accent-400/10`;
    case 'gradient':
      return `${base} rounded-full bg-gradient-to-r from-evangile-300 via-evangile-600 to-accent-700 text-charcoal-900 hover:from-evangile-200 hover:via-evangile-500 hover:to-evangile-600`;
    default:
      return base;
  }
}

// ─── Helper: get card preview classes ───────────────────────────
function getCardPreviewClasses(style: CardStyle): string {
  switch (style) {
    case 'default': // charte en ligne = verre
    case 'glass':
      return 'glass p-4 text-sm';
    case 'flat':
      return 'bg-white/5 rounded-2xl p-4 text-sm';
    case 'bordered':
      return 'border border-accent-400/30 rounded-2xl p-4 text-sm';
    case 'shadowed':
      return 'bg-white/5 rounded-2xl shadow-lg shadow-black/20 p-4 text-sm';
    case 'glass-bordered':
      return 'glass border border-accent-400/30 rounded-2xl p-4 text-sm';
    default:
      return 'glass p-4 text-sm';
  }
}

// ─── Component ──────────────────────────────────────────────────
export function ThemeTab() {
  const { addToast } = useToast();
  const { applyTheme, resetTheme } = useDynamicTheme();

  const [localSettings, setLocalSettings] = useState<ThemeSettings>(DEFAULT_THEME);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [fontsLoaded, setFontsLoaded] = useState(false);

  // ── Fetch existing settings on mount ──────────────────────────
  useEffect(() => {
    let cancelled = false;

    async function loadSettings() {
      setLoading(true);
      try {
        const settings = await db.getThemeSettings();
        if (cancelled) return;
        if (settings) {
          setLocalSettings(settings);
          applyThemeToDOM(settings);
        } else {
          applyThemeToDOM(DEFAULT_THEME);
        }
      } catch {
        // Use defaults silently
        if (!cancelled) {
          applyThemeToDOM(DEFAULT_THEME);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadSettings();
    return () => { cancelled = true; };
  }, []);

  // ── Live preview: apply on every change ───────────────────────
  useEffect(() => {
    if (!loading) {
      applyThemeToDOM(localSettings);
    }
  }, [localSettings, loading]);

  // ── Font loading state ────────────────────────────────────────
  useEffect(() => {
    // Mark fonts as loaded once the Google Fonts link resolves
    const checkFonts = () => {
      document.fonts.ready.then(() => setFontsLoaded(true));
    };

    if (document.fonts) {
      checkFonts();
    } else {
      setFontsLoaded(true);
    }
  }, [localSettings.title_font, localSettings.body_font]);

  // ── Updaters ──────────────────────────────────────────────────
  const updateField = useCallback(<K extends keyof ThemeSettings>(key: K, value: ThemeSettings[K]) => {
    setLocalSettings((prev: ThemeSettings) => ({ ...prev, [key]: value }));
  }, []);

  // ── Save handler ──────────────────────────────────────────────
  const handleSave = useCallback(async () => {
    setSaving(true);
    try {
      await db.updateThemeSettings(localSettings);
      // Apply immediately to the shared DynamicTheme context so all pages reflect changes
      applyTheme(localSettings);
      addToast('Thème sauvegardé avec succès', 'success');
    } catch {
      addToast('Erreur lors de la sauvegarde du thème', 'error');
    } finally {
      setSaving(false);
    }
  }, [localSettings, addToast, applyTheme]);

  // ── Reset handler ─────────────────────────────────────────────
  const handleReset = useCallback(async () => {
    setSaving(true);
    try {
      await db.updateThemeSettings(DEFAULT_THEME);
      setLocalSettings(DEFAULT_THEME);
      applyTheme(DEFAULT_THEME);
      resetTheme();
      addToast('Thème réinitialisé aux valeurs par défaut', 'info');
    } catch {
      addToast('Erreur lors de la réinitialisation', 'error');
    } finally {
      setSaving(false);
    }
  }, [addToast, applyTheme, resetTheme]);

  // ── Loading state ─────────────────────────────────────────────
  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-8 w-8 animate-spin text-accent-400" />
        <span className="ml-3 text-muted">Chargement des paramètres de thème…</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* ─── Section 1: Couleurs ──────────────────────────────── */}
      <section className="glass rounded-2xl p-6">
        <div className="flex items-center gap-2 mb-5">
          <Palette className="h-5 w-5 text-accent-400" />
          <h2 className="font-serif text-xl font-semibold text-cream">Couleurs</h2>
        </div>

        {/* ── Presets ── */}
        <div className="mb-6">
          <div className="flex items-center gap-2 mb-3">
            <Sparkles className="h-4 w-4 text-cream/50" />
            <label className="text-sm font-medium text-cream/70">Modèles de couleurs</label>
          </div>
          <p className="mb-3 text-xs text-muted">
            La couleur principale colore filets, libellés et boutons ; la
            secondaire, les fonds marine ; l&apos;accent, les teintes douces.
            Enregistrez pour appliquer au site public.
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {COLOR_PRESETS.map((preset) => {
              const isActive =
                localSettings.primary_color === preset.primary &&
                localSettings.secondary_color === preset.secondary;
              return (
                <button
                  key={preset.name}
                  type="button"
                  onClick={() => {
                    updateField('primary_color', preset.primary);
                    updateField('secondary_color', preset.secondary);
                    updateField('accent_color', preset.accent);
                  }}
                  className={`rounded-xl border p-3 text-left transition-all ${
                    isActive
                      ? 'border-evangile-500 bg-accent-400/10'
                      : 'border-white/5 bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="flex gap-1 mb-2">
                    {preset.preview.map((c, i) => (
                      <div
                        key={i}
                        className="h-5 flex-1 rounded-md"
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                  <p className={`text-[11px] font-medium truncate ${isActive ? 'text-accent-300' : 'text-cream/60'}`}>
                    {preset.name}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
          {/* Primary color */}
          <div>
            <label className="block text-sm font-medium text-cream/80 mb-2">
              Couleur primaire
            </label>
            <div className="flex items-center gap-3">
              <input
                type="color"
                value={localSettings.primary_color}
                onChange={(e) => updateField('primary_color', e.target.value)}
                className="h-10 w-14 rounded-lg cursor-pointer border border-line bg-transparent [&::-webkit-color-swatch-wrapper]:p-1 [&::-webkit-color-swatch]:rounded-md [&::-webkit-color-swatch]:border-none"
              />
              <input
                type="text"
                value={localSettings.primary_color}
                onChange={(e) => {
                  const v = e.target.value;
                  if (/^#[0-9a-fA-F]{0,6}$/.test(v)) {
                    updateField('primary_color', v);
                  }
                }}
                onBlur={(e) => {
                  let v = e.target.value;
                  if (!v.startsWith('#')) v = '#' + v;
                  if (/^#[0-9a-fA-F]{6}$/.test(v)) {
                    updateField('primary_color', v);
                  } else {
                    updateField('primary_color', localSettings.primary_color);
                  }
                }}
                className="input-surface w-full px-4 py-2.5 text-sm font-mono"
                maxLength={7}
              />
            </div>
          </div>

          {/* Secondary color */}
          <div>
            <label className="block text-sm font-medium text-cream/80 mb-2">
              Couleur secondaire
            </label>
            <div className="flex items-center gap-3">
              <input
                type="color"
                value={localSettings.secondary_color}
                onChange={(e) => updateField('secondary_color', e.target.value)}
                className="h-10 w-14 rounded-lg cursor-pointer border border-line bg-transparent [&::-webkit-color-swatch-wrapper]:p-1 [&::-webkit-color-swatch]:rounded-md [&::-webkit-color-swatch]:border-none"
              />
              <input
                type="text"
                value={localSettings.secondary_color}
                onChange={(e) => {
                  const v = e.target.value;
                  if (/^#[0-9a-fA-F]{0,6}$/.test(v)) {
                    updateField('secondary_color', v);
                  }
                }}
                onBlur={(e) => {
                  let v = e.target.value;
                  if (!v.startsWith('#')) v = '#' + v;
                  if (/^#[0-9a-fA-F]{6}$/.test(v)) {
                    updateField('secondary_color', v);
                  } else {
                    updateField('secondary_color', localSettings.secondary_color);
                  }
                }}
                className="input-surface w-full px-4 py-2.5 text-sm font-mono"
                maxLength={7}
              />
            </div>
          </div>

          {/* Accent color */}
          <div>
            <label className="block text-sm font-medium text-cream/80 mb-2">
              Couleur d&apos;accent
            </label>
            <div className="flex items-center gap-3">
              <input
                type="color"
                value={localSettings.accent_color}
                onChange={(e) => updateField('accent_color', e.target.value)}
                className="h-10 w-14 rounded-lg cursor-pointer border border-line bg-transparent [&::-webkit-color-swatch-wrapper]:p-1 [&::-webkit-color-swatch]:rounded-md [&::-webkit-color-swatch]:border-none"
              />
              <input
                type="text"
                value={localSettings.accent_color}
                onChange={(e) => {
                  const v = e.target.value;
                  if (/^#[0-9a-fA-F]{0,6}$/.test(v)) {
                    updateField('accent_color', v);
                  }
                }}
                onBlur={(e) => {
                  let v = e.target.value;
                  if (!v.startsWith('#')) v = '#' + v;
                  if (/^#[0-9a-fA-F]{6}$/.test(v)) {
                    updateField('accent_color', v);
                  } else {
                    updateField('accent_color', localSettings.accent_color);
                  }
                }}
                className="input-surface w-full px-4 py-2.5 text-sm font-mono"
                maxLength={7}
              />
            </div>
          </div>
        </div>

        {/* Color preview strip */}
        <div className="mt-5 flex gap-1 rounded-xl overflow-hidden h-10">
          <div
            className="flex-1 transition-colors duration-300"
            style={{ backgroundColor: localSettings.primary_color }}
            title="Primaire"
          />
          <div
            className="flex-1 transition-colors duration-300"
            style={{ backgroundColor: localSettings.secondary_color }}
            title="Secondaire"
          />
          <div
            className="flex-1 transition-colors duration-300"
            style={{ backgroundColor: localSettings.accent_color }}
            title="Accent"
          />
        </div>
        <div className="mt-1.5 flex gap-1">
          <span className="flex-1 text-center text-[10px] text-muted">Primaire</span>
          <span className="flex-1 text-center text-[10px] text-muted">Secondaire</span>
          <span className="flex-1 text-center text-[10px] text-muted">Accent</span>
        </div>

      </section>

      {/* ─── Section 2: Style des boutons ────────────────────── */}
      <section className="glass rounded-2xl p-6">
        <div className="flex items-center gap-2 mb-5">
          <RectangleHorizontal className="h-5 w-5 text-accent-400" />
          <h2 className="font-serif text-xl font-semibold text-cream">Style des boutons</h2>
        </div>

        <p className="mb-4 text-xs text-muted">
          « Charte actuelle » conserve le site tel qu&apos;il est en ligne :
          boutons à angles droits sur aplat rouge et cartes en verre dépoli.
          Les autres styles s&apos;appliquent à tout le site après enregistrement.
        </p>
        <div className="flex flex-wrap gap-4">
          {BUTTON_STYLES.map(({ value, label }) => {
            const isSelected = localSettings.button_style === value;
            return (
              <button
                key={value}
                type="button"
                onClick={() => updateField('button_style', value)}
                className={`flex flex-col items-center gap-2 focus:outline-none ${
                  isSelected ? 'scale-105' : 'opacity-70 hover:opacity-100'
                } transition-all duration-200`}
              >
                <div
                  className={`p-1 rounded-xl transition-all duration-200 ${
                    isSelected
                      ? 'ring-2 ring-accent-500 ring-offset-2 ring-offset-bg'
                      : 'hover:ring-1 hover:ring-accent-500/40'
                  }`}
                >
                  <span className={getButtonPreviewClasses(value)}>
                    Exemple
                  </span>
                </div>
                <span
                  className={`text-xs font-medium transition-colors ${
                    isSelected ? 'text-accent-400' : 'text-muted'
                  }`}
                >
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* ─── Section 3: Style des cartes ─────────────────────── */}
      <section className="glass rounded-2xl p-6">
        <div className="flex items-center gap-2 mb-5">
          <Square className="h-5 w-5 text-accent-400" />
          <h2 className="font-serif text-xl font-semibold text-cream">Style des cartes</h2>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
          {CARD_STYLES.map(({ value, label }) => {
            const isSelected = localSettings.card_style === value;
            return (
              <button
                key={value}
                type="button"
                onClick={() => updateField('card_style', value)}
                className={`flex flex-col items-center gap-2 text-left focus:outline-none transition-all duration-200 ${
                  isSelected ? 'scale-[1.02]' : 'opacity-70 hover:opacity-100'
                }`}
              >
                <div
                  className={`w-full transition-all duration-200 ${
                    isSelected
                      ? 'ring-2 ring-accent-500 ring-offset-2 ring-offset-bg rounded-2xl'
                      : ''
                  }`}
                >
                  <div className={getCardPreviewClasses(value)}>
                    <div className="h-2 w-10 bg-accent-400/30 rounded mb-2" />
                    <div className="h-1.5 w-full bg-cream/10 rounded mb-1" />
                    <div className="h-1.5 w-3/4 bg-cream/10 rounded mb-1" />
                    <div className="h-1.5 w-1/2 bg-cream/10 rounded" />
                  </div>
                </div>
                <span
                  className={`text-xs font-medium transition-colors ${
                    isSelected ? 'text-accent-400' : 'text-muted'
                  }`}
                >
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* ─── Section 4: Rayon de bordure ─────────────────────── */}
      <section className="glass rounded-2xl p-6">
        <div className="flex items-center gap-2 mb-5">
          <div className="flex items-center gap-1">
            <Minus className="h-5 w-5 text-accent-400" />
            <Maximize className="h-5 w-5 text-accent-400" />
          </div>
          <h2 className="font-serif text-xl font-semibold text-cream">Rayon de bordure</h2>
        </div>

        <div className="flex flex-wrap gap-4">
          {(Object.keys(RADIUS_MAP) as BorderRadius[]).map((radius) => {
            const isSelected = localSettings.border_radius === radius;
            return (
              <button
                key={radius}
                type="button"
                onClick={() => updateField('border_radius', radius)}
                className={`flex flex-col items-center gap-2 focus:outline-none transition-all duration-200 ${
                  isSelected ? 'scale-105' : 'opacity-70 hover:opacity-100'
                }`}
              >
                <div
                  className={`h-16 w-16 bg-gradient-to-br from-accent-600/20 to-accent-700/20 border border-accent-400/40 transition-all duration-200 ${
                    isSelected
                      ? 'ring-2 ring-accent-500 ring-offset-2 ring-offset-bg'
                      : ''
                  }`}
                  style={{ borderRadius: radius === 'default' ? '2px' : RADIUS_MAP[radius] }}
                />
                <span
                  className={`text-xs font-medium transition-colors ${
                    isSelected ? 'text-accent-400' : 'text-muted'
                  }`}
                >
                  {RADIUS_LABELS[radius]}
                </span>
                <span className="text-[10px] text-muted/60 font-mono">
                  {radius === 'default' ? 'site tel quel' : RADIUS_MAP[radius]}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* ─── Section 5: Polices ───────────────────────────────── */}
      <section className="glass rounded-2xl p-6">
        <div className="flex items-center gap-2 mb-5">
          <Type className="h-5 w-5 text-accent-400" />
          <h2 className="font-serif text-xl font-semibold text-cream">Polices</h2>
        </div>
        <p className="mb-5 text-xs text-muted">
          « Charte actuelle » garde Bebas Neue en titres et Poppins en corps —
          aucune police supplémentaire n&apos;est chargée. Les familles proposées
          sont toutes optimisées pour la lisibilité à l&apos;écran.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 mb-6">
          {/* Title font select */}
          <div>
            <label className="block text-sm font-medium text-cream/80 mb-2">
              Police de titre
            </label>
            <select
              value={localSettings.title_font}
              onChange={(e) => updateField('title_font', e.target.value)}
              className="input-surface w-full px-4 py-2.5 text-sm appearance-none cursor-pointer"
            >
              {TITLE_FONTS.map((font) => (
                <option key={font.value} value={font.value}>
                  {font.label}
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-[11px] text-muted">
              S&apos;applique aux grands titres du site vitrine.
            </p>
          </div>

          {/* Body font select */}
          <div>
            <label className="block text-sm font-medium text-cream/80 mb-2">
              Police de corps
            </label>
            <select
              value={localSettings.body_font}
              onChange={(e) => updateField('body_font', e.target.value)}
              className="input-surface w-full px-4 py-2.5 text-sm appearance-none cursor-pointer"
            >
              {BODY_FONTS.map((font) => (
                <option key={font.value} value={font.value}>
                  {font.label}
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-[11px] text-muted">
              S&apos;applique aux textes courants du site vitrine.
            </p>
          </div>
        </div>

        {/* Font title previews */}
        <div className="mb-4">
          <p className="text-xs text-muted mb-2 font-medium uppercase tracking-wider">
            Aperçu des polices de titre
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {TITLE_FONTS.map((font) => {
              const isSelected = localSettings.title_font === font.value;
              return (
                <button
                  key={font.value}
                  type="button"
                  onClick={() => updateField('title_font', font.value)}
                  className={`p-3 rounded-xl text-left transition-all duration-200 focus:outline-none ${
                    isSelected
                      ? 'bg-accent-400/10 ring-1 ring-accent-500/40'
                      : 'bg-white/[0.02] hover:bg-white/5'
                  }`}
                >
                  <span
                    className={`block text-lg truncate ${isSelected ? 'text-cream' : 'text-cream/60'}`}
                    style={{
                      fontFamily: font.css,
                      opacity: fontsLoaded || font.value === 'default' ? 1 : 0,
                      transition: 'opacity 0.3s ease',
                    }}
                  >
                    Église La Conquête
                  </span>
                  <span className="block text-[10px] text-muted mt-0.5">
                    {font.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Font body previews */}
        <div className="mb-5">
          <p className="text-xs text-muted mb-2 font-medium uppercase tracking-wider">
            Aperçu des polices de corps
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {BODY_FONTS.map((font) => {
              const isSelected = localSettings.body_font === font.value;
              return (
                <button
                  key={font.value}
                  type="button"
                  onClick={() => updateField('body_font', font.value)}
                  className={`p-3 rounded-xl text-left transition-all duration-200 focus:outline-none ${
                    isSelected
                      ? 'bg-accent-400/10 ring-1 ring-accent-500/40'
                      : 'bg-white/[0.02] hover:bg-white/5'
                  }`}
                >
                  <span
                    className={`block text-sm truncate ${isSelected ? 'text-cream' : 'text-cream/60'}`}
                    style={{
                      fontFamily: font.css,
                      opacity: fontsLoaded || font.value === 'default' ? 1 : 0,
                      transition: 'opacity 0.3s ease',
                    }}
                  >
                    {font.label}
                  </span>
                  <span
                    className="block text-[11px] text-muted mt-0.5 leading-tight"
                    style={{ fontFamily: font.css }}
                  >
                    Nous sommes une communauté de foi vivante, engagée à servir Dieu.
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Combined preview */}
        <div className="border-t border-line pt-4">
          <p className="text-xs text-muted mb-3 font-medium uppercase tracking-wider">
            Aperçu combiné
          </p>
          <div className="rounded-xl bg-white/[0.03] p-5 border border-line/50">
            <h3
              className="text-2xl font-semibold text-cream mb-2"
              style={{
                fontFamily: TITLE_FONTS.find((f) => f.value === localSettings.title_font)?.css ?? TITLE_FONTS[0].css,
                opacity: fontsLoaded || localSettings.title_font === 'default' ? 1 : 0,
                transition: 'opacity 0.3s ease',
              }}
            >
              Bienvenue dans notre église
            </h3>
            <p
              className="text-sm text-cream/70 leading-relaxed"
              style={{
                fontFamily: BODY_FONTS.find((f) => f.value === localSettings.body_font)?.css ?? BODY_FONTS[0].css,
                opacity: fontsLoaded || localSettings.body_font === 'default' ? 1 : 0,
                transition: 'opacity 0.3s ease',
              }}
            >
              Nous sommes une communauté de foi vivante, engagée à servir Dieu et à partager Son amour avec chacun.
              Rejoignez-nous pour nos cultes dominicaux et nos moments de prière tout au long de la semaine.
            </p>
          </div>
        </div>
      </section>

      {/* ─── Action bar ──────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-3 pt-2 pb-4">
        <button
          type="button"
          onClick={handleReset}
          disabled={saving}
          className="btn-ghost flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-muted hover:text-cream disabled:opacity-50 disabled:cursor-not-allowed transition-all"
        >
          <RotateCcw className="h-4 w-4" />
          Réinitialiser
        </button>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="btn-gold flex items-center justify-center gap-2 px-6 py-2.5 text-sm font-semibold text-charcoal-900 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
        >
          {saving ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Sauvegarde…
            </>
          ) : (
            <>
              <Save className="h-4 w-4" />
              Sauvegarder
            </>
          )}
        </button>
      </div>
    </div>
  );
}
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { db, isSupabaseConfigured } from '../lib/supabase';
import type { ThemeSettings, Theme, BorderRadius } from '../types';

// Font catalogues are defined locally in ThemeTab if needed for admin UI.

// ─── Border-radius mapping ────────────────────────────────────────
const RADIUS_MAP: Record<BorderRadius, string> = {
  default: '0px', // inutilisé : « default » retire la variable
  none: '0px',
  small: '4px',
  medium: '12px',
  large: '20px',
  full: '9999px',
};

// ─── Context shape ────────────────────────────────────────────────
interface DynamicThemeContextValue {
  themeSettings: ThemeSettings | null;
  isCustomTheme: boolean;
  applyTheme: (settings: Partial<ThemeSettings>) => void;
  resetTheme: () => void;
  colorMode: Theme;
  toggleColorMode: () => void;
  loading: boolean;
}

const DynamicThemeContext = createContext<DynamicThemeContextValue | null>(null);

// ─── Google Fonts loader ──────────────────────────────────────────
const FONT_LINK_ID = 'dynamic-theme-google-fonts';

/* L'API Google Fonts CSS2 échoue (400) si on demande un poids que la
   famille n'offre pas — Marcellus et DM Serif Display n'ont que 400.
   Famille absente de la carte → chargement sans `wght@` (400, sûr). */
const FONT_WEIGHTS: Record<string, string> = {
  'Playfair Display': '400;500;600;700',
  'Lora': '400;500;600;700',
  'Merriweather': '400;500;600;700',
  'DM Serif Display': '400',
  'Cormorant Garamond': '400;500;600;700',
  'Marcellus': '400',
  'Fraunces': '400;500;600;700',
  'Poppins': '300;400;500;600;700',
  'DM Sans': '300;400;500;600;700',
  'Nunito': '300;400;500;600;700',
  'Source Sans 3': '300;400;500;600;700',
  'Outfit': '300;400;500;600;700',
  'Manrope': '300;400;500;600;700',
  'Inter': '300;400;500;600;700',
};

export function loadThemeFonts(families: string[]): void {
  const parts = families
    .map((f) => f.trim())
    .filter((f) => f !== '' && f !== 'default')
    .map((f) => {
      const encoded = f.replace(/ /g, '+');
      const weights = FONT_WEIGHTS[f];
      return weights ? `family=${encoded}:wght@${weights}` : `family=${encoded}`;
    });
  if (parts.length === 0) return;

  const href = `https://fonts.googleapis.com/css2?${parts.join('&')}&display=swap`;
  let link = document.getElementById(FONT_LINK_ID) as HTMLLinkElement | null;
  if (link) {
    link.href = href;
  } else {
    link = document.createElement('link');
    link.id = FONT_LINK_ID;
    link.rel = 'stylesheet';
    link.href = href;
    document.head.appendChild(link);
  }
}

// ─── localStorage helpers ─────────────────────────────────────────
const STORAGE_KEY = 'la-conquete-theme';

function getStoredColorMode(): Theme {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    // localStorage unavailable
  }
  return 'dark';
}

// ─── CSS variable names to clear on reset ─────────────────────────
const CUSTOM_CSS_VARS = [
  '--custom-primary',
  '--custom-primary-rgb',
  '--custom-primary-soft-rgb',
  '--custom-secondary',
  '--custom-secondary-rgb',
  '--custom-secondary-elevated-rgb',
  '--custom-secondary-card-rgb',
  '--custom-secondary-hover-rgb',
  '--custom-accent',
  '--custom-accent-rgb',
  '--custom-btn-style',
  '--custom-card-style',
  '--custom-radius',
  '--custom-title-font',
  '--custom-body-font',
  '--custom-theme-active',
] as const;

// ─── Palette helpers ─────────────────────────────────────────────
// Les modèles de couleurs de l'admin sont des hex. Le design system, lui,
// travaille en triplets RGB (`rgb(var(--token-rgb) / alpha)`). On dérive donc
// les nuances marine et corail pour que les modèles changent réellement le
// site, et pas seulement les boutons.
type Rgb = [number, number, number];

function hexToRgb(hex: string): Rgb | null {
  let h = hex.trim().replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function rgbTriplet(rgb: Rgb): string {
  return rgb.join(' ');
}

/** Éclaircit une couleur vers le blanc (0 → inchangé, 1 → blanc). */
function tint(rgb: Rgb, amount: number): string {
  return rgbTriplet(rgb.map((v) => Math.round(v + (255 - v) * amount)) as Rgb);
}

export function applyPalette(style: CSSStyleDeclaration, settings: Partial<ThemeSettings>): void {
  if (settings.primary_color) {
    const primary = hexToRgb(settings.primary_color);
    if (primary) {
      style.setProperty('--custom-primary-rgb', rgbTriplet(primary));
      style.setProperty('--custom-primary-soft-rgb', tint(primary, 0.28));
    }
  }

  if (settings.secondary_color) {
    const secondary = hexToRgb(settings.secondary_color);
    if (secondary) {
      style.setProperty('--custom-secondary-rgb', rgbTriplet(secondary));
      style.setProperty('--custom-secondary-elevated-rgb', tint(secondary, 0.04));
      style.setProperty('--custom-secondary-card-rgb', tint(secondary, 0.09));
      style.setProperty('--custom-secondary-hover-rgb', tint(secondary, 0.14));
    }
  }

  if (settings.accent_color) {
    const accent = hexToRgb(settings.accent_color);
    if (accent) style.setProperty('--custom-accent-rgb', rgbTriplet(accent));
  }
}

// ─── Provider ─────────────────────────────────────────────────────
export function DynamicThemeProvider({ children }: { children: React.ReactNode }) {
  const [themeSettings, setThemeSettings] = useState<ThemeSettings | null>(null);
  const [isCustomTheme, setIsCustomTheme] = useState(false);
  const [colorMode, setColorMode] = useState<Theme>(getStoredColorMode);
  const [loading, setLoading] = useState(true);

  // ── Apply CSS variables from settings ──────────────────────────
  const applyTheme = useCallback((settings: Partial<ThemeSettings>) => {
    const el = document.documentElement;
    const style = el.style;

    applyPalette(style, settings);

    if (settings.primary_color !== undefined) style.setProperty('--custom-primary', settings.primary_color);
    if (settings.secondary_color !== undefined) style.setProperty('--custom-secondary', settings.secondary_color);
    if (settings.accent_color !== undefined) style.setProperty('--custom-accent', settings.accent_color);

    /* 'default' = charte en ligne : on retire la variable pour que les
       sélecteurs CSS pilotés ne s'appliquent pas. */
    if (settings.button_style !== undefined) {
      if (settings.button_style === 'default') style.removeProperty('--custom-btn-style');
      else style.setProperty('--custom-btn-style', settings.button_style);
    }
    if (settings.card_style !== undefined) {
      if (settings.card_style === 'default') style.removeProperty('--custom-card-style');
      else style.setProperty('--custom-card-style', settings.card_style);
    }
    if (settings.border_radius !== undefined) {
      if (settings.border_radius === 'default') style.removeProperty('--custom-radius');
      else style.setProperty('--custom-radius', RADIUS_MAP[settings.border_radius]);
    }
    if (settings.title_font !== undefined) {
      if (settings.title_font === 'default') style.removeProperty('--custom-title-font');
      else style.setProperty('--custom-title-font', settings.title_font);
    }
    if (settings.body_font !== undefined) {
      if (settings.body_font === 'default') style.removeProperty('--custom-body-font');
      else style.setProperty('--custom-body-font', settings.body_font);
    }

    style.setProperty('--custom-theme-active', '1');

    const fontsToLoad: string[] = [];
    if (settings.title_font && settings.title_font !== 'default') fontsToLoad.push(settings.title_font);
    if (settings.body_font && settings.body_font !== 'default') fontsToLoad.push(settings.body_font);
    if (fontsToLoad.length > 0) loadThemeFonts(fontsToLoad);

    setIsCustomTheme(true);
  }, []);

  // ── Reset custom CSS variables ─────────────────────────────────
  const resetTheme = useCallback(() => {
    const style = document.documentElement.style;
    for (const cssVar of CUSTOM_CSS_VARS) {
      style.removeProperty(cssVar);
    }
    setIsCustomTheme(false);
    setThemeSettings(null);
  }, []);

  // ── Toggle dark / light ────────────────────────────────────────
  const toggleColorMode = useCallback(() => {
    setColorMode((prev) => {
      const next: Theme = prev === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // localStorage unavailable
      }
      return next;
    });
  }, []);

  // ── Sync color-mode class on <html> ───────────────────────────
  // Do NOT assign className here: it wiped every other html class (notably the
  // `sharp` corner register set by the router).
  useEffect(() => {
    const el = document.documentElement;
    el.classList.add('fr');
    el.classList.remove('dark', 'light');
    el.classList.add(colorMode);
  }, [colorMode]);

  // ── Fetch theme settings on mount ─────────────────────────────
  useEffect(() => {
    let cancelled = false;
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }

    async function load() {
      setLoading(true);
      try {
        const settings = await db.getThemeSettings();
        if (cancelled) return;
        if (settings) {
          setThemeSettings(settings);
          applyTheme(settings);
        }
      } catch {
        // Silently fail — site works with defaults
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();

    return () => {
      cancelled = true;
    };
  }, [applyTheme]);

  // ── Context value ─────────────────────────────────────────────
  const value = useMemo<DynamicThemeContextValue>(
    () => ({
      themeSettings,
      isCustomTheme,
      applyTheme,
      resetTheme,
      colorMode,
      toggleColorMode,
      loading,
    }),
    [themeSettings, isCustomTheme, applyTheme, resetTheme, colorMode, toggleColorMode, loading],
  );

  return (
    <DynamicThemeContext.Provider value={value}>
      {children}
    </DynamicThemeContext.Provider>
  );
}

// ─── Hook ─────────────────────────────────────────────────────────
export function useDynamicTheme(): DynamicThemeContextValue {
  const ctx = useContext(DynamicThemeContext);
  if (ctx === null) {
    throw new Error('useDynamicTheme must be used within a <DynamicThemeProvider>');
  }
  return ctx;
}
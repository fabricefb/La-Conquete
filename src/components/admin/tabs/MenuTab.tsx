import { useEffect, useState } from 'react';
import {
  ChevronUp, ChevronDown, Eye, EyeOff, RotateCcw, Save, Loader2,
  Menu as MenuIcon, Info, Image as ImageIcon,
} from 'lucide-react';
import { db } from '../../../lib/supabase';
import { useToast } from '../../../contexts/ToastContext';
import {
  readMenuState, completeMenuState, serializeMenuState, defaultMenuLabel, MENU_ENTRIES,
} from '../../../lib/siteMenu';
import type { MenuEntryState } from '../../../lib/siteMenu';
import ImageUpload from '../ImageUpload';

const NAV_CONFIG_KEY = 'nav_config';

/* Photos des mégas menus : mêmes clés que l'en-tête et Photos & vidéos. */
const MEGA_IMAGE_SLOTS: Record<string, { key: string; fallback: string; label: string }> = {
  eglise: {
    key: 'mega_menu_image_about',
    fallback: '/church-photo-2.webp',
    label: 'Photo du menu L’Église',
  },
  vie: {
    key: 'mega_menu_image_vie_eglise',
    fallback: '/church-photo-3.webp',
    label: 'Photo du menu Vie de l’Église',
  },
  actualite: {
    key: 'mega_menu_image_actualite',
    fallback: '/church-photo-1.webp',
    label: 'Photo du menu Actualité',
  },
  medias: {
    key: 'mega_menu_image_media',
    fallback: '/predication-1.webp',
    label: 'Photo du menu Médias',
  },
};

function hintFor(key: string): string {
  return MENU_ENTRIES.find((entry) => entry.key === key)?.hint ?? '';
}

export function MenuTab() {
  const { addToast } = useToast();
  const [state, setState] = useState<MenuEntryState[]>([]);
  const [images, setImages] = useState<Record<string, string>>({});
  const [dirtyImages, setDirtyImages] = useState<Set<string>>(new Set());
  const [openImage, setOpenImage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([db.getSetting(NAV_CONFIG_KEY), db.getSettings()])
      .then(([raw, settings]) => {
        if (cancelled) return;
        setState(completeMenuState(readMenuState(raw)));
        const map: Record<string, string> = {};
        for (const row of settings) map[row.key] = row.value;
        setImages(map);
      })
      .catch(() => {
        if (!cancelled) setState(completeMenuState([]));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, []);

  function update(key: string, patch: Partial<MenuEntryState>) {
    setState((current) => current.map((entry) => (entry.key === key ? { ...entry, ...patch } : entry)));
    setDirty(true);
  }

  function updateImage(settingKey: string, url: string) {
    setImages((current) => ({ ...current, [settingKey]: url }));
    setDirtyImages((current) => new Set(current).add(settingKey));
  }

  function move(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= state.length) return;
    setState((current) => {
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
    setDirty(true);
  }

  function reset() {
    setState(completeMenuState([]));
    setDirty(true);
  }

  async function save() {
    setSaving(true);
    try {
      await db.upsertSetting(NAV_CONFIG_KEY, serializeMenuState(state));
      await Promise.all(
        [...dirtyImages].map((key) => db.upsertSetting(key, (images[key] ?? '').trim())),
      );
      setState((current) => completeMenuState(
        current.map((entry) => ({
          ...entry,
          label: entry.label.trim() || defaultMenuLabel(entry.key),
        })),
      ));
      setDirtyImages(new Set());
      setDirty(false);
      addToast('Menu du site enregistré', 'success');
    } catch (err) {
      addToast('Enregistrement impossible : ' + (err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  }

  const hasChanges = dirty || dirtyImages.size > 0;

  if (loading) {
    return <div className="glass h-64 animate-pulse rounded-2xl p-6" />;
  }

  return (
    <div className="space-y-6">
      {/* ── En-tête ── */}
      <div className="glass rounded-2xl p-6">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-400/10">
            <MenuIcon className="h-5 w-5 text-accent-500" />
          </span>
          <div>
            <h2 className="text-lg font-semibold text-cream">Menu du site</h2>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              L’ordre, les libellés et la visibilité des rubriques du menu principal.
              La structure interne des menus déroulants reste celle de la vision de l’église :
              ici, on range et on nomme, sans rien inventer.
            </p>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-line pt-4">
          <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">Aperçu</span>
          {state.filter((entry) => entry.visible).map((entry) => (
            <span
              key={entry.key}
              className="border border-line bg-white/[0.03] px-2 py-1 text-[11px] text-cream"
            >
              {entry.label.trim() || defaultMenuLabel(entry.key)}
            </span>
          ))}
          {state.every((entry) => !entry.visible) && (
            <span className="text-[11px] text-[rgb(var(--accent-red-rgb))]">
              Toutes les rubriques sont masquées.
            </span>
          )}
        </div>
      </div>

      {/* ── Liste ── */}
      <div className="glass rounded-2xl p-6">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h3 className="text-sm font-semibold uppercase tracking-[0.16em] text-cream">
            Rubriques
          </h3>
          <span className="text-[11px] text-muted">{state.length} entrées</span>
        </div>

        <ol className="space-y-2">
          {state.map((entry, index) => {
            const label = entry.label.trim() || defaultMenuLabel(entry.key);
            const slot = MEGA_IMAGE_SLOTS[entry.key];
            return (
              <li
                key={entry.key}
                className={`border px-3 py-3 transition-colors ${
                  entry.visible ? 'border-line bg-white/[0.02]' : 'border-line/60 bg-transparent opacity-60'
                }`}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                {/* Ordre */}
                <div className="flex shrink-0 items-center gap-1">
                  <span className="w-6 text-center font-hero text-sm text-muted">{index + 1}</span>
                  <button
                    type="button"
                    onClick={() => move(index, -1)}
                    disabled={index === 0}
                    className="flex h-8 w-8 items-center justify-center border border-line text-muted transition-colors hover:border-evangile-600/50 hover:text-cream disabled:cursor-default disabled:opacity-30"
                    aria-label={`Monter ${label}`}
                  >
                    <ChevronUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => move(index, 1)}
                    disabled={index === state.length - 1}
                    className="flex h-8 w-8 items-center justify-center border border-line text-muted transition-colors hover:border-evangile-600/50 hover:text-cream disabled:cursor-default disabled:opacity-30"
                    aria-label={`Descendre ${label}`}
                  >
                    <ChevronDown className="h-4 w-4" />
                  </button>
                </div>

                {/* Libellé */}
                <div className="min-w-0 flex-1">
                  <label className="sr-only" htmlFor={`menu-label-${entry.key}`}>
                    Libellé de {defaultMenuLabel(entry.key)}
                  </label>
                  <input
                    id={`menu-label-${entry.key}`}
                    value={entry.label}
                    onChange={(event) => update(entry.key, { label: event.target.value })}
                    placeholder={defaultMenuLabel(entry.key)}
                    maxLength={40}
                    className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-cream outline-none transition-colors focus:border-evangile-600"
                  />
                  <p className="mt-1 text-[10px] text-muted">
                    {hintFor(entry.key)}
                    {entry.label.trim() && entry.label.trim() !== defaultMenuLabel(entry.key) && (
                      <> · s’affiche « {label} »</>
                    )}
                  </p>
                </div>

                {/* Visibilité */}
                <button
                  type="button"
                  onClick={() => update(entry.key, { visible: !entry.visible })}
                  className={`flex shrink-0 items-center gap-2 border px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.14em] transition-colors ${
                    entry.visible
                      ? 'border-evangile-600/50 text-cream hover:bg-evangile-600/10'
                      : 'border-line text-muted hover:text-cream'
                  }`}
                  aria-pressed={entry.visible}
                >
                  {entry.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                  {entry.visible ? 'Visible' : 'Masquée'}
                </button>
                </div>

                {/* Photo du méga menu */}
                {slot && (
                  <div className="mt-3 border-t border-line/70 pt-3">
                    <button
                      type="button"
                      onClick={() => setOpenImage(openImage === entry.key ? null : entry.key)}
                      className="flex w-full items-center gap-3 text-left"
                      aria-expanded={openImage === entry.key}
                    >
                      <img
                        src={images[slot.key] || slot.fallback}
                        alt=""
                        className="h-12 w-16 shrink-0 border border-line object-cover"
                        loading="lazy"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-cream">
                          <ImageIcon className="h-3.5 w-3.5" />
                          Photo du méga menu
                        </span>
                        <span className="mt-0.5 block truncate text-[10px] text-muted">
                          {images[slot.key] ? 'Photo personnalisée' : 'Photo par défaut — cliquer pour remplacer'}
                        </span>
                      </span>
                      <ChevronDown className={`h-4 w-4 shrink-0 text-muted transition-transform ${openImage === entry.key ? 'rotate-180' : ''}`} />
                    </button>
                    {openImage === entry.key && (
                      <div className="mt-3 border border-line bg-bg/40 p-3">
                        <ImageUpload
                          value={images[slot.key] || ''}
                          onChange={(url) => updateImage(slot.key, url)}
                          label={slot.label}
                          folder="mega-menu"
                          compact
                          allowReplace
                          maxSizeMB={5}
                        />
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>

        <div className="mt-6 flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            onClick={reset}
            className="btn-ghost inline-flex items-center justify-center gap-2 px-3 py-2 text-[10px] uppercase tracking-[0.14em]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Rétablir l’ordre d’origine
          </button>
          <button
            type="button"
            onClick={save}
            disabled={saving || !hasChanges}
            className="btn-primary inline-flex items-center justify-center gap-2 px-4 py-2.5 text-[10px] uppercase tracking-[0.14em] disabled:cursor-default disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            {hasChanges ? 'Enregistrer le menu' : 'Menu à jour'}
          </button>
        </div>
      </div>

      <div className="flex items-start gap-2 border border-line bg-white/[0.02] px-4 py-3">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
        <p className="text-[11px] leading-relaxed text-muted">
          Cet ordre s’applique à l’en-tête et au tiroir mobile. Les photos des menus
          déroulants se changent ici, sans passer par un autre onglet.
        </p>
      </div>
    </div>
  );
}

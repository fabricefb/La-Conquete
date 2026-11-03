import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../../../lib/supabase';
import { useToast } from '../../../contexts/ToastContext';
import { Save, ChevronDown, ChevronRight, Loader2, Plus, Trash2 } from 'lucide-react';
import { SOCIAL_NETWORKS } from '../../../lib/socials';
import { SERVICE_TIMES, SERVICE_TIMES_SETTING_KEY } from '../../../lib/services';
import { invalidateServiceTimes } from '../../../lib/hooks/useServiceTimes';
import {
  CHURCH,
  GIVING_ACCOUNTS,
  GIVING_ACCOUNTS_SETTING_KEY,
} from '../../../lib/church';

// ─── Types ──────────────────────────────────────────────────────────

interface SiteSetting {
  id: string;
  key: string;
  value: string;
  label: string;
  description: string | null;
  type: 'text' | 'url' | 'json' | 'boolean' | 'number';
  category: string;
  sort_order: number;
  updated_at: string;
}

const CATEGORY_META: Record<string, { label: string; icon: string }> = {
  general: { label: 'Général', icon: '⚙️' },
  calendar: { label: 'Horaires des cultes', icon: '🕑' },
  contact: { label: 'Contact', icon: '📍' },
  giving: { label: 'Dons', icon: '💛' },
  social: { label: 'Réseaux sociaux', icon: '🔗' },
  seo: { label: 'SEO', icon: '🔍' },
};

const CATEGORY_ORDER = ['general', 'calendar', 'contact', 'giving', 'social', 'seo'];

/* ─── Éditeurs dédiés : horaires et comptes de don ─────────────────── */

interface ServiceRow {
  day: string;
  service: string;
  time: string;
  start: string;
}

const DEFAULT_SERVICE_ROWS: ServiceRow[] = SERVICE_TIMES.map(
  ({ day, service, time, start }) => ({ day, service, time, start }),
);

function readServiceRows(raw: string): ServiceRow[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.map((row) => {
        const r = (row ?? {}) as Record<string, unknown>;
        return {
          day: typeof r.day === 'string' ? r.day : '',
          service: typeof r.service === 'string' ? r.service : '',
          time: typeof r.time === 'string' ? r.time : '',
          start: typeof r.start === 'string' ? r.start : '',
        };
      });
    }
  } catch {
    /* repli sur le programme officiel */
  }
  return DEFAULT_SERVICE_ROWS.map((r) => ({ ...r }));
}

function ServiceTimesEditor({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const rows = readServiceRows(value);
  const commit = (next: ServiceRow[]) => onChange(JSON.stringify(next, null, 2));
  const patch = (index: number, field: keyof ServiceRow, next: string) =>
    commit(rows.map((row, i) => (i === index ? { ...row, [field]: next } : row)));

  const inputClass = 'input-surface w-full px-3 py-2 text-sm';

  return (
    <div className="space-y-2">
      <div className="hidden gap-2 px-1 text-[10px] font-semibold uppercase tracking-wider text-muted sm:grid sm:grid-cols-[1fr_1.5fr_1fr_110px_36px]">
        <span>Jour</span>
        <span>Culte</span>
        <span>Horaires affichés</span>
        <span>Début</span>
        <span />
      </div>
      {rows.map((row, i) => (
        <div key={i} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1.5fr_1fr_110px_36px]">
          <input
            value={row.day}
            onChange={(e) => patch(i, 'day', e.target.value)}
            placeholder="Dimanche"
            className={inputClass}
            aria-label="Jour"
          />
          <input
            value={row.service}
            onChange={(e) => patch(i, 'service', e.target.value)}
            placeholder="Culte Principal"
            className={inputClass}
            aria-label="Nom du culte"
          />
          <input
            value={row.time}
            onChange={(e) => patch(i, 'time', e.target.value)}
            placeholder="08h00 – 10h30"
            className={inputClass}
            aria-label="Horaires affichés"
          />
          <input
            type="time"
            value={row.start}
            onChange={(e) => patch(i, 'start', e.target.value)}
            className={inputClass}
            aria-label="Heure de début"
          />
          <button
            type="button"
            onClick={() => commit(rows.filter((_, index) => index !== i))}
            className="inline-flex h-[38px] w-9 items-center justify-center rounded-lg border border-line text-muted transition hover:border-evangile-600 hover:text-evangile-600"
            aria-label="Supprimer cet horaire"
          >
            <Trash2 size={15} />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => commit([...rows, { day: '', service: '', time: '', start: '' }])}
        className="inline-flex items-center gap-2 rounded-lg border border-dashed border-line px-3 py-2 text-xs font-medium text-muted transition hover:border-evangile-600 hover:text-evangile-600"
      >
        <Plus size={14} /> Ajouter un horaire
      </button>
      <p className="text-[11px] text-muted/60">
        L’ordre ci-dessus est celui du site. Le jour doit être écrit en toutes lettres
        (Dimanche, Lundi…) pour que le compte à rebours soit juste.
      </p>
    </div>
  );
}

interface GivingRow {
  label: string;
  value: string;
}

const DEFAULT_GIVING_ROWS: GivingRow[] = GIVING_ACCOUNTS.map(({ label, value }) => ({ label, value }));

function readGivingRows(raw: string): GivingRow[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.map((row) => {
        const r = (row ?? {}) as Record<string, unknown>;
        return {
          label: typeof r.label === 'string' ? r.label : '',
          value: typeof r.value === 'string' ? r.value : '',
        };
      });
    }
  } catch {
    /* repli sur les comptes officiels */
  }
  return DEFAULT_GIVING_ROWS.map((r) => ({ ...r }));
}

function GivingAccountsEditor({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const rows = readGivingRows(value);
  const commit = (next: GivingRow[]) => onChange(JSON.stringify(next, null, 2));
  const patch = (index: number, field: keyof GivingRow, next: string) =>
    commit(rows.map((row, i) => (i === index ? { ...row, [field]: next } : row)));

  return (
    <div className="space-y-2">
      {rows.map((row, i) => (
        <div key={i} className="grid grid-cols-1 gap-2 sm:grid-cols-[1.2fr_1fr_36px]">
          <input
            value={row.label}
            onChange={(e) => patch(i, 'label', e.target.value)}
            placeholder="Equity BCDC — USD"
            className="input-surface w-full px-3 py-2 text-sm"
            aria-label="Libellé du compte"
          />
          <input
            value={row.value}
            onChange={(e) => patch(i, 'value', e.target.value)}
            placeholder="Numéro de compte ou numéro Mobile Money"
            className="input-surface w-full px-3 py-2 text-sm font-mono"
            aria-label="Numéro du compte"
          />
          <button
            type="button"
            onClick={() => commit(rows.filter((_, index) => index !== i))}
            className="inline-flex h-[38px] w-9 items-center justify-center rounded-lg border border-line text-muted transition hover:border-evangile-600 hover:text-evangile-600"
            aria-label="Supprimer ce compte"
          >
            <Trash2 size={15} />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => commit([...rows, { label: '', value: '' }])}
        className="inline-flex items-center gap-2 rounded-lg border border-dashed border-line px-3 py-2 text-xs font-medium text-muted transition hover:border-evangile-600 hover:text-evangile-600"
      >
        <Plus size={14} /> Ajouter un compte
      </button>
    </div>
  );
}

/* Réglages toujours proposés, même avant leur premier enregistrement :
   les valeurs ci-dessous sont les données réelles du site. */
const DEFAULT_SETTING_ROWS: Array<Omit<SiteSetting, 'id' | 'updated_at'>> = [
  {
    key: 'vision',
    value: CHURCH.vision,
    label: 'Devise de l’église',
    description: 'Affichée sur « Qui sommes-nous » et « Missions & extensions ».',
    type: 'text',
    category: 'general',
    sort_order: 40,
  },
  {
    key: 'vision_reference',
    value: CHURCH.visionReference,
    label: 'Référence biblique de la devise',
    description: 'Ex. Psaumes 2:8.',
    type: 'text',
    category: 'general',
    sort_order: 50,
  },
  {
    key: SERVICE_TIMES_SETTING_KEY,
    value: JSON.stringify(
      SERVICE_TIMES.map(({ day, service, time, start }) => ({ day, service, time, start })),
      null,
      2,
    ),
    label: 'Programme hebdomadaire',
    description:
      'Affiché sur l’accueil, Activités, Contact et le pied de page. L’heure de début sert au compte à rebours.',
    type: 'json',
    category: 'calendar',
    sort_order: 160,
  },
  {
    key: GIVING_ACCOUNTS_SETTING_KEY,
    value: JSON.stringify(
      GIVING_ACCOUNTS.map(({ label, value }) => ({ label, value })),
      null,
      2,
    ),
    label: 'Comptes de don',
    description: 'Affichés sur la page « Faire un don ».',
    type: 'json',
    category: 'giving',
    sort_order: 170,
  },
];

// ─── Component ──────────────────────────────────────────────────────

export function SettingsTab() {
  const { addToast } = useToast();
  const [settings, setSettings] = useState<SiteSetting[]>([]);
  const [originalValues, setOriginalValues] = useState<Record<string, string>>({});
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [persistedKeys, setPersistedKeys] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [openCategories, setOpenCategories] = useState<Set<string>>(
    new Set(CATEGORY_ORDER),
  );

  // ── Fetch ──

  useEffect(() => {
    const fetchSettings = async () => {
      setLoading(true);
      const { data, error } = await supabase
        .from('site_settings')
        .select('*')
        .neq('category', 'images')
        .order('sort_order');

      if (error) {
        addToast('Erreur lors du chargement des paramètres', 'error');
        setLoading(false);
        return;
      }

      const rows: SiteSetting[] = data ?? [];
      const existingKeys = new Set(rows.map((r) => r.key));

      // Les réseaux sociaux absents de la base sont proposés quand même,
      // avec le compte officiel pré-rempli : un seul bouton à modifier.
      const socialRows: SiteSetting[] = SOCIAL_NETWORKS
        .filter((n) => !existingKeys.has(n.key))
        .map((n, i) => ({
          id: `social-${n.key}`,
          key: n.key,
          value: n.fallback,
          label: n.label,
          description: n.fallback
            ? `Vide = compte officiel par défaut. Format : ${n.hint}`
            : `Laisser vide pour masquer ce bouton. Format : ${n.hint}`,
          type: 'url',
          category: 'social',
          sort_order: 500 + i,
          updated_at: new Date().toISOString(),
        }));

      const defaultRows: SiteSetting[] = DEFAULT_SETTING_ROWS
        .filter((r) => !existingKeys.has(r.key))
        .map((r) => ({ ...r, id: `default-${r.key}`, updated_at: new Date().toISOString() }));

      const allRows = [...rows, ...socialRows, ...defaultRows];
      setSettings(allRows);
      setPersistedKeys(existingKeys);

      const orig: Record<string, string> = {};
      const form: Record<string, string> = {};
      for (const s of allRows) {
        orig[s.key] = s.value;
        form[s.key] = s.value;
      }
      setOriginalValues(orig);
      setFormValues(form);
      setLoading(false);
    };

    void fetchSettings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Change handlers ──

  const handleChange = useCallback((key: string, raw: string) => {
    setFormValues((prev) => ({ ...prev, [key]: raw }));
  }, []);

  const handleCheckboxToggle = useCallback((key: string, checked: boolean) => {
    setFormValues((prev) => ({ ...prev, [key]: checked ? 'true' : 'false' }));
  }, []);

  // ── Modified keys ──

  const modifiedKeys = new Set<string>(
    Object.keys(formValues).filter((k) => formValues[k] !== originalValues[k]),
  );

  // ── Grouped settings ──

  const grouped = new Map<string, SiteSetting[]>();
  for (const setting of settings) {
    const cat = setting.category ?? 'general';
    const list = grouped.get(cat) ?? [];
    list.push(setting);
    grouped.set(cat, list);
  }

  // ── Save ──

  const handleSave = useCallback(async () => {
    if (modifiedKeys.size === 0) return;

    setSaving(true);
    const now = new Date().toISOString();
    const keys = Array.from(modifiedKeys);

    const results = await Promise.allSettled(
      keys.map((key) => {
        if (persistedKeys.has(key)) {
          return supabase
            .from('site_settings')
            .update({ value: formValues[key], updated_at: now })
            .eq('key', key);
        }
        // Nouveau réglage (ex. réseau social encore absent de la base)
        const row = settings.find((s) => s.key === key);
        return supabase.from('site_settings').insert({
          key,
          value: formValues[key],
          label: row?.label ?? key,
          description: row?.description ?? null,
          type: row?.type ?? 'text',
          category: row?.category ?? 'general',
          sort_order: row?.sort_order ?? 999,
          updated_at: now,
        });
      }),
    );

    const failed = results
      .map((r, i) => {
        if (r.status === 'rejected') return keys[i];
        if (r.status === 'fulfilled' && r.value.error) return keys[i];
        return null;
      })
      .filter((k): k is string => k !== null);

    if (failed.length === 0) {
      addToast('Paramètres sauvegardés avec succès', 'success');
      setOriginalValues({ ...formValues });
      setPersistedKeys((prev) => new Set([...prev, ...keys]));
      if (keys.includes(SERVICE_TIMES_SETTING_KEY)) invalidateServiceTimes();
    } else {
      addToast(
        `${failed.length} paramètre(s) n'ont pas pu être sauvegardés`,
        'error',
      );
    }

    setSaving(false);
  }, [modifiedKeys, formValues, settings, persistedKeys, addToast]);

  // ── Toggle category ──

  const toggleCategory = useCallback((cat: string) => {
    setOpenCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  }, []);

  // ── Skeleton ──

  if (loading) {
    return (
      <div className="glass rounded-2xl p-6 space-y-8">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="space-y-3 animate-pulse">
            <div className="h-7 w-48 rounded-lg bg-white/5" />
            <div className="ml-4 space-y-2">
              {Array.from({ length: 3 }).map((_, j) => (
                <div key={j} className="h-10 rounded-lg bg-white/5" />
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  }

  // ── Render input ──

  const renderInput = (setting: SiteSetting) => {
    const val = formValues[setting.key] ?? '';

    if (setting.key === SERVICE_TIMES_SETTING_KEY) {
      return (
        <ServiceTimesEditor
          value={val}
          onChange={(next) => handleChange(setting.key, next)}
        />
      );
    }

    if (setting.key === GIVING_ACCOUNTS_SETTING_KEY) {
      return (
        <GivingAccountsEditor
          value={val}
          onChange={(next) => handleChange(setting.key, next)}
        />
      );
    }

    switch (setting.type) {
      case 'text':
      case 'url':
        return (
          <input
            type={setting.type}
            value={val}
            onChange={(e) => handleChange(setting.key, e.target.value)}
            className="input-surface w-full px-4 py-2.5 text-sm"
            placeholder={setting.label}
          />
        );

      case 'json':
        return (
          <textarea
            value={val}
            onChange={(e) => handleChange(setting.key, e.target.value)}
            rows={4}
            className="input-surface w-full px-4 py-2.5 text-sm font-mono"
            placeholder={setting.label}
          />
        );

      case 'boolean': {
        const checked = val === 'true';
        return (
          <label className="flex items-center gap-3 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => handleCheckboxToggle(setting.key, e.target.checked)}
              className="h-4 w-4 rounded border-line accent-evangile-600"
            />
            <span className="text-sm text-cream">
              {checked ? 'Activé' : 'Désactivé'}
            </span>
          </label>
        );
      }

      case 'number':
        return (
          <input
            type="number"
            value={val}
            onChange={(e) => handleChange(setting.key, e.target.value)}
            className="input-surface w-full px-4 py-2.5 text-sm"
            placeholder={setting.label}
          />
        );

      default:
        return (
          <input
            type="text"
            value={val}
            onChange={(e) => handleChange(setting.key, e.target.value)}
            className="input-surface w-full px-4 py-2.5 text-sm"
            placeholder={setting.label}
          />
        );
    }
  };

  // ── Render ──

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between">
        <div>
          <h2 className="font-serif text-2xl font-semibold text-cream">
            Paramètres globaux
          </h2>
          <p className="mt-1 text-xs text-muted">
            Informations de l'église, horaires des cultes, dons, contact, réseaux sociaux et SEO.
            Les images sont gérées dans chaque page via « Page d'accueil » ou « Constructeur ».
          </p>
        </div>
        <span className="rounded-full bg-accent-400/20 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-accent-400">
          {modifiedKeys.size} modifié{modifiedKeys.size !== 1 ? 's' : ''}
        </span>
      </div>

      <div className="glass rounded-2xl p-6 space-y-1">
        {CATEGORY_ORDER.filter((cat) => grouped.has(cat)).map((cat) => {
          const items = grouped.get(cat) ?? [];
          const meta = CATEGORY_META[cat] ?? { label: cat, icon: '📁' };
          const isOpen = openCategories.has(cat);

          return (
            <div key={cat} className="border-b border-line last:border-b-0">
              <button
                type="button"
                onClick={() => toggleCategory(cat)}
                className="flex w-full items-center gap-3 py-3.5 text-left transition hover:opacity-80"
              >
                <span className="text-lg">{meta.icon}</span>
                <span className="font-serif text-lg font-semibold text-cream flex-1">
                  {meta.label}
                </span>
                <span className="text-xs text-muted mr-1">
                  {items.length} paramètre{items.length !== 1 ? 's' : ''}
                </span>
                {isOpen ? (
                  <ChevronDown size={16} className="text-muted" />
                ) : (
                  <ChevronRight size={16} className="text-muted" />
                )}
              </button>

              {isOpen && (
                <div className="pb-5 space-y-4">
                  {items.map((setting) => (
                    <div key={setting.key}>
                      <label className="mb-1.5 block text-sm font-medium text-cream/90">
                        {setting.label}
                      </label>
                      {setting.description && (
                        <p className="mb-1.5 text-xs text-muted/60">
                          {setting.description}
                        </p>
                      )}
                      {renderInput(setting)}
                      {modifiedKeys.has(setting.key) && (
                        <span className="mt-1 inline-block text-[10px] text-accent-400">
                          modifié
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {/* Categories not in the predefined list */}
        {Array.from(grouped.keys())
          .filter((cat) => !CATEGORY_ORDER.includes(cat))
          .map((cat) => {
            const items = grouped.get(cat) ?? [];
            const isOpen = openCategories.has(cat);

            return (
              <div key={cat} className="border-b border-line last:border-b-0">
                <button
                  type="button"
                  onClick={() => toggleCategory(cat)}
                  className="flex w-full items-center gap-3 py-3.5 text-left transition hover:opacity-80"
                >
                  <span className="text-lg">📁</span>
                  <span className="font-serif text-lg font-semibold text-cream flex-1">
                    {cat}
                  </span>
                  {isOpen ? (
                    <ChevronDown size={16} className="text-muted" />
                  ) : (
                    <ChevronRight size={16} className="text-muted" />
                  )}
                </button>

                {isOpen && (
                  <div className="pb-5 space-y-4">
                    {items.map((setting) => (
                      <div key={setting.key}>
                        <label className="mb-1.5 block text-xs font-medium text-muted">
                          {setting.label}
                        </label>
                        {renderInput(setting)}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
      </div>

      {/* Save button */}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={saving || modifiedKeys.size === 0}
          className="btn-gold inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-xl disabled:opacity-40 disabled:cursor-not-allowed transition"
        >
          {saving ? (
            <Loader2 size={16} className="animate-spin" />
          ) : (
            <Save size={16} />
          )}
          Tout sauvegarder
        </button>
      </div>
    </div>
  );
}
/* ═══════════════════════════════════════════════════════════════════════
   COORDONNÉES OFFICIELLES — source unique de vérité
   ───────────────────────────────────────────────────────────────────────
   Toutes les pages publiques, le header, le footer, la bande passante et le
   SEO lisent ce fichier. Aucune valeur de contact ne doit être recopiée dans
   un composant : c'est précisément ce qui avait laissé six numéros de
   téléphone et une ville erronée coexister en production.

   Les champs Supabase `site_settings` peuvent écraser ces valeurs (cas d'un
   réglage fait depuis l'admin), jamais l'inverse.
   ─────────────────────────────────────────────────────────────────────── */

export const CHURCH = {
  name: 'Église Évangélique La Conquête',
  shortName: 'La Conquête',
  acronym: 'E.E.C',

  /** devise officielle — Psaumes 2:8 */
  vision: 'La conquête des âmes, la conquête des terres habitables et cultivables',
  visionReference: 'Psaumes 2:8',

  pastor: {
    name: 'Josué Romain Kazadi',
    title: 'Pasteur principal',
  },

  address: {
    street: "520, Avenue N'Djamena",
    landmark: 'coin Mama Yemo',
    city: 'Lubumbashi',
    country: 'RD Congo',
    get full() {
      return `${this.street}, ${this.landmark}, ${this.city}, ${this.country}`;
    },
  },

  /** Un seul numéro publié. Les autres circulaient par erreur. */
  phone: {
    display: '+243 997 030 259',
    /** format tel: — sans espaces ni signes */
    href: 'tel:+243997030259',
  },

  email: 'egliseevangeliquelaconquete@gmail.com',

  social: {
    facebook: 'https://web.facebook.com/laconquete.eec',
    instagram: 'https://www.instagram.com/laconquete_eec/',
    /** `laconquete.org` est aujourd'hui un domaine parking vide :
        ne pas l'afficher tant qu'il ne pointe pas sur ce site. */
    website: '',
  },
} as const;

/** Lit une coordonnée depuis `site_settings` si l'admin l'a définie, sinon la source unique. */
export function churchSetting(
  settingsMap: Record<string, string>,
  key: string,
  fallback: string,
): string {
  const v = settingsMap[key];
  return v && v.trim() ? v.trim() : fallback;
}

/** Comptes officiels pour les dîmes et offrandes. Aucun autre numéro ne doit circuler. */
export const GIVING_ACCOUNTS = [
  { label: 'Mobile Money — M-Pesa / Orange Money', value: CHURCH.phone.display },
  { label: 'Equity BCDC — USD', value: '16610-00997-08928' },
  { label: 'Equity BCDC — FC', value: '16620-00997-10572' },
] as const;

export interface GivingAccount {
  label: string;
  value: string;
}

export const GIVING_ACCOUNTS_SETTING_KEY = 'giving_accounts';

/** Comptes de don pilotés depuis `site_settings`, repli sur la source unique. */
export function givingAccounts(settingsMap: Record<string, string>): GivingAccount[] {
  const raw = settingsMap[GIVING_ACCOUNTS_SETTING_KEY];
  if (!raw || !raw.trim()) return GIVING_ACCOUNTS.map((a) => ({ ...a }));

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return GIVING_ACCOUNTS.map((a) => ({ ...a }));

    const rows = parsed
      .map((row) => {
        const label = typeof row?.label === 'string' ? row.label.trim() : '';
        const value = typeof row?.value === 'string' ? row.value.trim() : '';
        return label && value ? { label, value } : null;
      })
      .filter((row): row is GivingAccount => row !== null);

    return rows.length > 0 ? rows : GIVING_ACCOUNTS.map((a) => ({ ...a }));
  } catch {
    return GIVING_ACCOUNTS.map((a) => ({ ...a }));
  }
}

/** Devise de l'église (affichée sur Qui sommes-nous et Missions). */
export function churchVision(settingsMap: Record<string, string>): string {
  return churchSetting(settingsMap, 'vision', CHURCH.vision);
}

/** Référence biblique de la devise. */
export function churchVisionReference(settingsMap: Record<string, string>): string {
  return churchSetting(settingsMap, 'vision_reference', CHURCH.visionReference);
}

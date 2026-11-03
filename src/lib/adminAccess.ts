import type { AdminTab, UserProfile } from '../types';

/* L'espace de gestion interne est partagé par plusieurs rôles :
   - le pasteur principal et les anciens : vie de l'église et pastorale ;
   - le secrétariat : communiqués, départements, planification ;
   - les diacres, collaborateurs et chefs de département : service,
     créneaux, affectations et communication.
   L'administration complète garde la main sur les comptes, le thème,
   les paramètres, le direct et la validation des chefs. */

const COMMON_TABS: AdminTab[] = [
  'my_space', 'dashboard', 'alerts',
  'departments', 'ministries', 'assignments', 'creneaux', 'events',
  'media_communication',
  'communiques', 'annonces', 'messages',
  'verse_day',
];

/* Pastoral : tout le socle + le suivi des âmes et la vie spirituelle. */
export const PASTORAL_TABS: ReadonlySet<AdminTab> = new Set<AdminTab>([
  ...COMMON_TABS,
  'pipeline', 'onboarding', 'protocol', 'evangelism',
  'testimonials', 'prieres', 'emissions',
]);

/* Service : le socle, sans le suivi pastoral réservé aux anciens/pasteurs. */
export const SERVICE_TABS: ReadonlySet<AdminTab> = new Set<AdminTab>(COMMON_TABS);

export function isPastoralLeader(profile: UserProfile | null): boolean {
  if (!profile) return false;
  return profile.is_principal_pastor === true
    || profile.pastor_category === 'ancien'
    || profile.pastor_category === 'assistant_pastor'
    || (profile.role_level ?? 0) >= 4;
}

/** Rôles qui entrent dans l'espace de gestion (hors administration complète). */
export function canEnterServiceSpace(profile: UserProfile | null): boolean {
  if (!profile) return false;
  return profile.is_admin === true
    || profile.is_principal_pastor === true
    || profile.pastor_category != null
    || (profile.role_level ?? 0) >= 3;
}

export function tabsForProfile(profile: UserProfile | null): ReadonlySet<AdminTab> {
  return isPastoralLeader(profile) ? PASTORAL_TABS : SERVICE_TABS;
}

/** Libellé de l'espace interne selon le rôle. */
export function serviceSpaceLabel(profile: UserProfile | null, isFullAdmin: boolean): string {
  if (isFullAdmin) return 'Back-office';
  if (profile?.pastor_category === 'secretaire') return 'Secrétariat';
  if (isPastoralLeader(profile)) return 'Espace pastoral';
  return 'Espace de service';
}

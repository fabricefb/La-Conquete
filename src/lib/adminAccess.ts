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

/* Un chef de département reste dans son périmètre : son espace, ses créneaux
   et l'outil propre à son service. La gestion des départements, des ministères,
   des événements, des annonces, des communiqués et des messages relève du
   secrétariat, de l'espace pastoral et de l'administration. */
const CHIEF_BASE_TABS: AdminTab[] = ['my_space', 'creneaux'];

const DEPARTMENT_TOOL_RULES: { pattern: RegExp; tabs: AdminTab[] }[] = [
  { pattern: /protocole/, tabs: ['protocol'] },
  { pattern: /evangelis|évangélis/, tabs: ['evangelism'] },
  { pattern: /m[ée]dia|media|multimedia|communication|presse|planification/, tabs: ['media_communication'] },
];

export interface DepartmentRef {
  name?: string | null;
  slug?: string | null;
}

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

/** Chef de département : profil de service sans mandat pastoral ni secrétariat. */
export function isDepartmentChief(profile: UserProfile | null): boolean {
  if (!profile) return false;
  if (profile.is_admin === true || isPastoralLeader(profile)) return false;
  if (profile.pastor_category === 'secretaire') return false;
  return (profile.role_level ?? 0) >= 3;
}

/** Onglets d'un chef de département : uniquement ceux de ses départements. */
export function tabsForDepartments(departments: DepartmentRef[]): ReadonlySet<AdminTab> {
  const tabs = new Set<AdminTab>(CHIEF_BASE_TABS);
  for (const dept of departments) {
    const label = `${dept.slug ?? ''} ${dept.name ?? ''}`.toLowerCase();
    for (const rule of DEPARTMENT_TOOL_RULES) {
      if (rule.pattern.test(label)) rule.tabs.forEach((tab) => tabs.add(tab));
    }
  }
  return tabs;
}

export function tabsForProfile(
  profile: UserProfile | null,
  departments: DepartmentRef[] = [],
): ReadonlySet<AdminTab> {
  if (isPastoralLeader(profile)) return PASTORAL_TABS;
  if (profile?.pastor_category === 'secretaire') return SERVICE_TABS;
  if (isDepartmentChief(profile)) return tabsForDepartments(departments);
  return SERVICE_TABS;
}

/** Libellé de l'espace interne selon le rôle. */
export function serviceSpaceLabel(profile: UserProfile | null, isFullAdmin: boolean): string {
  if (isFullAdmin) return 'Back-office';
  if (profile?.pastor_category === 'secretaire') return 'Secrétariat';
  if (isPastoralLeader(profile)) return 'Espace pastoral';
  return 'Espace de service';
}

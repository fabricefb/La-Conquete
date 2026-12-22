import {
  Church, Eye, Shield, Building2, Globe, Users, Calendar, MonitorPlay,
  HandHeart, Newspaper, Mic, Video, BookOpen, Heart, Compass,
  Megaphone, Quote, Radio, Send, LogIn, Flame,
} from './icons';
import type { LucideIcon } from './icons';
import type { Page } from './navigation';
import { visibleSocialLinks } from './socials';

/* ═══════════════════════════════════════════════════════════════════
   Menu du site — source unique, partagée par l'en-tête, le tiroir
   mobile, le footer et l'onglet back-office « Menu du site ».
   L'admin ne peut régler que l'ordre, les libellés et la visibilité des
   entrées existantes : la structure reste celle de la vision de l'église.
   ═══════════════════════════════════════════════════════════════════ */

export interface MenuLink {
  label: string;
  page?: Page;
  href?: string;
  hint?: string;
  icon?: LucideIcon;
  tag?: string;
}

export interface MenuColumn {
  title?: string;
  links: MenuLink[];
}

export interface MenuImage {
  src: string;
  alt: string;
  settingKey?: string;
}

export interface MenuItem {
  key: string;
  label: string;
  page?: Page;
  cta?: boolean;
  mega?: { columns: MenuColumn[]; image: MenuImage };
}

export interface MenuEntryState {
  key: string;
  label: string;
  visible: boolean;
}

/* Les seules entrées que le back-office peut ordonner ou masquer. */
export const MENU_ENTRIES: { key: string; label: string; hint: string }[] = [
  { key: 'accueil', label: 'Accueil', hint: 'Page d’accueil' },
  { key: 'eglise', label: 'L’Église', hint: 'Menu déroulant — identité, doctrine, famille' },
  { key: 'vie', label: 'Vie de l’Église', hint: 'Menu déroulant — rassemblements, communauté' },
  { key: 'actualite', label: 'Actualité', hint: 'Menu déroulant — annonces, publications' },
  { key: 'medias', label: 'Médias', hint: 'Menu déroulant — vidéos, plateformes' },
  { key: 'contact', label: 'Contact', hint: 'Coordonnées et formulaire' },
  { key: 'don', label: 'Don', hint: 'Bouton d’appel à l’action' },
];

const MENU_KEYS = new Set(MENU_ENTRIES.map((entry) => entry.key));

export function defaultMenuLabel(key: string): string {
  return MENU_ENTRIES.find((entry) => entry.key === key)?.label ?? key;
}

/* Plateformes officielles : uniquement les comptes réellement configurés,
   TikTok apparaît dès que son URL est renseignée dans Paramètres. */
function platformLinks(settingsMap: Record<string, string>): MenuLink[] {
  const wanted = new Set(['youtube_url', 'facebook_url', 'instagram_url', 'tiktok_url']);
  return visibleSocialLinks(settingsMap)
    .filter((link) => wanted.has(link.key))
    .map((link) => ({
      label: link.label,
      href: link.href,
      hint: link.handle,
      icon: link.Icon,
    }));
}

/* Structure de référence. « Une communauté d’églises évangéliques et
   missionnaires » porte l’identité ; la doctrine est rangée dans L’Église. */
export function buildMenu(settingsMap: Record<string, string>): MenuItem[] {
  const platforms = platformLinks(settingsMap);

  return [
    { key: 'accueil', label: 'Accueil', page: 'home' },
    {
      key: 'eglise',
      label: 'L’Église',
      mega: {
        columns: [
          {
            title: 'Qui nous sommes',
            links: [
              { label: 'Notre histoire', page: 'about', icon: Church },
              { label: 'Notre vision', page: 'about', icon: Eye },
              { label: 'Notre leadership', page: 'pasteurs', icon: Shield },
            ],
          },
          {
            title: 'Notre doctrine',
            links: [
              { label: 'Ce que nous croyons', page: 'doctrine', icon: BookOpen },
              { label: 'Nos valeurs', page: 'doctrine', icon: Heart },
              { label: 'Questions de foi', page: 'doctrine', icon: Quote },
            ],
          },
          {
            title: 'Notre famille',
            links: [
              { label: 'Nos ministères', page: 'ministeres', icon: Building2 },
              { label: 'Nos églises & extensions', page: 'missions', icon: Globe },
              { label: 'Évangélisation', page: 'evangelisation', icon: Send },
            ],
          },
        ],
        image: {
          src: '/church-photo-2.webp',
          alt: 'L’Église La Conquête',
          settingKey: 'mega_menu_image_about',
        },
      },
    },
    {
      key: 'vie',
      label: 'Vie de l’Église',
      mega: {
        columns: [
          {
            title: 'Rassemblements',
            links: [
              { label: 'Cultes & horaires', page: 'activities', icon: Calendar },
              { label: 'Culte en direct', page: 'media', icon: MonitorPlay },
              { label: 'Événements', page: 'events', icon: Calendar },
            ],
          },
          {
            title: 'Communauté',
            links: [
              { label: 'Nos ministères', page: 'ministeres', icon: Users },
              { label: 'Génération Espoir — Jeunesse', page: 'jeunesse', icon: Flame },
              { label: 'Nos églises & extensions', page: 'missions', icon: Globe },
              { label: 'Évangélisation', page: 'evangelisation', icon: Compass },
            ],
          },
          {
            title: 'S’engager',
            links: [
              { label: 'Première visite', page: 'premiere-visite', icon: HandHeart },
              { label: 'Devenir membre', page: 'connexion', icon: LogIn },
              { label: 'Nous écrire', page: 'contact', icon: HandHeart },
            ],
          },
        ],
        image: {
          src: '/church-photo-3.webp',
          alt: 'La vie de l’église La Conquête',
          settingKey: 'mega_menu_image_vie_eglise',
        },
      },
    },
    {
      key: 'actualite',
      label: 'Actualité',
      mega: {
        columns: [
          {
            title: 'À la une',
            links: [
              { label: 'Annonces', page: 'annonces', icon: Megaphone },
              { label: 'Communiqués', page: 'communiques', icon: Megaphone },
              { label: 'Agenda', page: 'events', icon: Calendar },
            ],
          },
          {
            title: 'Publications',
            links: [
              { label: 'Blog & enseignements', page: 'blog', icon: Newspaper },
              { label: 'Verset du jour', page: 'verset', icon: Quote },
              { label: 'Prédications', page: 'predications', icon: Mic },
            ],
          },
        ],
        image: {
          src: '/church-photo-1.webp',
          alt: 'L’actualité de La Conquête',
          settingKey: 'mega_menu_image_actualite',
        },
      },
    },
    {
      key: 'medias',
      label: 'Médias',
      mega: {
        columns: [
          {
            title: 'Vidéos',
            links: [
              { label: 'Prédications', page: 'predications', icon: Mic },
              { label: 'Toutes les vidéos', page: 'media', icon: Video },
              { label: 'Culte en direct', page: 'media', icon: MonitorPlay },
            ],
          },
          {
            title: 'Ressources',
            links: [
              { label: 'Blog & enseignements', page: 'blog', icon: Newspaper },
              { label: 'Verset du jour', page: 'verset', icon: Quote },
              { label: 'Émissions', page: 'media', icon: Radio },
            ],
          },
          { title: 'Nos plateformes', links: platforms },
        ],
        image: {
          src: '/predication-1.webp',
          alt: 'Les médias de La Conquête',
          settingKey: 'mega_menu_image_media',
        },
      },
    },
    { key: 'contact', label: 'Contact', page: 'contact' },
    { key: 'don', label: 'Don', page: 'dons', cta: true },
  ];
}

/* Lecture tolérante du réglage `nav_config` : une entrée inconnue ou
   dupliquée est ignorée, une entrée absente est rajoutée à la fin avec sa
   valeur par défaut. */
export function readMenuState(raw: string | undefined): MenuEntryState[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw ?? '');
  } catch {
    return [];
  }
  const rows = Array.isArray(parsed)
    ? parsed
    : Array.isArray((parsed as { items?: unknown })?.items)
      ? (parsed as { items: unknown[] }).items
      : [];

  const seen = new Set<string>();
  const state: MenuEntryState[] = [];
  for (const row of rows) {
    const value = row as { key?: unknown; label?: unknown; visible?: unknown };
    const key = typeof value?.key === 'string' ? value.key : '';
    if (!MENU_KEYS.has(key) || seen.has(key)) continue;
    seen.add(key);
    state.push({
      key,
      label: typeof value?.label === 'string' ? value.label : '',
      visible: value?.visible !== false,
    });
  }
  return state;
}

/* Complète un état partiel avec toutes les entrées manquantes, dans
   l'ordre de référence. Utilisé par le back-office. */
export function completeMenuState(state: MenuEntryState[]): MenuEntryState[] {
  const seen = new Set(state.map((entry) => entry.key));
  const complete = state.filter((entry) => MENU_KEYS.has(entry.key));
  for (const entry of MENU_ENTRIES) {
    if (!seen.has(entry.key)) {
      complete.push({ key: entry.key, label: '', visible: true });
    }
  }
  return complete;
}

export function serializeMenuState(state: MenuEntryState[]): string {
  return JSON.stringify({
    items: completeMenuState(state).map((entry) => ({
      key: entry.key,
      label: entry.label.trim() || defaultMenuLabel(entry.key),
      visible: entry.visible,
    })),
  });
}

/* Construit le menu final : ordre et libellés de l'admin, contenu de
   référence, colonnes vides retirées. */
export function resolveMenu(
  raw: string | undefined,
  settingsMap: Record<string, string>,
): MenuItem[] {
  const state = readMenuState(raw);
  const configured = new Map(state.map((entry) => [entry.key, entry]));
  const order = [
    ...state.map((entry) => entry.key),
    ...MENU_ENTRIES.map((entry) => entry.key).filter((key) => !configured.has(key)),
  ];
  const built = new Map(buildMenu(settingsMap).map((item) => [item.key, item]));

  const items: MenuItem[] = [];
  for (const key of order) {
    const item = built.get(key);
    if (!item) continue;
    const config = configured.get(key);
    if (config && config.visible === false) continue;
    const label = config?.label.trim();
    const resolved = label ? { ...item, label } : item;
    if (resolved.mega) {
      const columns = resolved.mega.columns.filter((column) => column.links.length > 0);
      if (columns.length === 0) continue;
      items.push({ ...resolved, mega: { ...resolved.mega, columns } });
    } else {
      items.push(resolved);
    }
  }
  return items;
}

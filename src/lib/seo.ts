import type { Page } from './navigation';
import { PAGE_META, SITE_URL } from '../../shared/seo-meta';

export { SITE_URL };

/* Pages publiques servies sur une URL reelle (pas de #). Les espaces internes
   restent en hash : ils ne doivent jamais apparaitre dans un sitemap. */
export const PUBLIC_PATHS: Partial<Record<Page, string>> = {
  home: '/',
  about: '/a-propos',
  doctrine: '/doctrine',
  activities: '/activites',
  events: '/agenda',
  media: '/medias',
  contact: '/contact',
  'premiere-visite': '/premiere-visite',
  dons: '/dons',
  predications: '/predications',
  pasteurs: '/pasteurs',
  ministeres: '/ministeres',
  missions: '/missions',
  jeunesse: '/jeunesse',
  evangelisation: '/evangelisation',
  blog: '/articles',
  annonces: '/annonces',
  verset: '/verset',
  communiques: '/communiques',
  confidentialite: '/confidentialite',
  'desinscription-newsletter': '/desinscription-newsletter',
};

const PATH_PAGES = new Map<string, Page>(
  (Object.entries(PUBLIC_PATHS) as [Page, string][]).map(([page, path]) => [path, page]),
);

/** URL publique d'une page, ou null si la page est interne. */
export function pagePath(page: Page): string | null {
  return PUBLIC_PATHS[page] ?? null;
}

/** Page publique correspondant a un chemin, ou null. */
export function pageFromPath(pathname: string): Page | null {
  const clean = '/' + pathname.replace(/^\/+/, '').replace(/\/+$/, '');
  return PATH_PAGES.get(clean) ?? null;
}

const INTERNAL_TITLES: Partial<Record<Page, string>> = {
  admin: 'Administration — La Conquête',
  dashboard: 'Espace membre — La Conquête',
  connexion: 'Connexion — La Conquête',
  pastoral: 'Espace pastoral — La Conquête',
  crm: 'CRM — La Conquête',
  reports: 'Rapports — La Conquête',
  communication: 'Communication — La Conquête',
  introuvable: 'Page introuvable — La Conquête',
};

function setMeta(attribute: 'name' | 'property', key: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attribute, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function setCanonical(href: string | null) {
  let el = document.getElementById('canonical-link') as HTMLLinkElement | null;
  if (!href) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement('link');
    el.id = 'canonical-link';
    el.rel = 'canonical';
    document.head.appendChild(el);
  }
  el.href = href;
}

/** Titre, description, canonical, Open Graph et robots de la page courante. */
export function applyPageSeo(page: Page, noindex = false) {
  const path = pagePath(page);
  const meta = path ? PAGE_META[path] : undefined;
  const title = meta?.title ?? INTERNAL_TITLES[page] ?? 'La Conquête';
  const description = meta?.description ?? "Site officiel de l'Église Évangélique La Conquête à Lubumbashi.";
  const url = path ? SITE_URL + path : null;
  const image = `${SITE_URL}/church-photo-3.jpg`;
  const internal = noindex || !path;

  document.title = title;
  setMeta('name', 'description', description);
  setMeta('name', 'robots', internal ? 'noindex, nofollow' : 'index, follow, max-image-preview:large');
  setMeta('property', 'og:title', title);
  setMeta('property', 'og:description', description);
  setMeta('property', 'og:url', url ?? `${SITE_URL}/`);
  setMeta('property', 'og:image', image);
  setMeta('property', 'og:type', 'website');
  setMeta('name', 'twitter:card', 'summary_large_image');
  setMeta('name', 'twitter:title', title);
  setMeta('name', 'twitter:description', description);
  setMeta('name', 'twitter:image', image);
  setCanonical(internal ? null : url);
}

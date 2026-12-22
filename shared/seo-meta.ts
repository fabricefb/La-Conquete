/* Métadonnées publiques, partagées par le site (React) et le middleware
   Cloudflare Pages. Le HTML brut de chaque URL contient ainsi le bon titre,
   la bonne description et le bon canonical, même sans exécuter le JavaScript. */

export const SITE_URL = 'https://la-conquete-eec.pages.dev';

export interface PageMeta {
  title: string;
  description: string;
}

export const PAGE_META: Record<string, PageMeta> = {
  '/': {
    title: 'Église Évangélique La Conquête — Lubumbashi, RDC',
    description:
      "Église évangélique à Lubumbashi depuis 2004 : cultes, prédications, jeunesse et vie communautaire. 520, Avenue N'Djamena, coin Mama Yemo.",
  },
  '/a-propos': {
    title: 'Qui sommes-nous — Église Évangélique La Conquête à Lubumbashi',
    description:
      "Vision, histoire et équipe pastorale de l'Église Évangélique La Conquête, à Lubumbashi, en République démocratique du Congo.",
  },
  '/doctrine': {
    title: 'Notre doctrine — Église Évangélique La Conquête',
    description:
      "Les convictions bibliques et l'enseignement de l'Église Évangélique La Conquête à Lubumbashi.",
  },
  '/activites': {
    title: 'Cultes et activités — Église Évangélique La Conquête',
    description:
      "Horaires des cultes à Lubumbashi : dimanche 8h00–10h30, mercredi et vendredi en semaine, samedi pour la jeunesse.",
  },
  '/agenda': {
    title: 'Agenda — Église Évangélique La Conquête',
    description:
      "Les prochains cultes et événements de l'Église Évangélique La Conquête à Lubumbashi.",
  },
  '/medias': {
    title: 'Médias et prédications — Église Évangélique La Conquête',
    description:
      "Prédications, vidéos et photos de l'Église Évangélique La Conquête, à voir et à partager.",
  },
  '/contact': {
    title: 'Contact et accès — Église Évangélique La Conquête, Lubumbashi',
    description:
      "Nous joindre : 520, Avenue N'Djamena, coin Mama Yemo, Lubumbashi. Téléphone : +243 997 030 259.",
  },
  '/premiere-visite': {
    title: 'Première visite — Église Évangélique La Conquête',
    description:
      "Vous venez pour la première fois ? Horaires des cultes, accès, déroulement et demande de contact pour préparer votre visite à l'Église Évangélique La Conquête à Lubumbashi.",
  },
  '/desinscription-newsletter': {
    title: 'Désinscription de la newsletter — Église Évangélique La Conquête',
    description:
      "Désinscription de la lettre d'information de l'Église Évangélique La Conquête à Lubumbashi.",
  },
  '/dons': {
    title: 'Dîmes et offrandes — Église Évangélique La Conquête',
    description:
      "Dîmes et offrandes : comptes officiels et Mobile Money de l'Église Évangélique La Conquête.",
  },
  '/predications': {
    title: 'Prédications — Église Évangélique La Conquête',
    description:
      "Toutes les prédications de l'Église Évangélique La Conquête, classées par date et par orateur.",
  },
  '/pasteurs': {
    title: 'Pasteurs et bureau pastoral — Église Évangélique La Conquête',
    description:
      "Le pasteur principal Josué Romain Kazadi et le bureau pastoral de La Conquête, à Lubumbashi.",
  },
  '/ministeres': {
    title: 'Ministères — Église Évangélique La Conquête',
    description:
      "Les ministères et départements de l'Église Évangélique La Conquête à Lubumbashi.",
  },
  '/missions': {
    title: 'Missions et extensions — Église Évangélique La Conquête',
    description:
      "Les extensions et missions de l'Église Évangélique La Conquête au Congo et au-delà.",
  },
  '/jeunesse': {
    title: 'Génération Espoir — jeunesse de La Conquête',
    description:
      "Génération Espoir, la jeunesse de l'Église Évangélique La Conquête : rencontres, cultes et activités.",
  },
  '/evangelisation': {
    title: 'Évangélisation — Église Évangélique La Conquête',
    description:
      "L'évangélisation et la mission de proximité de l'Église Évangélique La Conquête.",
  },
  '/articles': {
    title: 'Articles et enseignements — Église Évangélique La Conquête',
    description:
      "Articles et enseignements bibliques de l'Église Évangélique La Conquête à Lubumbashi.",
  },
  '/annonces': {
    title: 'Annonces — Église Évangélique La Conquête',
    description:
      "Annonces et informations pratiques de l'Église Évangélique La Conquête.",
  },
  '/verset': {
    title: 'Verset du jour — Église Évangélique La Conquête',
    description:
      "Le verset du jour de l'Église Évangélique La Conquête, à lire et à partager.",
  },
  '/communiques': {
    title: 'Communiqués — Église Évangélique La Conquête',
    description:
      "Communiqués officiels de l'Église Évangélique La Conquête.",
  },
  '/confidentialite': {
    title: 'Politique de confidentialité — Église Évangélique La Conquête',
    description:
      "Politique de confidentialité du site de l'Église Évangélique La Conquête.",
  },
};

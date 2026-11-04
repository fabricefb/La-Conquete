import { CHURCH } from './church';

export interface FaqItem {
  q: string;
  a: string;
}

/* Questions pratiques posées au bureau pastoral. Les réponses
   doctrinales restent sur la page Doctrine (section « Questions de foi »). */
export const FAQ_ITEMS_DEFAULT: FaqItem[] = [
  {
    q: "Faut-il être membre pour venir au culte ?",
    a: "Non. Le culte du dimanche est ouvert à tous, croyant ou simplement curieux. Vous pouvez venir seul ou en famille, et personne ne vous demandera de prendre la parole.",
  },
  {
    q: 'Comment se déroule un culte ?',
    a: "Le culte principal a lieu le dimanche de 8h00 à 10h30 : louange, prière et enseignement biblique. En semaine, l'église se retrouve le mercredi de 16h30 à 18h30, le vendredi de 16h00 à 18h30 et le samedi de 14h30 à 17h00 pour Génération Espoir.",
  },
  {
    q: "Où se trouve l'église ?",
    a: `Au ${CHURCH.address.street}, ${CHURCH.address.landmark}, à ${CHURCH.address.city}. L'itinéraire Google Maps est disponible sur la page Contact, et le numéro officiel est le ${CHURCH.phone.display}.`,
  },
  {
    q: 'Comment demander une prière ou servir dans un département ?',
    a: "Le formulaire de requête de prière est en ligne : votre demande est transmise à l'équipe pastorale. Pour servir, créez votre compte puis choisissez votre département depuis votre tableau de bord. Média & Communication, Évangélisation et Protocole sont ouverts ; les autres le seront au fur et à mesure.",
  },
  {
    q: "Comment soutenir l'église ?",
    a: "Les dîmes et offrandes passent uniquement par les comptes officiels publiés sur le site : Mobile Money et comptes Equity BCDC. Aucun autre numéro ne doit être utilisé.",
  },
];

export const FAQ_REASSURANCE_DEFAULT = [
  'Église établie depuis 2004 à Lubumbashi.',
  'Bureau pastoral identifié et joignable.',
  'Coordonnées officielles uniques : adresse, téléphone, e-mail.',
  'Programme hebdomadaire publié et tenu à jour.',
  'Demandes de prière transmises à l’équipe pastorale.',
  'Comptes de dîmes et offrandes officiels affichés.',
];

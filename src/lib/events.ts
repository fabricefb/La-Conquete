/* Rendez-vous majeurs partagés entre l'agenda et la vie de l'église.
   Les libellés restent surchargeables depuis page_contents. */

export const MARATHON = {
  label: 'À la une',
  title: 'Marathon de prière',
  period: '1er – 30 novembre 2026',
  startDate: '2026-11-01T00:00:00+02:00',
  endDate: '2026-11-30T23:59:59+02:00',
  theme: "La mission de l'Église locale face au monde moderne",
  reference: 'Matthieu 28:19-20',
  hours: 'Lundi – vendredi, 16h00 – 18h45 · Dimanche, 08h00 – 10h30',
  image: '/marathon-priere-2026.webp',
} as const;

/** Le marathon n'est affiché que pendant sa période : pas de « À la une »
    périmé des mois après la clôture. */
export function isMarathonActive(now: Date = new Date()): boolean {
  const time = now.getTime();
  return time >= Date.parse(MARATHON.startDate) && time <= Date.parse(MARATHON.endDate);
}

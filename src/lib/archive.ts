/* Fenêtre de visibilité publique : au-delà, les contenus restent
   consultables au back-office mais ne s'affichent plus sur le site. */
export const PUBLIC_ARCHIVE_MONTHS = 24;

export function isBeyondPublicWindow(iso: string | null | undefined, months = PUBLIC_ARCHIVE_MONTHS): boolean {
  if (!iso) return false;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return false;
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - months);
  return date < cutoff;
}

export function publicWindowStart(months = PUBLIC_ARCHIVE_MONTHS): Date {
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - months);
  return cutoff;
}

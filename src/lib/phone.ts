/* Un numéro ne peut porter qu'un seul compte : l'index unique
   `user_profiles_phone_unique` fait foi. On ne demande jamais au serveur
   si un numéro existe déjà (cela permettrait d'énumérer les comptes).
   Cette aide reconnaît le rejet 23505 de PostgreSQL, y compris quand seul
   le message a été conservé par la couche applicative. */
export function isDuplicatePhoneError(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null;
  return e?.code === '23505'
    || /duplicate key|user_profiles_phone_unique/i.test(e?.message || '');
}

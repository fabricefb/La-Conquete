import { supabase } from './supabase';

/* Les 9 derniers chiffres suffisent : « +243 997 030 259 »,
   « 0997030259 » et « 997030259 » désignent le même abonné. */
export function phoneKey(phone: string): string {
  return phone.replace(/\D/g, '').slice(-9);
}

/* Un numéro ne peut porter qu'un seul compte. La fonction SQL fait foi
   (index unique + contrôle serveur) ; sans elle, on retombe sur une
   lecture directe des profils pour prévenir le doublon. */
export async function phoneAlreadyUsed(phone: string): Promise<boolean> {
  const key = phoneKey(phone);
  if (key.length < 9) return false;

  const { data, error } = await supabase.rpc('phone_registered', { p_phone: phone });
  if (!error) return data === true;

  const { data: rows } = await supabase.from('user_profiles').select('phone').not('phone', 'is', null);
  return (rows || []).some((row: { phone?: string | null }) => phoneKey(row.phone || '') === key);
}

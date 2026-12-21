/* Détection d'une RPC absente (migration non encore appliquée ou backend
   local de développement). Permet aux appels publics de retomber sur
   l'ancien chemin sans masquer les vraies erreurs métier. */

export type RpcLikeError = { message?: string; code?: string } | null | undefined;

export function isMissingRpc(error: RpcLikeError): boolean {
  if (!error) return false;
  const code = error.code ?? '';
  const message = String(error.message ?? '');
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    code === 'LOCAL_RPC' ||
    /could not find the function|function .* does not exist|indisponible en mode local/i.test(message)
  );
}

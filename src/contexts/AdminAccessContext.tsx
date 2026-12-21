import { createContext, useContext } from 'react';

/**
 * Contexte pour savoir si l'utilisateur courant est un admin complet
 * (pas seulement pasteur principal en consultation).
 *
 * Utilisation dans un onglet admin :
 *   const { isFullAdmin } = useAdminAccess();
 *   if (!isFullAdmin) return <p>Accès en lecture seule.</p>;
 */
interface AdminAccess {
  isFullAdmin: boolean;
}

/* Fail-closed : tant que le fournisseur n'a pas fourni la valeur réelle,
   on refuse les actions réservées à l'administration complète. */
const Ctx = createContext<AdminAccess>({ isFullAdmin: false });

export function AdminAccessProvider({ isFullAdmin, children }: { isFullAdmin: boolean; children: React.ReactNode }) {
  return <Ctx.Provider value={{ isFullAdmin }}>{children}</Ctx.Provider>;
}

export function useAdminAccess() {
  return useContext(Ctx);
}

-- ═══════════════════════════════════════════════════════════════════════════
-- 20261216000000 — CONFIDENTIALITÉ : PRIÈRES, EMAIL ET ÉNUMÉRATION TÉLÉPHONE
--
-- Projet : yltlpljqhjnescqufibx (Église Évangélique La Conquête)
-- Idempotent : OUI. Transactionnel : OUI (BEGIN … COMMIT).
-- À appliquer APRÈS 20261215000000_security_hardening.sql.
--
-- Objet :
--   1. prayer_requests : un membre ne lit plus que ses propres demandes et
--      celles publiées sur le mur (visibility = 'publique'). Le back-office
--      (pasteurs, anciens, diacres, secrétariat, chefs de département) garde
--      l'accès complet.
--   2. Suppression de lookup_email_by_phone() : elle renvoyait l'adresse email
--      d'un compte à partir d'un simple numéro, sans authentification.
--   3. Suppression de phone_registered() : elle permettait d'énumérer les
--      numéros inscrits. L'unicité reste garantie par l'index
--      user_profiles_phone_unique ; le client gère désormais l'erreur 23505.
--   4. delete_incomplete_signup() : permet au compte tout juste créé de
--      s'auto-supprimer quand l'index unique refuse son numéro (évite les
--      comptes orphelins dans auth.users).
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

-- ─── 1. Demandes de prière : lecture strictement encadrée ──────────────────
-- Avant : tout compte connecté lisait toutes les demandes non confidentielles,
-- y compris celles marquées « privée » ou « pastorale ». Désormais :
--   • back-office → tout ;
--   • auteur → ses propres demandes, quel que soit leur niveau ;
--   • mur public → uniquement les demandes explicitement publiées.

DROP POLICY IF EXISTS lock_prayer_requests_select ON public.prayer_requests;
CREATE POLICY lock_prayer_requests_select ON public.prayer_requests
  FOR SELECT TO authenticated
  USING (
    public.is_backoffice()
    OR user_id = auth.uid()
    OR (is_confidential = false AND visibility = 'publique')
  );

-- ─── 2. Plus de récupération d'email par téléphone ─────────────────────────
-- DROP IF EXISTS : idempotent et suffisant (les privilèges disparaissent avec
-- la fonction). On ne fait pas de REVOKE ciblé, qui échouerait si la fonction
-- avait déjà été supprimée.

DROP FUNCTION IF EXISTS public.lookup_email_by_phone(text);

-- ─── 3. Plus d'énumération des numéros inscrits ────────────────────────────
-- L'unicité du numéro est portée par l'index user_profiles_phone_unique ;
-- l'inscription gère l'erreur 23505 et nettoie le compte incomplet.

DROP FUNCTION IF EXISTS public.phone_registered(text);

-- ─── 4. Nettoyage d'un compte d'inscription incomplet ──────────────────────
-- Appelée juste après un échec 23505 sur user_profiles.phone. Garde-fous :
--   • uniquement le compte de l'appelant (auth.uid()) ;
--   • compte créé il y a moins d'une heure ;
--   • profil encore vierge (ni téléphone, ni onboarding terminé).
-- Le trigger handle_new_user() crée une ligne user_profiles minimale : elle
-- ne doit pas empêcher le nettoyage.

CREATE OR REPLACE FUNCTION public.delete_incomplete_signup()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RETURN false;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM auth.users u
    WHERE u.id = v_uid
      AND u.created_at > now() - interval '1 hour'
  ) THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.user_profiles up
    WHERE up.id = v_uid
      AND (up.phone IS NOT NULL OR up.onboarding_completed = true)
  ) THEN
    RETURN false;
  END IF;

  DELETE FROM auth.users WHERE id = v_uid;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_incomplete_signup() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_incomplete_signup() TO authenticated;

COMMIT;

-- ═══════════════════════════════════════════════════════════════════════════
-- VÉRIFICATIONS POST-DÉPLOIEMENT (manuelles)
-- ═══════════════════════════════════════════════════════════════════════════
-- 1) Un membre non back-office ne voit que ses demandes + le mur public :
--    SELECT count(*) FROM public.prayer_requests;  -- avec son JWT
-- 2) Les RPC ont disparu :
--    SELECT proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--    WHERE n.nspname = 'public' AND p.proname IN ('lookup_email_by_phone','phone_registered');
--    -- 0 ligne
-- 3) delete_incomplete_signup() n'est exécutable que par authenticated :
--    SELECT has_function_privilege('anon', 'public.delete_incomplete_signup()', 'EXECUTE'); -- false
-- ═══════════════════════════════════════════════════════════════════════════

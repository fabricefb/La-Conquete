-- ═══════════════════════════════════════════════════════════════════════════
-- 31 — L'ADMINISTRATION VOIT TOUT (profils, messages, demandes)
--
-- Symptômes corrigés :
--   • tableau de bord : « 1 inscrit » alors que plusieurs comptes existent
--   • un nouvel utilisateur n'apparaît pas, impossible de lui donner un rôle
--   • Messages de contact : erreur de chargement
--   • Demandes (0), Admins (0), Bloqués (0), Alertes & Visites (0)
--
-- Cause : le script 23 a activé la RLS sur user_profiles et s'appuie sur
-- is_super_admin(). Si cette fonction lit une colonne qui n'existe pas
-- (ancienne migration ERP : role = 'super_admin'), elle renvoie toujours faux :
-- l'admin ne voit alors que sa propre ligne, et les autres tables restent
-- fermées au compte connecté.
--
-- Ce script :
--   1. Redéfinit les fonctions de rôle sur les vraies colonnes de la table
--      (is_admin, role_level, is_principal_pastor).
--   2. Autorise l'admin à lire / modifier / supprimer toutes les lignes des
--      tables utilisées par le back-office.
--   3. Affiche un bilan des données réellement présentes.
--
-- À exécuter une fois dans Supabase → SQL Editor. Sans risque : les règles
-- publiques existantes (inscriptions, formulaires) sont conservées.
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

-- ─── 1. Fonctions de rôle (les seules autorisées à contourner la RLS) ─────
CREATE OR REPLACE FUNCTION public.is_super_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM user_profiles
    WHERE id = auth.uid()
      AND (is_admin = true OR role_level >= 6)
  );
$$;

CREATE OR REPLACE FUNCTION public.is_principal_pastor() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM user_profiles
    WHERE id = auth.uid() AND is_principal_pastor = true
  );
$$;

CREATE OR REPLACE FUNCTION public.is_pastor_or_above() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM user_profiles
    WHERE id = auth.uid() AND (role_level >= 4 OR is_admin = true)
  );
$$;

CREATE OR REPLACE FUNCTION public.is_chief_or_above() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM user_profiles
    WHERE id = auth.uid() AND (role_level >= 3 OR is_admin = true)
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION public.is_principal_pastor() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION public.is_pastor_or_above() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION public.is_chief_or_above() TO authenticated, anon;

-- ─── 2. L'admin lit / modifie / supprime tout ─────────────────────────────
DO $$
DECLARE
  t text;
BEGIN
  -- Profils : lecture, création, modification et suppression complètes.
  EXECUTE 'DROP POLICY IF EXISTS up_admin_all ON public.user_profiles';
  EXECUTE 'CREATE POLICY up_admin_all ON public.user_profiles
           FOR ALL TO authenticated
           USING (public.is_super_admin())
           WITH CHECK (public.is_super_admin())';

  -- Tables opérationnelles du back-office : on ajoute les règles admin sans
  -- toucher aux règles publiques existantes (formulaires, inscriptions).
  FOREACH t IN ARRAY ARRAY[
    'contact_messages',
    'visit_requests',
    'role_requests',
    'department_requests',
    'department_members',
    'prayer_requests',
    'notifications',
    'testimonials'
  ]
  LOOP
    IF to_regclass('public.' || t) IS NULL THEN
      CONTINUE;
    END IF;

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_admin_read', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated
                    USING (public.is_super_admin())', t || '_admin_read', t);

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_admin_update', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated
                    USING (public.is_super_admin())
                    WITH CHECK (public.is_super_admin())', t || '_admin_update', t);

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_admin_delete', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO authenticated
                    USING (public.is_super_admin())', t || '_admin_delete', t);
  END LOOP;
END $$;

COMMIT;

-- ─── 3. Bilan : ce que la base contient réellement ────────────────────────
SELECT
  (SELECT count(*) FROM user_profiles)                    AS profils,
  (SELECT count(*) FROM user_profiles WHERE is_admin)     AS admins,
  (SELECT count(*) FROM user_profiles WHERE is_blocked)   AS bloques,
  (SELECT count(*) FROM contact_messages)                 AS messages_contact,
  (SELECT count(*) FROM visit_requests)                   AS demandes_visite,
  (SELECT count(*) FROM role_requests)                    AS demandes_role,
  (SELECT count(*) FROM department_requests)              AS demandes_departement;

-- Vérification : l'admin doit voir toutes les lignes.
--   SELECT email, full_name, is_admin, role_level FROM user_profiles ORDER BY created_at DESC;

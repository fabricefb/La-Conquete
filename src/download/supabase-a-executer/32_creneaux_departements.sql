-- ════════════════════════════════════════════════════════════════
-- 32. CRÉNEAUX DES SERVITEURS + DÉPARTEMENTS + CHIFFRES PUBLICS
-- À exécuter dans Supabase → SQL Editor (après 31_admin_visibility_rls.sql)
--
-- Objectif :
--   1. Un créneau peut viser un département (ex. Évangélisation).
--   2. Les membres voient les créneaux à venir et répondent
--      (j'accepte / je ne peux pas / exécuté).
--   3. La page publique Évangélisation n'affiche que des chiffres
--      réels (agrégats calculés en base, aucune donnée inventée).
-- Idempotent : peut être relancé sans risque.
-- ════════════════════════════════════════════════════════════════

-- ─── 1. Colonnes manquantes ─────────────────────────────────────
ALTER TABLE public.creneaux
  ADD COLUMN IF NOT EXISTS target_department_id uuid
    REFERENCES public.departments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS target_roles text[]
    DEFAULT ARRAY['collaborateur','diacre','ancien','assistant_pastor','pasteur_assoc']::text[],
  ADD COLUMN IF NOT EXISTS creator_name text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();

ALTER TABLE public.creneau_responses
  ADD COLUMN IF NOT EXISTS responder_role text,
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS completed_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS creneau_responses_unique
  ON public.creneau_responses (creneau_id, responder_id);
CREATE INDEX IF NOT EXISTS idx_creneaux_date
  ON public.creneaux (date);
CREATE INDEX IF NOT EXISTS idx_creneaux_department
  ON public.creneaux (target_department_id);

-- ─── 2. Aide : administrateur (déjà créée par le script 31) ─────
CREATE OR REPLACE FUNCTION public.is_super_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_profiles
    WHERE id = auth.uid() AND (is_admin = true OR role_level >= 6)
  );
$$;
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated, anon;

-- ─── 3. RLS créneaux ────────────────────────────────────────────
ALTER TABLE public.creneaux ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS creneaux_select_members ON public.creneaux;
CREATE POLICY creneaux_select_members ON public.creneaux
  FOR SELECT TO authenticated
  USING (status <> 'annule' OR public.is_super_admin());

DROP POLICY IF EXISTS creneaux_staff_insert ON public.creneaux;
CREATE POLICY creneaux_staff_insert ON public.creneaux
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.user_profiles p
      WHERE p.id = auth.uid() AND (p.is_admin = true OR p.role_level >= 4)
    )
  );

DROP POLICY IF EXISTS creneaux_staff_update ON public.creneaux;
CREATE POLICY creneaux_staff_update ON public.creneaux
  FOR UPDATE TO authenticated
  USING (creator_id = auth.uid() OR public.is_super_admin())
  WITH CHECK (creator_id = auth.uid() OR public.is_super_admin());

DROP POLICY IF EXISTS creneaux_staff_delete ON public.creneaux;
CREATE POLICY creneaux_staff_delete ON public.creneaux
  FOR DELETE TO authenticated
  USING (creator_id = auth.uid() OR public.is_super_admin());

-- ─── 4. RLS réponses ────────────────────────────────────────────
ALTER TABLE public.creneau_responses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS creneau_responses_select ON public.creneau_responses;
CREATE POLICY creneau_responses_select ON public.creneau_responses
  FOR SELECT TO authenticated
  USING (
    responder_id = auth.uid()
    OR public.is_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.creneaux c
      WHERE c.id = creneau_id AND c.creator_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS creneau_responses_insert ON public.creneau_responses;
CREATE POLICY creneau_responses_insert ON public.creneau_responses
  FOR INSERT TO authenticated
  WITH CHECK (responder_id = auth.uid());

DROP POLICY IF EXISTS creneau_responses_update ON public.creneau_responses;
CREATE POLICY creneau_responses_update ON public.creneau_responses
  FOR UPDATE TO authenticated
  USING (responder_id = auth.uid() OR public.is_super_admin())
  WITH CHECK (responder_id = auth.uid() OR public.is_super_admin());

DROP POLICY IF EXISTS creneau_responses_delete ON public.creneau_responses;
CREATE POLICY creneau_responses_delete ON public.creneau_responses
  FOR DELETE TO authenticated
  USING (responder_id = auth.uid() OR public.is_super_admin());

-- ─── 5. Chiffres publics d'évangélisation (agrégats réels) ──────
CREATE OR REPLACE FUNCTION public.evangelism_public_stats()
RETURNS TABLE (outings bigint, contacts bigint, integrated bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT
    (SELECT count(*) FROM public.evangelism_outings),
    (SELECT count(*) FROM public.evangelism_contacts),
    (SELECT count(*) FROM public.evangelism_contacts WHERE status = 'integre_eglise');
$$;
REVOKE ALL ON FUNCTION public.evangelism_public_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.evangelism_public_stats() TO anon, authenticated;

-- ─── 6. Bilan ───────────────────────────────────────────────────
SELECT
  (SELECT count(*) FROM public.creneaux)            AS creneaux,
  (SELECT count(*) FROM public.creneau_responses)   AS reponses,
  (SELECT count(*) FROM public.departments)         AS departements,
  (SELECT count(*) FROM public.evangelism_outings)  AS sorties_evangelisation,
  (SELECT count(*) FROM public.evangelism_contacts) AS contacts_evangelisation;

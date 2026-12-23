-- ═══════════════════════════════════════════════════════════════════════════
-- 20261223000001 — ÉVANGÉLISATION : OBJECTIFS MENSUELS ET INDEX D'ANALYSE
--
-- Projet : yltlpljqhjnescqufibx (Église Évangélique La Conquête)
-- Idempotent : OUI. Transactionnel : OUI (BEGIN … COMMIT).
--
-- Objet :
--   1. Table evangelism_goals : objectifs mensuels du département
--      (contacts, décisions, suivis, sorties) suivis dans le rapport.
--   2. Index pour accélérer le tableau de bord analytique et les relances.
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

CREATE TABLE IF NOT EXISTS public.evangelism_goals (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  month           date NOT NULL UNIQUE CHECK (EXTRACT(DAY FROM month) = 1),
  contacts_goal   integer NOT NULL DEFAULT 0 CHECK (contacts_goal >= 0),
  decisions_goal  integer NOT NULL DEFAULT 0 CHECK (decisions_goal >= 0),
  followups_goal  integer NOT NULL DEFAULT 0 CHECK (followups_goal >= 0),
  outings_goal    integer NOT NULL DEFAULT 0 CHECK (outings_goal >= 0),
  updated_by      uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.evangelism_goals ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.evangelism_goals FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.evangelism_goals TO authenticated;

DROP POLICY IF EXISTS evangelism_goals_backoffice_all ON public.evangelism_goals;
CREATE POLICY evangelism_goals_backoffice_all
  ON public.evangelism_goals FOR ALL
  TO authenticated
  USING (public.is_backoffice() OR public.is_department_leader((SELECT id FROM public.departments WHERE lower(coalesce(slug, '')) = 'evangelisation' LIMIT 1)))
  WITH CHECK (public.is_backoffice() OR public.is_department_leader((SELECT id FROM public.departments WHERE lower(coalesce(slug, '')) = 'evangelisation' LIMIT 1)));

CREATE OR REPLACE FUNCTION public.touch_evangelism_goals_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_touch_evangelism_goals ON public.evangelism_goals;
CREATE TRIGGER trg_touch_evangelism_goals
  BEFORE UPDATE ON public.evangelism_goals
  FOR EACH ROW EXECUTE FUNCTION public.touch_evangelism_goals_updated_at();

CREATE INDEX IF NOT EXISTS idx_evangelism_contacts_pipeline
  ON public.evangelism_contacts(pipeline_stage);
CREATE INDEX IF NOT EXISTS idx_evangelism_contacts_created
  ON public.evangelism_contacts(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_evangelism_followups_scheduled
  ON public.evangelism_followups(scheduled_date, completed_at);

COMMIT;

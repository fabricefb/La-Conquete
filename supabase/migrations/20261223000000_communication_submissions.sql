-- ═══════════════════════════════════════════════════════════════════════════
-- 20261223000000 — DEMANDES DE COMMUNIQUÉ (chefs de département → secrétariat
--                   ou pasteur responsable)
--
-- Projet : yltlpljqhjnescqufibx (Église Évangélique La Conquête)
-- Idempotent : OUI. Transactionnel : OUI (BEGIN … COMMIT).
--
-- Objet :
--   1. Reconnaître le chef de département référencé par departments.leader_id
--      dans is_backoffice() et is_department_leader() (en plus du rôle
--      « leader » / « chef » de department_members).
--   2. Créer la table communication_submissions : un chef (ou un membre de
--      l'équipe) rédige un projet de communiqué et choisit son destinataire
--      (secrétariat ou pasteur responsable).
--   3. RLS : chacun voit ses demandes ; les réviseurs (secrétaire, pasteur,
--      ancien, administrateur) voient et traitent toutes les demandes.
--   4. Notifications : les réviseurs sont alertés à la soumission, l'auteur
--      est informé de la publication ou du refus.
--   5. Journal d'audit léger via reviewed_by / reviewed_at / review_note.
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

-- ─── 1. Helpers : prendre en compte departments.leader_id ───────────────────
CREATE OR REPLACE FUNCTION public.is_backoffice()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_profiles up
    WHERE up.id = auth.uid()
      AND (
        up.is_admin = true
        OR up.role_level >= 3
        OR up.is_principal_pastor = true
        OR up.pastor_category IS NOT NULL
      )
  )
  OR EXISTS (
    SELECT 1 FROM public.department_members dm
    WHERE dm.user_id = auth.uid()
      AND dm.role_in_dept IN ('leader', 'chef')
      AND dm.is_active = true
  )
  OR EXISTS (
    SELECT 1 FROM public.departments d
    WHERE d.leader_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_department_leader(p_department_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.department_members dm
    WHERE dm.department_id = p_department_id
      AND dm.user_id = auth.uid()
      AND dm.role_in_dept IN ('leader', 'chef')
      AND dm.is_active = true
  )
  OR EXISTS (
    SELECT 1 FROM public.departments d
    WHERE d.id = p_department_id
      AND d.leader_id = auth.uid()
  );
$$;

-- ─── 2. Réviseurs de communiqués (secrétariat, pasteurs, anciens, admin) ────
CREATE OR REPLACE FUNCTION public.is_communication_reviewer()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_profiles up
    WHERE up.id = auth.uid()
      AND (
        up.is_admin = true
        OR up.is_principal_pastor = true
        OR coalesce(up.role_level, 0) >= 4
        OR up.pastor_category IN ('secretaire', 'pasteur', 'ancien', 'assistant_pastor')
      )
  );
$$;

-- ─── 3. Table des demandes de communiqué ────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.communication_submissions (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title            text NOT NULL CHECK (char_length(btrim(title)) >= 3),
  content          text NOT NULL CHECK (char_length(btrim(content)) >= 10),
  category         text NOT NULL DEFAULT 'Général',
  audience         text NOT NULL DEFAULT 'internal'
                     CHECK (audience IN ('public', 'internal', 'both')),
  department_id    uuid REFERENCES public.departments(id) ON DELETE SET NULL,
  submitted_by     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  submitted_by_name text,
  recipient        text NOT NULL DEFAULT 'secretaire'
                     CHECK (recipient IN ('secretaire', 'pasteur')),
  status           text NOT NULL DEFAULT 'en_attente'
                     CHECK (status IN ('en_attente', 'publiee', 'rejetee')),
  review_note      text,
  reviewed_by      uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at      timestamptz,
  communication_id uuid REFERENCES public.communications(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_comm_submissions_status
  ON public.communication_submissions(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_comm_submissions_submitted_by
  ON public.communication_submissions(submitted_by, created_at DESC);

-- ─── 4. RLS ─────────────────────────────────────────────────────────────────
ALTER TABLE public.communication_submissions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.communication_submissions FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.communication_submissions TO authenticated;

DROP POLICY IF EXISTS comm_submissions_select ON public.communication_submissions;
CREATE POLICY comm_submissions_select
  ON public.communication_submissions FOR SELECT
  TO authenticated
  USING (submitted_by = auth.uid() OR public.is_communication_reviewer());

DROP POLICY IF EXISTS comm_submissions_insert ON public.communication_submissions;
CREATE POLICY comm_submissions_insert
  ON public.communication_submissions FOR INSERT
  TO authenticated
  WITH CHECK (
    submitted_by = auth.uid()
    AND status = 'en_attente'
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
  );

DROP POLICY IF EXISTS comm_submissions_update ON public.communication_submissions;
CREATE POLICY comm_submissions_update
  ON public.communication_submissions FOR UPDATE
  TO authenticated
  USING (
    public.is_communication_reviewer()
    OR (submitted_by = auth.uid() AND status = 'en_attente')
  )
  WITH CHECK (
    public.is_communication_reviewer()
    OR (submitted_by = auth.uid() AND status = 'en_attente')
  );

DROP POLICY IF EXISTS comm_submissions_delete ON public.communication_submissions;
CREATE POLICY comm_submissions_delete
  ON public.communication_submissions FOR DELETE
  TO authenticated
  USING (
    public.is_communication_reviewer()
    OR (submitted_by = auth.uid() AND status = 'en_attente')
  );

-- ─── 5. Garde-fous : un auteur ne peut ni auto-valider ni se réattribuer ────
CREATE OR REPLACE FUNCTION public.guard_communication_submission_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_communication_reviewer() THEN
    IF NEW.submitted_by IS DISTINCT FROM OLD.submitted_by
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.review_note IS DISTINCT FROM OLD.review_note
       OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
       OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
       OR NEW.communication_id IS DISTINCT FROM OLD.communication_id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Modification non autorisée sur une demande de communiqué.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_comm_submission_update ON public.communication_submissions;
CREATE TRIGGER trg_guard_comm_submission_update
  BEFORE UPDATE ON public.communication_submissions
  FOR EACH ROW EXECUTE FUNCTION public.guard_communication_submission_update();

-- ─── 6. Type de notification « communication_submission » ──────────────────
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_type_check CHECK (
    type = ANY (ARRAY[
      'prayer_prayed',
      'service_assigned',
      'service_accepted',
      'service_declined',
      'role_approved',
      'role_rejected',
      'new_post',
      'new_comment',
      'daily_thought',
      'general',
      'visitor_assigned',
      'onboarding_reminder',
      'protocol',
      'orator_form',
      'communication_submission'
    ]::text[])
  );

-- ─── 7. Notification aux réviseurs à la soumission ──────────────────────────
CREATE OR REPLACE FUNCTION public.notify_communication_submission()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_title text := 'Nouvelle demande de communiqué';
  v_body  text;
BEGIN
  v_body := coalesce(nullif(btrim(NEW.submitted_by_name), ''), 'Un membre')
            || ' propose : « ' || left(NEW.title, 120) || ' »';

  BEGIN
    INSERT INTO public.notifications (user_id, type, title, body, link, ref_table, ref_id)
    SELECT DISTINCT u.id,
           'communication_submission',
           v_title,
           v_body,
           '#bo?tab=communiques',
           'communication_submissions',
           NEW.id
    FROM public.user_profiles u
    WHERE u.id <> NEW.submitted_by
      AND coalesce(u.is_blocked, false) = false
      AND (
        coalesce(u.is_admin, false) = true
        OR coalesce(u.is_principal_pastor, false) = true
        OR (
          NEW.recipient = 'secretaire'
          AND u.pastor_category = 'secretaire'
        )
        OR (
          NEW.recipient = 'pasteur'
          AND (
            coalesce(u.role_level, 0) >= 4
            OR u.pastor_category IN ('pasteur', 'ancien', 'assistant_pastor')
          )
        )
      );

    -- Filet de sécurité : si aucun destinataire spécifique n'existe, alerter
    -- l'administration et les pasteurs.
    IF NOT FOUND THEN
      INSERT INTO public.notifications (user_id, type, title, body, link, ref_table, ref_id)
      SELECT DISTINCT u.id,
             'communication_submission',
             v_title,
             v_body,
             '#bo?tab=communiques',
             'communication_submissions',
             NEW.id
      FROM public.user_profiles u
      WHERE u.id <> NEW.submitted_by
        AND coalesce(u.is_blocked, false) = false
        AND (
          coalesce(u.is_admin, false) = true
          OR coalesce(u.is_principal_pastor, false) = true
          OR coalesce(u.role_level, 0) >= 4
          OR u.pastor_category = 'secretaire'
        );
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- Ne jamais bloquer l'envoi d'une demande à cause d'une notification.
    NULL;
  END;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_comm_submission_insert ON public.communication_submissions;
CREATE TRIGGER trg_notify_comm_submission_insert
  AFTER INSERT ON public.communication_submissions
  FOR EACH ROW EXECUTE FUNCTION public.notify_communication_submission();

-- ─── 8. Notification à l'auteur après publication / refus ───────────────────
CREATE OR REPLACE FUNCTION public.notify_communication_submission_review()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_title text;
  v_body  text;
BEGIN
  IF NEW.status = OLD.status OR NEW.status = 'en_attente' THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'publiee' THEN
    v_title := 'Communiqué publié';
    v_body  := 'Votre communiqué « ' || NEW.title || ' » a été validé et publié.';
  ELSE
    v_title := 'Communiqué refusé';
    v_body  := 'Votre communiqué « ' || NEW.title || ' » a été refusé.'
               || CASE WHEN NULLIF(btrim(coalesce(NEW.review_note, '')), '') IS NOT NULL
                       THEN ' Motif : ' || NEW.review_note ELSE '' END;
  END IF;

  BEGIN
    INSERT INTO public.notifications (user_id, type, title, body, link, ref_table, ref_id)
    VALUES (
      NEW.submitted_by,
      'communication_submission',
      v_title,
      v_body,
      '#dashboard',
      'communication_submissions',
      NEW.id
    );
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_comm_submission_review ON public.communication_submissions;
CREATE TRIGGER trg_notify_comm_submission_review
  AFTER UPDATE OF status ON public.communication_submissions
  FOR EACH ROW EXECUTE FUNCTION public.notify_communication_submission_review();

COMMIT;

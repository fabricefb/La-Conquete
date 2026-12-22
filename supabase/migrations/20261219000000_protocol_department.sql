-- ═══════════════════════════════════════════════════════════════════════════
-- 20261219000000 — PROTOCOLE : DÉPARTEMENT, PLANNING, RAPPORTS ET ACCÈS MEMBRES
--
-- Projet : yltlpljqhjnescqufibx (Église Évangélique La Conquête)
-- Idempotent : OUI. Transactionnel : OUI (BEGIN … COMMIT).
-- À appliquer APRÈS 20261218000000_newsletter_subscribers.sql.
--
-- Objet :
--   1. Rattacher les équipes de protocole à un département (colonne
--      protocol_teams.department_id, absente en production).
--   2. Garantir un seul créneau par jour de culte / semaine / année afin que
--      l'upsert du planning (onConflict cult_day,week_number,year) fonctionne.
--   3. Calculer côté serveur total_attendance des rapports de culte (la
--      colonne n'est pas générée en production) et mettre à jour updated_at.
--   4. Autoriser le type de notification « protocol » (rotation d'équipe).
--   5. Ouvrir aux membres actifs du département Protocole la lecture des
--      équipes, du planning et des codes vestimentaires, ainsi que la saisie
--      de leurs propres rapports et nouveaux venus. Le back-office garde tous
--      ses droits (is_backoffice()).
--   6. Permettre aux membres du département Évangélisation de consulter et de
--      suivre les nouveaux venus (section dédiée du tableau de bord).
--   7. Initialiser les 4 codes vestimentaires et les équipes Alpha / Bêta
--      uniquement si les tables sont vides.
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

-- ───────────────────────────────────────────────────────────────────────────
-- 1. Équipes rattachées au département
-- ───────────────────────────────────────────────────────────────────────────
ALTER TABLE public.protocol_teams
  ADD COLUMN IF NOT EXISTS department_id uuid
  REFERENCES public.departments(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_protocol_teams_department
  ON public.protocol_teams (department_id);

-- ───────────────────────────────────────────────────────────────────────────
-- 2. Un seul créneau par jour / semaine / année
-- ───────────────────────────────────────────────────────────────────────────
CREATE UNIQUE INDEX IF NOT EXISTS uq_protocol_schedules_slot
  ON public.protocol_schedules (cult_day, week_number, year);

-- ───────────────────────────────────────────────────────────────────────────
-- 3. Total des rapports de culte + updated_at
-- ───────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.protocol_cult_reports_before_write()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.men_count := GREATEST(COALESCE(NEW.men_count, 0), 0);
  NEW.women_count := GREATEST(COALESCE(NEW.women_count, 0), 0);
  NEW.children_count := GREATEST(COALESCE(NEW.children_count, 0), 0);
  NEW.new_comers_count := GREATEST(COALESCE(NEW.new_comers_count, 0), 0);
  NEW.empty_seats := GREATEST(COALESCE(NEW.empty_seats, 0), 0);
  NEW.total_attendance := NEW.men_count + NEW.women_count + NEW.children_count;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_cult_reports_before_write ON public.cult_reports;
CREATE TRIGGER trg_cult_reports_before_write
  BEFORE INSERT OR UPDATE ON public.cult_reports
  FOR EACH ROW EXECUTE FUNCTION public.protocol_cult_reports_before_write();

-- ───────────────────────────────────────────────────────────────────────────
-- 4. Notification de rotation d'équipe
-- ───────────────────────────────────────────────────────────────────────────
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
      'protocol'
    ]::text[])
  );

-- ───────────────────────────────────────────────────────────────────────────
-- 5. Appartenance aux départements (SECURITY DEFINER pour éviter les
--    récursions RLS sur department_members / departments)
-- ───────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.is_protocol_member()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.department_members dm
    JOIN public.departments d ON d.id = dm.department_id
    WHERE dm.user_id = auth.uid()
      AND dm.is_active = true
      AND (
        lower(coalesce(d.slug, '')) = 'protocole'
        OR lower(coalesce(d.name, '')) LIKE '%protocole%'
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.is_evangelism_member()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.department_members dm
    JOIN public.departments d ON d.id = dm.department_id
    WHERE dm.user_id = auth.uid()
      AND dm.is_active = true
      AND (
        lower(coalesce(d.slug, '')) IN ('evangelisation', 'evangelism')
        OR lower(coalesce(d.name, '')) LIKE '%évangélis%'
        OR lower(coalesce(d.name, '')) LIKE '%evangelis%'
      )
  );
$$;

REVOKE ALL ON FUNCTION public.is_protocol_member() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_evangelism_member() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_protocol_member() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_evangelism_member() TO authenticated;

-- ───────────────────────────────────────────────────────────────────────────
-- 6. Politiques RLS : membres Protocole (en plus du back-office existant)
-- ───────────────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS protocol_teams_read_protocol ON public.protocol_teams;
CREATE POLICY protocol_teams_read_protocol
  ON public.protocol_teams FOR SELECT
  TO authenticated
  USING (public.is_protocol_member());

DROP POLICY IF EXISTS protocol_team_members_read_protocol ON public.protocol_team_members;
CREATE POLICY protocol_team_members_read_protocol
  ON public.protocol_team_members FOR SELECT
  TO authenticated
  USING (public.is_protocol_member());

DROP POLICY IF EXISTS protocol_schedules_read_protocol ON public.protocol_schedules;
CREATE POLICY protocol_schedules_read_protocol
  ON public.protocol_schedules FOR SELECT
  TO authenticated
  USING (public.is_protocol_member());

DROP POLICY IF EXISTS protocol_dress_code_read_protocol ON public.protocol_dress_code;
CREATE POLICY protocol_dress_code_read_protocol
  ON public.protocol_dress_code FOR SELECT
  TO authenticated
  USING (public.is_protocol_member());

-- Rapports de culte : un membre simple lit et soumet uniquement les siens.
-- Les chefs / responsables restent couverts par la politique back-office.
DROP POLICY IF EXISTS cult_reports_select_protocol ON public.cult_reports;
CREATE POLICY cult_reports_select_protocol
  ON public.cult_reports FOR SELECT
  TO authenticated
  USING (public.is_protocol_member() AND user_id = auth.uid());

DROP POLICY IF EXISTS cult_reports_insert_protocol ON public.cult_reports;
CREATE POLICY cult_reports_insert_protocol
  ON public.cult_reports FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_protocol_member()
    AND user_id = auth.uid()
    AND status IN ('brouillon', 'soumis')
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
    AND admin_notes IS NULL
  );

-- Nouveaux venus : saisie par les membres Protocole, suivi par l'Évangélisation.
DROP POLICY IF EXISTS new_visitors_select_protocol ON public.new_visitors;
CREATE POLICY new_visitors_select_protocol
  ON public.new_visitors FOR SELECT
  TO authenticated
  USING (public.is_protocol_member() AND recorded_by = auth.uid());

DROP POLICY IF EXISTS new_visitors_insert_protocol ON public.new_visitors;
CREATE POLICY new_visitors_insert_protocol
  ON public.new_visitors FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_protocol_member()
    AND recorded_by = auth.uid()
    AND status = 'nouveau'
    AND follow_up_by IS NULL
    AND follow_up_at IS NULL
    AND follow_up_notes IS NULL
  );

DROP POLICY IF EXISTS new_visitors_select_evangelism ON public.new_visitors;
CREATE POLICY new_visitors_select_evangelism
  ON public.new_visitors FOR SELECT
  TO authenticated
  USING (public.is_evangelism_member());

DROP POLICY IF EXISTS new_visitors_update_evangelism ON public.new_visitors;
CREATE POLICY new_visitors_update_evangelism
  ON public.new_visitors FOR UPDATE
  TO authenticated
  USING (public.is_evangelism_member())
  WITH CHECK (public.is_evangelism_member());

-- Droits de table : anon n'a rien, authenticated garde les droits utiles
-- (les politiques RLS ci-dessus et les politiques back-office filtrent).
REVOKE ALL ON TABLE
  public.protocol_teams,
  public.protocol_team_members,
  public.protocol_schedules,
  public.protocol_dress_code,
  public.cult_reports,
  public.new_visitors
FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.protocol_teams,
  public.protocol_team_members,
  public.protocol_schedules,
  public.protocol_dress_code,
  public.cult_reports,
  public.new_visitors
TO authenticated;

-- ───────────────────────────────────────────────────────────────────────────
-- 7. Données initiales (idempotent, uniquement si les tables sont vides)
-- ───────────────────────────────────────────────────────────────────────────
INSERT INTO public.protocol_dress_code (cult_day, description, required_items, formality_level, icon_hint)
VALUES
  (
    'mercredi',
    'Tenue de ville décontractée mais correcte (chemise/haut blanc, pantalon/jupe sombre). Badge obligatoire.',
    ARRAY['badge'],
    'correct',
    '👔'
  ),
  (
    'vendredi',
    'Tenue de ville décontractée mais correcte (chemise/haut blanc, pantalon/jupe sombre). Badge obligatoire.',
    ARRAY['badge'],
    'correct',
    '👔'
  ),
  (
    'samedi',
    'Tenue libre et confortable (polo église si disponible, jean propre, baskets).',
    ARRAY[]::text[],
    'decontracte',
    '👕'
  ),
  (
    'dimanche',
    'Uniforme officiel et formel. Costume/cravate pour les hommes, tailleur/robe de cérémonie pour les femmes. Badge bien visible.',
    ARRAY['badge', 'uniforme', 'chaussures_fermees'],
    'formel',
    '🎩'
  )
ON CONFLICT (cult_day) DO NOTHING;

INSERT INTO public.protocol_teams (name, description, color, sort_order, department_id)
SELECT
  v.name,
  v.description,
  v.color,
  v.sort_order,
  (
    SELECT d.id
    FROM public.departments d
    WHERE lower(coalesce(d.slug, '')) = 'protocole'
       OR lower(coalesce(d.name, '')) LIKE '%protocole%'
    ORDER BY CASE WHEN lower(coalesce(d.slug, '')) = 'protocole' THEN 0 ELSE 1 END
    LIMIT 1
  )
FROM (VALUES
  ('Équipe Alpha', 'Première équipe de rotation pour le protocole et l''accueil.', '#d4a843', 1),
  ('Équipe Bêta', 'Deuxième équipe de rotation pour le protocole et l''accueil.', '#4a90d9', 2)
) AS v(name, description, color, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM public.protocol_teams);

COMMIT;

-- ═══════════════════════════════════════════════════════════════════════════
-- VÉRIFICATIONS POST-DÉPLOIEMENT (manuelles)
-- ═══════════════════════════════════════════════════════════════════════════
-- 1) Colonne department_id présente, index unique uq_protocol_schedules_slot.
-- 2) 4 codes vestimentaires et 2 équipes (Alpha, Bêta) rattachées au
--    département Protocole ; une réexécution ne crée aucun doublon.
-- 3) Un membre actif du département Protocole lit équipes / planning /
--    tenues, soumet un rapport (total_attendance calculé) et un visiteur.
-- 4) Un membre simple d'un autre département ne lit aucune ligne.
-- 5) Un membre du département Évangélisation lit et met à jour new_visitors.
-- 6) Le back-office garde l'accès complet ; anon reste refusé (401).
-- ═══════════════════════════════════════════════════════════════════════════

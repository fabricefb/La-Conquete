-- ═══════════════════════════════════════════════════════════════════════════
-- 20261214000000 — VERROUILLAGE RLS GÉNÉRAL + RPC FORMULAIRES PUBLICS
--
-- Projet : yltlpljqhjnescqufibx (Église Évangélique La Conquête)
-- Idempotent : OUI. Transactionnel : OUI (BEGIN … COMMIT).
-- À appliquer APRÈS 20261213000000_harden_rls_and_storage.sql.
--
-- Objet :
--   1. Activer la RLS sur TOUTES les tables de public et retirer les droits
--      d'écriture au rôle anon (INSERT/UPDATE/DELETE/TRUNCATE…).
--   2. Supprimer toutes les politiques permissives historiques (USING(true),
--      WITH CHECK(true), *_module_access, *_public_*, anon_*, cm_public_insert,
--      lc_messages_insert, etc.). Seules les politiques `lc_*` durcies du
--      13/12/2026 sont conservées (hors lc_messages_insert).
--   3. Recréer une lecture publique strictement limitée aux contenus destinés
--      au site (publiés / actifs), et réserver l'écriture au back-office.
--   4. Exposer les écritures publiques via des fonctions RPC SECURITY DEFINER
--      validées : contact, prière/témoignage, formulaires culte/orateur.
--   5. Exposer une lecture minimale des cultes à venir sans ouvrir
--      worship_services ni worship_form_links au rôle anon.
--
-- ⚠️ Le client public (src/lib/publicForms.ts, functions/api/contact.ts)
--    appelle ces RPC avec repli temporaire sur les requêtes directes si la
--    migration n'est pas encore appliquée. Après exécution, les écritures
--    directes anon sont refusées (42501) et seules les RPC fonctionnent.
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

-- ─── 0. Helpers d'autorisation (SECURITY DEFINER, search_path fixe) ────────

CREATE OR REPLACE FUNCTION public.is_church_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_profiles
    WHERE id = auth.uid() AND is_admin = true
  );
$$;

CREATE OR REPLACE FUNCTION public.is_pastor_or_above()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_profiles
    WHERE id = auth.uid()
      AND (is_admin = true OR is_principal_pastor = true OR role_level >= 4)
  );
$$;

CREATE OR REPLACE FUNCTION public.is_communication_manager()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_profiles
    WHERE id = auth.uid()
      AND (
        is_admin = true
        OR is_principal_pastor = true
        OR pastor_category = 'secretaire'
        OR role_level >= 3
      )
  );
$$;

-- Back-office élargi : administration, pastorat, chefs de département actifs,
-- responsables Média/Communication (role_level >= 3).
CREATE OR REPLACE FUNCTION public.is_backoffice()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    EXISTS (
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
    );
$$;

CREATE OR REPLACE FUNCTION public.is_member_or_above()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_profiles
    WHERE id = auth.uid() AND (role <> 'visitor' OR is_admin = true)
  );
$$;

-- (Ré)affirmation des helpers déjà livrés par 20261213000000.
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
  );
$$;

CREATE OR REPLACE FUNCTION public.is_department_member(p_department_id uuid)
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
      AND dm.is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.has_accepted_department_request(p_department_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.department_requests dr
    WHERE dr.department_id = p_department_id
      AND dr.user_id = auth.uid()
      AND dr.status IN ('accepte', 'accepted', 'approuve', 'approved')
  );
$$;

REVOKE ALL ON FUNCTION public.is_church_admin() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_pastor_or_above() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_communication_manager() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_backoffice() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_member_or_above() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_department_leader(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_department_member(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.has_accepted_department_request(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.is_church_admin() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_pastor_or_above() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_communication_manager() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_backoffice() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_member_or_above() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_department_leader(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_department_member(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.has_accepted_department_request(uuid) TO authenticated;

-- ─── 1. RLS sur toutes les tables + retrait total des écritures anon ───────

DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', r.relname);
  END LOOP;
END $$;

-- anon : plus aucun droit par défaut (lecture réattribuée table par table).
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
-- authenticated : droits PostgREST complets, la RLS filtre ligne à ligne.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM anon;

-- ─── 2. Suppression des politiques historiques (hors lc_* durcies) ─────────

DROP POLICY IF EXISTS lc_messages_insert ON public.contact_messages;

DO $$
DECLARE p record;
BEGIN
  FOR p IN
    SELECT tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND policyname NOT IN (
        'lc_profiles_select','lc_profiles_insert','lc_profiles_update','lc_profiles_delete',
        'lc_settings_read','lc_settings_insert','lc_settings_update','lc_settings_delete',
        'lc_contents_read','lc_contents_insert','lc_contents_update','lc_contents_delete',
        'lc_theme_read','lc_theme_insert','lc_theme_update','lc_theme_delete',
        'lc_departments_read','lc_departments_insert','lc_departments_update','lc_departments_delete',
        'lc_positions_read','lc_positions_insert','lc_positions_update','lc_positions_delete',
        'lc_dept_members_read','lc_dept_members_insert','lc_dept_members_update','lc_dept_members_delete',
        'lc_dept_requests_read','lc_dept_requests_insert','lc_dept_requests_update','lc_dept_requests_delete',
        'lc_dept_meetings_read','lc_dept_meetings_insert','lc_dept_meetings_update','lc_dept_meetings_delete',
        'lc_dept_comms_read','lc_dept_comms_insert','lc_dept_comms_update','lc_dept_comms_delete',
        'lc_audio_read','lc_audio_insert','lc_audio_update','lc_audio_delete',
        'lc_messages_read','lc_messages_update','lc_messages_delete'
      )
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', p.policyname, p.tablename);
  END LOOP;
END $$;

-- ─── 3. Contact : lecture/écriture réservées aux admins, INSERT via RPC ────

DROP POLICY IF EXISTS lock_messages_admin_insert ON public.contact_messages;
CREATE POLICY lock_messages_admin_insert ON public.contact_messages
  FOR INSERT TO authenticated WITH CHECK (public.is_church_admin());

GRANT SELECT ON TABLE public.site_settings, public.page_contents, public.theme_settings TO anon;
GRANT SELECT ON TABLE public.departments, public.positions, public.audio_tracks TO anon;

-- ─── 4. Contenus publics : lecture anon/authenticated, écriture back-office ─

-- 4.a Tables intégralement publiques (contenu du site).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'ministries','media_items','locations','pastors','pastor_items','sermons',
    'activity_cards','events','emissions','extensions','custom_icons',
    'daily_verses','daily_thoughts'
  ]
  LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS lock_%s_public_read ON public.%I', t, t);
      EXECUTE format('DROP POLICY IF EXISTS lock_%s_backoffice_all ON public.%I', t, t);
      EXECUTE format('CREATE POLICY lock_%s_public_read ON public.%I FOR SELECT TO anon, authenticated USING (true)', t, t);
      EXECUTE format('CREATE POLICY lock_%s_backoffice_all ON public.%I FOR ALL TO authenticated USING (public.is_backoffice()) WITH CHECK (public.is_backoffice())', t, t);
      EXECUTE format('GRANT SELECT ON TABLE public.%I TO anon', t);
    END IF;
  END LOOP;
END $$;

-- 4.b Tables à statut de publication (lecture filtrée).
DROP POLICY IF EXISTS lock_contents_public_read ON public.contents;
DROP POLICY IF EXISTS lock_contents_backoffice_all ON public.contents;
CREATE POLICY lock_contents_public_read ON public.contents
  FOR SELECT TO anon, authenticated USING (status = 'published');
CREATE POLICY lock_contents_backoffice_all ON public.contents
  FOR ALL TO authenticated USING (public.is_backoffice()) WITH CHECK (public.is_backoffice());
GRANT SELECT ON TABLE public.contents TO anon;

DROP POLICY IF EXISTS lock_articles_public_read ON public.articles;
DROP POLICY IF EXISTS lock_articles_backoffice_all ON public.articles;
CREATE POLICY lock_articles_public_read ON public.articles
  FOR SELECT TO anon, authenticated USING (is_published = true);
CREATE POLICY lock_articles_backoffice_all ON public.articles
  FOR ALL TO authenticated USING (public.is_backoffice()) WITH CHECK (public.is_backoffice());
GRANT SELECT ON TABLE public.articles TO anon;

DROP POLICY IF EXISTS lock_announcements_public_read ON public.announcements;
DROP POLICY IF EXISTS lock_announcements_backoffice_all ON public.announcements;
CREATE POLICY lock_announcements_public_read ON public.announcements
  FOR SELECT TO anon, authenticated USING (is_active = true);
CREATE POLICY lock_announcements_backoffice_all ON public.announcements
  FOR ALL TO authenticated USING (public.is_backoffice()) WITH CHECK (public.is_backoffice());
GRANT SELECT ON TABLE public.announcements TO anon;

DROP POLICY IF EXISTS lock_testimonials_public_read ON public.testimonials;
DROP POLICY IF EXISTS lock_testimonials_backoffice_all ON public.testimonials;
CREATE POLICY lock_testimonials_public_read ON public.testimonials
  FOR SELECT TO anon, authenticated USING (is_active = true);
CREATE POLICY lock_testimonials_backoffice_all ON public.testimonials
  FOR ALL TO authenticated USING (public.is_backoffice()) WITH CHECK (public.is_backoffice());
GRANT SELECT ON TABLE public.testimonials TO anon;

-- Communiqués : seuls les publiés actifs destinés au public sont lisibles.
-- L'accès par lien à jeton passe par la RPC get_communication_by_token().
DROP POLICY IF EXISTS lock_communications_public_read ON public.communications;
DROP POLICY IF EXISTS lock_communications_backoffice_all ON public.communications;
CREATE POLICY lock_communications_public_read ON public.communications
  FOR SELECT TO anon, authenticated
  USING (is_active = true AND status = 'published' AND audience IN ('public', 'both'));
CREATE POLICY lock_communications_backoffice_all ON public.communications
  FOR ALL TO authenticated USING (public.is_backoffice()) WITH CHECK (public.is_backoffice());
GRANT SELECT ON TABLE public.communications TO anon;

-- ─── 5. Tables communautaires (membres connectés) ───────────────────────────

-- Notifications : chacun lit / marque les siennes ; le back-office gère tout.
DROP POLICY IF EXISTS lock_notifications_select ON public.notifications;
DROP POLICY IF EXISTS lock_notifications_insert ON public.notifications;
DROP POLICY IF EXISTS lock_notifications_update ON public.notifications;
DROP POLICY IF EXISTS lock_notifications_delete ON public.notifications;
CREATE POLICY lock_notifications_select ON public.notifications
  FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_backoffice());
CREATE POLICY lock_notifications_insert ON public.notifications
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() OR public.is_backoffice());
CREATE POLICY lock_notifications_update ON public.notifications
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_backoffice())
  WITH CHECK (user_id = auth.uid() OR public.is_backoffice());
CREATE POLICY lock_notifications_delete ON public.notifications
  FOR DELETE TO authenticated USING (public.is_backoffice());

DROP POLICY IF EXISTS lock_notifprefs_all ON public.notification_preferences;
CREATE POLICY lock_notifprefs_all ON public.notification_preferences
  FOR ALL TO authenticated
  USING (user_id = auth.uid() OR public.is_backoffice())
  WITH CHECK (user_id = auth.uid() OR public.is_backoffice());

-- Demandes de prière : jamais lisibles par anon ; les confidentielles
-- restent réservées à leur auteur et au back-office.
DROP POLICY IF EXISTS lock_prayer_requests_select ON public.prayer_requests;
DROP POLICY IF EXISTS lock_prayer_requests_insert ON public.prayer_requests;
DROP POLICY IF EXISTS lock_prayer_requests_update ON public.prayer_requests;
DROP POLICY IF EXISTS lock_prayer_requests_delete ON public.prayer_requests;
CREATE POLICY lock_prayer_requests_select ON public.prayer_requests
  FOR SELECT TO authenticated
  USING (public.is_backoffice() OR user_id = auth.uid() OR is_confidential = false);
CREATE POLICY lock_prayer_requests_insert ON public.prayer_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_backoffice()
    OR user_id = auth.uid()
    OR (user_id IS NULL AND is_anonymous = true)
  );
CREATE POLICY lock_prayer_requests_update ON public.prayer_requests
  FOR UPDATE TO authenticated
  USING (public.is_backoffice() OR user_id = auth.uid())
  WITH CHECK (public.is_backoffice() OR user_id = auth.uid());
CREATE POLICY lock_prayer_requests_delete ON public.prayer_requests
  FOR DELETE TO authenticated USING (public.is_backoffice() OR user_id = auth.uid());

-- Témoignages membres (modération back-office).
DROP POLICY IF EXISTS lock_member_testimonies_select ON public.member_testimonies;
DROP POLICY IF EXISTS lock_member_testimonies_insert ON public.member_testimonies;
DROP POLICY IF EXISTS lock_member_testimonies_update ON public.member_testimonies;
DROP POLICY IF EXISTS lock_member_testimonies_delete ON public.member_testimonies;
CREATE POLICY lock_member_testimonies_select ON public.member_testimonies
  FOR SELECT TO authenticated USING (public.is_backoffice() OR user_id = auth.uid());
CREATE POLICY lock_member_testimonies_insert ON public.member_testimonies
  FOR INSERT TO authenticated WITH CHECK (public.is_backoffice() OR user_id = auth.uid());
CREATE POLICY lock_member_testimonies_update ON public.member_testimonies
  FOR UPDATE TO authenticated
  USING (public.is_backoffice() OR user_id = auth.uid())
  WITH CHECK (public.is_backoffice() OR user_id = auth.uid());
CREATE POLICY lock_member_testimonies_delete ON public.member_testimonies
  FOR DELETE TO authenticated USING (public.is_backoffice() OR user_id = auth.uid());

-- Onboarding / évaluations spirituelles : soi-même + back-office.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['onboarding_answers','spiritual_assessments','spiritual_evaluations']
  LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS lock_%s_all ON public.%I', t, t);
      EXECUTE format('CREATE POLICY lock_%s_all ON public.%I FOR ALL TO authenticated USING (public.is_backoffice() OR user_id = auth.uid()) WITH CHECK (public.is_backoffice() OR user_id = auth.uid())', t, t);
    END IF;
  END LOOP;
END $$;

-- Demandes de rôle : le membre crée/suit les siennes, le back-office décide.
DROP POLICY IF EXISTS lock_role_requests_select ON public.role_requests;
DROP POLICY IF EXISTS lock_role_requests_insert ON public.role_requests;
DROP POLICY IF EXISTS lock_role_requests_update ON public.role_requests;
DROP POLICY IF EXISTS lock_role_requests_delete ON public.role_requests;
CREATE POLICY lock_role_requests_select ON public.role_requests
  FOR SELECT TO authenticated USING (public.is_backoffice() OR user_id = auth.uid());
CREATE POLICY lock_role_requests_insert ON public.role_requests
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY lock_role_requests_update ON public.role_requests
  FOR UPDATE TO authenticated
  USING (public.is_backoffice()) WITH CHECK (public.is_backoffice());
CREATE POLICY lock_role_requests_delete ON public.role_requests
  FOR DELETE TO authenticated USING (public.is_backoffice());

-- Demandes de visite : création authentifiée, traitement back-office.
DROP POLICY IF EXISTS lock_visit_requests_select ON public.visit_requests;
DROP POLICY IF EXISTS lock_visit_requests_insert ON public.visit_requests;
DROP POLICY IF EXISTS lock_visit_requests_update ON public.visit_requests;
DROP POLICY IF EXISTS lock_visit_requests_delete ON public.visit_requests;
CREATE POLICY lock_visit_requests_select ON public.visit_requests
  FOR SELECT TO authenticated
  USING (public.is_backoffice() OR requester_id = auth.uid());
CREATE POLICY lock_visit_requests_insert ON public.visit_requests
  FOR INSERT TO authenticated
  WITH CHECK (public.is_backoffice() OR requester_id = auth.uid() OR requester_id IS NULL);
CREATE POLICY lock_visit_requests_update ON public.visit_requests
  FOR UPDATE TO authenticated
  USING (public.is_backoffice()) WITH CHECK (public.is_backoffice());
CREATE POLICY lock_visit_requests_delete ON public.visit_requests
  FOR DELETE TO authenticated USING (public.is_backoffice());

-- RSVP événements.
DROP POLICY IF EXISTS lock_event_rsvps_select ON public.event_rsvps;
DROP POLICY IF EXISTS lock_event_rsvps_insert ON public.event_rsvps;
DROP POLICY IF EXISTS lock_event_rsvps_update ON public.event_rsvps;
DROP POLICY IF EXISTS lock_event_rsvps_delete ON public.event_rsvps;
CREATE POLICY lock_event_rsvps_select ON public.event_rsvps
  FOR SELECT TO authenticated USING (public.is_backoffice() OR user_id = auth.uid());
CREATE POLICY lock_event_rsvps_insert ON public.event_rsvps
  FOR INSERT TO authenticated WITH CHECK (public.is_backoffice() OR user_id = auth.uid());
CREATE POLICY lock_event_rsvps_update ON public.event_rsvps
  FOR UPDATE TO authenticated
  USING (public.is_backoffice() OR user_id = auth.uid())
  WITH CHECK (public.is_backoffice() OR user_id = auth.uid());
CREATE POLICY lock_event_rsvps_delete ON public.event_rsvps
  FOR DELETE TO authenticated USING (public.is_backoffice() OR user_id = auth.uid());

-- Commentaires (événements / publications) et messagerie communautaire.
DROP POLICY IF EXISTS lock_event_comments_read ON public.event_comments;
DROP POLICY IF EXISTS lock_event_comments_insert ON public.event_comments;
DROP POLICY IF EXISTS lock_event_comments_update ON public.event_comments;
DROP POLICY IF EXISTS lock_event_comments_delete ON public.event_comments;
CREATE POLICY lock_event_comments_read ON public.event_comments
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY lock_event_comments_insert ON public.event_comments
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() OR public.is_backoffice());
CREATE POLICY lock_event_comments_update ON public.event_comments
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_backoffice())
  WITH CHECK (user_id = auth.uid() OR public.is_backoffice());
CREATE POLICY lock_event_comments_delete ON public.event_comments
  FOR DELETE TO authenticated USING (user_id = auth.uid() OR public.is_backoffice());
GRANT SELECT ON TABLE public.event_comments TO anon;

DROP POLICY IF EXISTS lock_post_comments_read ON public.post_comments;
DROP POLICY IF EXISTS lock_post_comments_insert ON public.post_comments;
DROP POLICY IF EXISTS lock_post_comments_update ON public.post_comments;
DROP POLICY IF EXISTS lock_post_comments_delete ON public.post_comments;
CREATE POLICY lock_post_comments_read ON public.post_comments
  FOR SELECT TO authenticated USING (true);
CREATE POLICY lock_post_comments_insert ON public.post_comments
  FOR INSERT TO authenticated WITH CHECK (author_id = auth.uid() OR public.is_backoffice());
CREATE POLICY lock_post_comments_update ON public.post_comments
  FOR UPDATE TO authenticated
  USING (author_id = auth.uid() OR public.is_backoffice())
  WITH CHECK (author_id = auth.uid() OR public.is_backoffice());
CREATE POLICY lock_post_comments_delete ON public.post_comments
  FOR DELETE TO authenticated USING (author_id = auth.uid() OR public.is_backoffice());

DROP POLICY IF EXISTS lock_chat_messages_read ON public.chat_messages;
DROP POLICY IF EXISTS lock_chat_messages_insert ON public.chat_messages;
DROP POLICY IF EXISTS lock_chat_messages_update ON public.chat_messages;
DROP POLICY IF EXISTS lock_chat_messages_delete ON public.chat_messages;
CREATE POLICY lock_chat_messages_read ON public.chat_messages
  FOR SELECT TO authenticated USING (true);
CREATE POLICY lock_chat_messages_insert ON public.chat_messages
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() OR public.is_backoffice());
CREATE POLICY lock_chat_messages_update ON public.chat_messages
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_backoffice())
  WITH CHECK (user_id = auth.uid() OR public.is_backoffice());
CREATE POLICY lock_chat_messages_delete ON public.chat_messages
  FOR DELETE TO authenticated USING (user_id = auth.uid() OR public.is_backoffice());

-- Créneaux de service : lecture par les membres, écriture back-office,
-- réponse personnelle autorisée.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['event_assignments','event_minutes','event_reminders','calendar_events','creneaux','service_plannings','service_assignments']
  LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS lock_%s_read ON public.%I', t, t);
      EXECUTE format('DROP POLICY IF EXISTS lock_%s_backoffice_write ON public.%I', t, t);
      EXECUTE format('CREATE POLICY lock_%s_read ON public.%I FOR SELECT TO authenticated USING (true)', t, t);
      EXECUTE format('CREATE POLICY lock_%s_backoffice_write ON public.%I FOR ALL TO authenticated USING (public.is_backoffice()) WITH CHECK (public.is_backoffice())', t, t);
    END IF;
  END LOOP;
END $$;

DROP POLICY IF EXISTS lock_creneau_responses_read ON public.creneau_responses;
DROP POLICY IF EXISTS lock_creneau_responses_insert ON public.creneau_responses;
DROP POLICY IF EXISTS lock_creneau_responses_update ON public.creneau_responses;
DROP POLICY IF EXISTS lock_creneau_responses_delete ON public.creneau_responses;
CREATE POLICY lock_creneau_responses_read ON public.creneau_responses
  FOR SELECT TO authenticated USING (true);
CREATE POLICY lock_creneau_responses_insert ON public.creneau_responses
  FOR INSERT TO authenticated WITH CHECK (responder_id = auth.uid() OR public.is_backoffice());
CREATE POLICY lock_creneau_responses_update ON public.creneau_responses
  FOR UPDATE TO authenticated
  USING (responder_id = auth.uid() OR public.is_backoffice())
  WITH CHECK (responder_id = auth.uid() OR public.is_backoffice());
CREATE POLICY lock_creneau_responses_delete ON public.creneau_responses
  FOR DELETE TO authenticated USING (responder_id = auth.uid() OR public.is_backoffice());

-- ─── 6. Toute table restante sans politique : back-office uniquement ────────
-- (convertis, évangélisation, protocole, inventaire, finances missionnaires,
--  planning culte worship_*, communications internes, etc.)

DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
      AND NOT EXISTS (
        SELECT 1 FROM pg_policies p
        WHERE p.schemaname = 'public' AND p.tablename = c.relname
      )
  LOOP
    EXECUTE format(
      'CREATE POLICY lock_%s_backoffice_all ON public.%I FOR ALL TO authenticated USING (public.is_backoffice()) WITH CHECK (public.is_backoffice())',
      r.relname, r.relname
    );
  END LOOP;
END $$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 7. RPC PUBLIQUES (SECURITY DEFINER, search_path fixe, validation serveur)
-- ═══════════════════════════════════════════════════════════════════════════

-- ─── 7.1 Contact ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.submit_contact_message(
  p_name text,
  p_phone text,
  p_email text DEFAULT NULL,
  p_visitor_type text DEFAULT NULL,
  p_subject text DEFAULT NULL,
  p_message text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_name text := left(btrim(coalesce(p_name, '')), 120);
  v_phone text := left(btrim(coalesce(p_phone, '')), 40);
  v_email text := left(btrim(coalesce(p_email, '')), 160);
  v_subject text := left(btrim(coalesce(p_subject, '')), 160);
  v_message text := left(btrim(coalesce(p_message, '')), 5000);
  v_visitor text := nullif(btrim(coalesce(p_visitor_type, '')), '');
  v_id uuid;
BEGIN
  IF length(v_name) < 2 THEN
    RAISE EXCEPTION 'Indiquez votre nom complet.' USING ERRCODE = '22023';
  END IF;
  IF length(regexp_replace(v_phone, '\D', '', 'g')) < 7 THEN
    RAISE EXCEPTION 'Indiquez un numéro de téléphone valide.' USING ERRCODE = '22023';
  END IF;
  IF v_email <> '' AND v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Adresse email invalide.' USING ERRCODE = '22023';
  END IF;
  IF length(v_subject) < 2 THEN
    RAISE EXCEPTION 'Précisez le sujet.' USING ERRCODE = '22023';
  END IF;
  IF length(v_message) < 5 THEN
    RAISE EXCEPTION 'Votre message est trop court.' USING ERRCODE = '22023';
  END IF;
  IF v_visitor IS NOT NULL AND v_visitor NOT IN ('nouveau', 'visiteur', 'membre', 'autre') THEN
    v_visitor := NULL;
  END IF;

  INSERT INTO public.contact_messages (name, phone, email, visitor_type, subject, message, status)
  VALUES (v_name, v_phone, v_email, v_visitor, v_subject, v_message, 'nouveau')
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$$;

-- ─── 7.2 Demande de prière publique (modération : privée, reçue) ───────────
CREATE OR REPLACE FUNCTION public.submit_public_prayer_request(
  p_name text DEFAULT NULL,
  p_content text DEFAULT NULL,
  p_is_anonymous boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_anon boolean := coalesce(p_is_anonymous, false);
  v_content text := left(btrim(coalesce(p_content, '')), 2000);
  v_name text;
  v_id uuid;
BEGIN
  IF length(v_content) < 3 THEN
    RAISE EXCEPTION 'Votre demande de prière est trop courte.' USING ERRCODE = '22023';
  END IF;

  IF v_anon THEN
    v_name := 'Anonyme';
  ELSE
    v_name := left(btrim(coalesce(p_name, '')), 80);
    IF v_name = '' AND v_uid IS NOT NULL THEN
      SELECT left(btrim(coalesce(up.full_name, '')), 80) INTO v_name
      FROM public.user_profiles up WHERE up.id = v_uid;
    END IF;
    IF v_name IS NULL OR v_name = '' THEN
      v_name := 'Anonyme';
    END IF;
  END IF;

  INSERT INTO public.prayer_requests
    (user_id, author_name, content, is_anonymous, is_confidential, status, visibility)
  VALUES
    (CASE WHEN v_anon THEN NULL ELSE v_uid END, v_name, v_content, v_anon, false, 'received', 'privee')
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$$;

-- ─── 7.3 Témoignage public (modération : pending, inactif) ──────────────────
CREATE OR REPLACE FUNCTION public.submit_public_testimony(
  p_name text DEFAULT NULL,
  p_content text DEFAULT NULL,
  p_is_anonymous boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_anon boolean := coalesce(p_is_anonymous, false);
  v_content text := left(btrim(coalesce(p_content, '')), 3000);
  v_name text;
  v_id uuid;
BEGIN
  IF length(v_content) < 5 THEN
    RAISE EXCEPTION 'Votre témoignage est trop court.' USING ERRCODE = '22023';
  END IF;

  IF v_anon THEN
    v_name := 'Anonyme';
  ELSE
    v_name := left(btrim(coalesce(p_name, '')), 80);
    IF v_name = '' AND v_uid IS NOT NULL THEN
      SELECT left(btrim(coalesce(up.full_name, '')), 80) INTO v_name
      FROM public.user_profiles up WHERE up.id = v_uid;
    END IF;
    IF v_name IS NULL OR v_name = '' THEN
      v_name := 'Anonyme';
    END IF;
  END IF;

  INSERT INTO public.testimonials
    (author_name, content, status, is_active, is_anonymous, author_id)
  VALUES
    (v_name, v_content, 'pending', false, v_anon, CASE WHEN v_anon THEN NULL ELSE v_uid END)
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$$;

-- ─── 7.4 Cultes publics à venir (date/heure/type uniquement) ────────────────
CREATE OR REPLACE FUNCTION public.get_public_worship_services()
RETURNS TABLE ("date" date, "time" text, "type" text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT ws.date, ws.time::text, ws.type::text
  FROM public.worship_services ws
  WHERE ws.status <> 'cancelled'
    AND ws.date >= CURRENT_DATE
  ORDER BY ws.date ASC, ws.time ASC
  LIMIT 6;
$$;

-- ─── 7.5 Lecture d'un formulaire culte par jeton (sans téléphone/token) ─────
CREATE OR REPLACE FUNCTION public.get_worship_form(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_link public.worship_form_links%ROWTYPE;
  v_service public.worship_services%ROWTYPE;
  v_form public.worship_orator_forms%ROWTYPE;
  v_has_form boolean := false;
  v_points jsonb := '[]'::jsonb;
  v_order jsonb := '[]'::jsonb;
  v_recos jsonb := '[]'::jsonb;
BEGIN
  IF p_token IS NULL OR length(btrim(p_token)) < 8 THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_link
  FROM public.worship_form_links
  WHERE token = btrim(p_token)
  LIMIT 1;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_service
  FROM public.worship_services
  WHERE id = v_link.service_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v_link.link_type = 'orator' THEN
    SELECT * INTO v_form
    FROM public.worship_orator_forms
    WHERE service_id = v_link.service_id
    ORDER BY submitted_at DESC NULLS LAST, created_at DESC NULLS LAST
    LIMIT 1;
    v_has_form := FOUND;

    IF v_has_form THEN
      SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.position), '[]'::jsonb)
        INTO v_points
        FROM public.worship_orator_points p
        WHERE p.form_id = v_form.id;

      SELECT coalesce(jsonb_agg(jsonb_build_object(
          'id', r.id, 'form_id', r.form_id, 'author_id', r.author_id,
          'author_name', r.author_name, 'author_role', r.author_role,
          'target', r.target, 'content', r.content, 'created_at', r.created_at
        ) ORDER BY r.created_at ASC), '[]'::jsonb)
        INTO v_recos
        FROM public.worship_form_recommendations r
        WHERE r.form_id = v_form.id AND r.target = 'orator';
    END IF;
  END IF;

  SELECT coalesce(jsonb_agg(to_jsonb(o) ORDER BY o.position, o.created_at), '[]'::jsonb)
    INTO v_order
    FROM public.worship_order_items o
    WHERE o.service_id = v_link.service_id;

  RETURN jsonb_build_object(
    'link', jsonb_build_object(
      'id', v_link.id,
      'service_id', v_link.service_id,
      'link_type', v_link.link_type,
      'recipient_name', v_link.recipient_name,
      'is_used', v_link.is_used,
      'sent_at', v_link.sent_at,
      'expires_at', v_link.expires_at,
      'created_at', v_link.created_at,
      'updated_at', v_link.updated_at
    ),
    'service', jsonb_build_object(
      'id', v_service.id,
      'date', v_service.date,
      'time', v_service.time,
      'type', v_service.type,
      'orator_name', v_service.orator_name,
      'president_name', v_service.president_name,
      'status', v_service.status,
      'notes', v_service.notes,
      'created_by', v_service.created_by,
      'is_delayed', v_service.is_delayed,
      'delayed_at', v_service.delayed_at,
      'delayed_minutes', v_service.delayed_minutes,
      'form_deadline_at', v_service.form_deadline_at,
      'created_at', v_service.created_at,
      'updated_at', v_service.updated_at
    ),
    'existing_form', CASE WHEN v_has_form THEN to_jsonb(v_form) ELSE NULL END,
    'points', v_points,
    'order_items', v_order,
    'recommendations', v_recos
  );
END;
$$;

-- ─── 7.6 Soumission du formulaire orateur ───────────────────────────────────
CREATE OR REPLACE FUNCTION public.submit_worship_orator_form(
  p_token text,
  p_orator_name text,
  p_theme text,
  p_sub_theme text DEFAULT NULL,
  p_bible_book text DEFAULT NULL,
  p_bible_chapter text DEFAULT NULL,
  p_bible_verses text DEFAULT NULL,
  p_summary text DEFAULT NULL,
  p_remarks text DEFAULT NULL,
  p_points jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_link public.worship_form_links%ROWTYPE;
  v_service public.worship_services%ROWTYPE;
  v_form public.worship_orator_forms%ROWTYPE;
  v_has_form boolean := false;
  v_name text := left(btrim(coalesce(p_orator_name, '')), 120);
  v_theme text := left(btrim(coalesce(p_theme, '')), 250);
  v_sub_theme text := nullif(left(btrim(coalesce(p_sub_theme, '')), 250), '');
  v_book text := nullif(left(btrim(coalesce(p_bible_book, '')), 100), '');
  v_chapter text := nullif(left(btrim(coalesce(p_bible_chapter, '')), 30), '');
  v_verses text := nullif(left(btrim(coalesce(p_bible_verses, '')), 600), '');
  v_summary text := nullif(left(btrim(coalesce(p_summary, '')), 6000), '');
  v_remarks text := nullif(left(btrim(coalesce(p_remarks, '')), 3000), '');
  v_points jsonb := coalesce(p_points, '[]'::jsonb);
  v_points_out jsonb;
BEGIN
  IF p_token IS NULL OR length(btrim(p_token)) < 8 THEN
    RAISE EXCEPTION 'Lien invalide ou introuvable.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_link
  FROM public.worship_form_links
  WHERE token = btrim(p_token)
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lien invalide ou introuvable.' USING ERRCODE = '22023';
  END IF;
  IF v_link.link_type <> 'orator' THEN
    RAISE EXCEPTION 'Ce lien ne correspond pas à un formulaire orateur.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_service
  FROM public.worship_services
  WHERE id = v_link.service_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Service introuvable.' USING ERRCODE = '22023';
  END IF;

  IF length(v_name) < 2 THEN
    RAISE EXCEPTION 'Le nom de l''orateur est obligatoire.' USING ERRCODE = '22023';
  END IF;
  IF length(v_theme) < 2 THEN
    RAISE EXCEPTION 'Le thème est obligatoire.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_form
  FROM public.worship_orator_forms
  WHERE service_id = v_link.service_id
  ORDER BY submitted_at DESC NULLS LAST, created_at DESC NULLS LAST
  LIMIT 1
  FOR UPDATE;
  v_has_form := FOUND;

  -- Un formulaire déjà soumis reste modifiable ; un premier envoi doit
  -- respecter l'expiration du lien et la date limite (12 h avant le culte).
  IF NOT v_has_form THEN
    IF v_link.expires_at IS NOT NULL AND v_link.expires_at < now() THEN
      RAISE EXCEPTION 'Ce lien a expiré. Contactez le département média.' USING ERRCODE = '22023';
    END IF;
    IF v_service.form_deadline_at IS NOT NULL AND v_service.form_deadline_at < now() THEN
      RAISE EXCEPTION 'La date limite pour soumettre ce formulaire est expirée. Contactez le département média.' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF jsonb_typeof(v_points) <> 'array' THEN
    v_points := '[]'::jsonb;
  END IF;
  IF jsonb_array_length(v_points) > 20 THEN
    RAISE EXCEPTION 'Trop de points dans le message (20 maximum).' USING ERRCODE = '22023';
  END IF;

  IF v_has_form THEN
    UPDATE public.worship_orator_forms SET
      orator_name = v_name,
      theme = v_theme,
      sub_theme = v_sub_theme,
      bible_book = v_book,
      bible_chapter = v_chapter,
      bible_verses = v_verses,
      summary = v_summary,
      remarks = v_remarks,
      status = 'submitted',
      submitted_at = now(),
      updated_at = now()
    WHERE id = v_form.id
    RETURNING * INTO v_form;
  ELSE
    INSERT INTO public.worship_orator_forms
      (service_id, orator_name, theme, sub_theme, bible_book, bible_chapter,
       bible_verses, summary, remarks, status, submitted_at)
    VALUES
      (v_link.service_id, v_name, v_theme, v_sub_theme, v_book, v_chapter,
       v_verses, v_summary, v_remarks, 'submitted', now())
    RETURNING * INTO v_form;
  END IF;

  DELETE FROM public.worship_orator_points WHERE form_id = v_form.id;

  INSERT INTO public.worship_orator_points (form_id, title, description, position)
  SELECT
    v_form.id,
    left(btrim(coalesce(pt->>'title', '')), 200),
    nullif(left(btrim(coalesce(pt->>'description', '')), 2000), ''),
    (ord - 1)::int
  FROM jsonb_array_elements(v_points) WITH ORDINALITY AS t(pt, ord)
  WHERE length(btrim(coalesce(pt->>'title', ''))) > 0;

  SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.position), '[]'::jsonb)
    INTO v_points_out
    FROM public.worship_orator_points p
    WHERE p.form_id = v_form.id;

  UPDATE public.worship_services
     SET status = 'orator_submitted',
         orator_name = v_name,
         updated_at = now()
   WHERE id = v_link.service_id;

  UPDATE public.worship_form_links
     SET is_used = true,
         updated_at = now()
   WHERE id = v_link.id;

  RETURN jsonb_build_object(
    'ok', true,
    'form', to_jsonb(v_form),
    'points', v_points_out
  );
END;
$$;

-- ─── 7.7 Soumission du formulaire président (ordre du culte) ────────────────
CREATE OR REPLACE FUNCTION public.submit_worship_president_form(
  p_token text,
  p_president_name text DEFAULT NULL,
  p_items jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_link public.worship_form_links%ROWTYPE;
  v_service public.worship_services%ROWTYPE;
  v_name text;
  v_items jsonb := coalesce(p_items, '[]'::jsonb);
  v_item jsonb;
  v_ord bigint;
  v_type text;
  v_duration integer;
  v_count integer := 0;
  v_out jsonb;
  v_allowed text[] := ARRAY[
    'louange','adoration','offrande','communique','predication','temoignage',
    'sainte_cene','priere_nouveaux','accueil_invites','intervention_speciale',
    'priere_finale','autre'
  ];
BEGIN
  IF p_token IS NULL OR length(btrim(p_token)) < 8 THEN
    RAISE EXCEPTION 'Lien invalide ou introuvable.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_link
  FROM public.worship_form_links
  WHERE token = btrim(p_token)
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lien invalide ou introuvable.' USING ERRCODE = '22023';
  END IF;
  IF v_link.link_type <> 'president' THEN
    RAISE EXCEPTION 'Ce lien ne correspond pas à un formulaire de président de culte.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_service
  FROM public.worship_services
  WHERE id = v_link.service_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Service introuvable.' USING ERRCODE = '22023';
  END IF;

  IF v_link.expires_at IS NOT NULL AND v_link.expires_at < now() THEN
    RAISE EXCEPTION 'Ce lien a expiré. Contactez le département média.' USING ERRCODE = '22023';
  END IF;
  IF v_service.form_deadline_at IS NOT NULL AND v_service.form_deadline_at < now() THEN
    RAISE EXCEPTION 'La date limite pour soumettre ce formulaire est expirée. Contactez le département média.' USING ERRCODE = '22023';
  END IF;

  v_name := nullif(left(btrim(coalesce(p_president_name, '')), 120), '');
  IF v_name IS NULL THEN
    v_name := nullif(left(btrim(coalesce(v_service.president_name, '')), 120), '');
  END IF;
  IF v_name IS NULL THEN
    RAISE EXCEPTION 'Le nom du président de culte est obligatoire.' USING ERRCODE = '22023';
  END IF;

  IF jsonb_typeof(v_items) <> 'array' OR jsonb_array_length(v_items) < 1 THEN
    RAISE EXCEPTION 'La grille du culte est vide.' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(v_items) > 40 THEN
    RAISE EXCEPTION 'Trop d''éléments dans la grille (40 maximum).' USING ERRCODE = '22023';
  END IF;

  -- Validation complète avant toute écriture (atomicité de la transaction).
  FOR v_item IN SELECT value FROM jsonb_array_elements(v_items)
  LOOP
    v_type := coalesce(v_item->>'item_type', '');
    IF NOT (v_type = ANY (v_allowed)) THEN
      RAISE EXCEPTION 'Type d''élément invalide : %', left(v_type, 40) USING ERRCODE = '22023';
    END IF;
    BEGIN
      v_duration := coalesce(nullif(v_item->>'duration_minutes', '')::numeric, 10)::int;
    EXCEPTION WHEN others THEN
      v_duration := 10;
    END;
    IF v_duration < 1 OR v_duration > 240 THEN
      RAISE EXCEPTION 'Durée invalide (1 à 240 minutes).' USING ERRCODE = '22023';
    END IF;
  END LOOP;

  DELETE FROM public.worship_order_items WHERE service_id = v_link.service_id;

  INSERT INTO public.worship_order_items
    (service_id, item_type, custom_label, notes, duration_minutes, position)
  SELECT
    v_link.service_id,
    t.value->>'item_type',
    nullif(left(btrim(coalesce(t.value->>'custom_label', '')), 200), ''),
    nullif(left(btrim(coalesce(t.value->>'notes', '')), 1000), ''),
    greatest(1, least(240, coalesce(nullif(t.value->>'duration_minutes', '')::numeric, 10)::int)),
    (t.ord - 1)::int
  FROM jsonb_array_elements(v_items) WITH ORDINALITY AS t(value, ord);

  SELECT count(*) INTO v_count FROM public.worship_order_items WHERE service_id = v_link.service_id;

  UPDATE public.worship_services
     SET status = 'president_submitted',
         president_name = v_name,
         updated_at = now()
   WHERE id = v_link.service_id;

  UPDATE public.worship_form_links
     SET is_used = true,
         updated_at = now()
   WHERE id = v_link.id;

  SELECT coalesce(jsonb_agg(to_jsonb(o) ORDER BY o.position), '[]'::jsonb)
    INTO v_out
    FROM public.worship_order_items o
    WHERE o.service_id = v_link.service_id;

  RETURN jsonb_build_object('ok', true, 'items', v_out, 'count', v_count);
END;
$$;

-- ─── 7.8 Communiqué par lien à jeton (sans exposer les brouillons) ──────────
-- L'ancienne version (script 34) renvoyait une table ; on passe à un objet
-- jsonb. PostgreSQL exige un DROP explicite pour changer le type de retour.
DROP FUNCTION IF EXISTS public.get_communication_by_token(text);
CREATE OR REPLACE FUNCTION public.get_communication_by_token(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.communications%ROWTYPE;
BEGIN
  IF p_token IS NULL OR length(btrim(p_token)) < 8 THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_row
  FROM public.communications c
  WHERE c.link_token = btrim(p_token)
    AND c.is_active = true
    AND c.status = 'published'
    AND (c.expires_at IS NULL OR c.expires_at > now())
  LIMIT 1;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  RETURN jsonb_build_object(
    'id', v_row.id,
    'title', v_row.title,
    'excerpt', v_row.excerpt,
    'content', v_row.content,
    'category', v_row.category,
    'published_at', v_row.published_at
  );
END;
$$;

-- ─── 7.9 Notification (remplace la RPC absente appelée par le back-office) ──
CREATE OR REPLACE FUNCTION public.create_notification(
  p_user_id uuid,
  p_type text,
  p_title text,
  p_body text DEFAULT NULL,
  p_link text DEFAULT NULL,
  p_ref_table text DEFAULT NULL,
  p_ref_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL OR p_user_id <> auth.uid() THEN
    IF NOT public.is_backoffice() THEN
      RAISE EXCEPTION 'Notification non autorisée.' USING ERRCODE = '42501';
    END IF;
  END IF;

  INSERT INTO public.notifications (user_id, type, title, body, link, ref_table, ref_id)
  VALUES (
    p_user_id,
    left(coalesce(p_type, 'info'), 60),
    left(coalesce(p_title, ''), 200),
    left(coalesce(p_body, ''), 2000),
    nullif(left(coalesce(p_link, ''), 500), ''),
    nullif(left(coalesce(p_ref_table, ''), 80), ''),
    p_ref_id
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

-- ─── 7.10 Privilèges d'exécution des RPC ────────────────────────────────────

DO $$
DECLARE f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig, p.proname
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'submit_contact_message',
        'submit_public_prayer_request',
        'submit_public_testimony',
        'get_public_worship_services',
        'get_worship_form',
        'submit_worship_orator_form',
        'submit_worship_president_form',
        'get_communication_by_token'
      )
  LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION ' || f.sig || ' FROM PUBLIC';
    EXECUTE 'GRANT EXECUTE ON FUNCTION ' || f.sig || ' TO anon, authenticated';
  END LOOP;

  FOR f IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'create_notification'
  LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION ' || f.sig || ' FROM PUBLIC';
    EXECUTE 'GRANT EXECUTE ON FUNCTION ' || f.sig || ' TO authenticated';
  END LOOP;
END $$;

COMMIT;

-- ═══════════════════════════════════════════════════════════════════════════
-- VÉRIFICATIONS POST-DÉPLOIEMENT (à exécuter manuellement)
-- ═══════════════════════════════════════════════════════════════════════════
-- 1) Aucune table public sans RLS :
--    SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
--    WHERE n.nspname='public' AND c.relkind IN ('r','p') AND NOT c.relrowsecurity;
-- 2) Aucune politique permissive anon :
--    SELECT tablename, policyname, cmd, qual, with_check FROM pg_policies
--    WHERE schemaname='public' AND roles && ARRAY['anon']::name[];
-- 3) Aucune politique WITH CHECK (true) ou USING (true) hors lecture publique :
--    SELECT tablename, policyname, cmd FROM pg_policies
--    WHERE schemaname='public' AND (qual='true' OR with_check='true')
--    ORDER BY tablename, policyname;
-- 4) Sondes REST anon (doivent toutes être 401/403) :
--    POST /rest/v1/contact_messages, /rest/v1/prayer_requests,
--    /rest/v1/testimonials, /rest/v1/worship_services,
--    /rest/v1/worship_form_links, /rest/v1/events, /rest/v1/notifications
--    GET  /rest/v1/worship_form_links, /rest/v1/notifications,
--    /rest/v1/convertis, /rest/v1/contact_messages, /rest/v1/user_profiles
-- 5) RPC publiques (200) :
--    POST /rest/v1/rpc/get_public_worship_services {}
--    POST /rest/v1/rpc/get_worship_form {"p_token":"<jeton réel>"}
--    POST /rest/v1/rpc/submit_contact_message {"p_name":…, "p_phone":…, …}
--    POST /rest/v1/rpc/submit_worship_orator_form {"p_token":…, "p_orator_name":…, "p_theme":…}
-- ═══════════════════════════════════════════════════════════════════════════

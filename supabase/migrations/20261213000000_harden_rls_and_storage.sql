-- ═══════════════════════════════════════════════════════════════════════════
-- 20261213000000 — DURCISSEMENT RLS, RÔLES ET STOCKAGE (PRODUCTION)
--
-- Projet : yltlpljqhjnescqufibx (Église Évangélique La Conquête)
-- Idempotent : OUI. Transactionnel : OUI (BEGIN … COMMIT).
--
-- Corrige les failles constatées en production :
--   1. user_profiles : aucun trigger, UPDATE ouvert à son propre profil
--      (auto-promotion is_admin / role_level), privilèges de colonnes trop
--      larges pour anon et authenticated.
--   2. site_settings / page_contents : écriture ouverte à tout compte
--      authentifié (settings_auth_*, contents_auth_*).
--   3. RLS désactivée sur departments, positions, department_members,
--      department_requests, audio_tracks, department_communications,
--      department_meetings.
--   4. Politiques storage media déjà correctes : conservées.
--
-- Les parcours applicatifs réels sont préservés :
--   - inscription + upsert du profil par le membre ;
--   - onboarding (church_status, onboarding_completed) ;
--   - demandes de département (en_attente / accepte / refuse) ;
--   - validation par les chefs (leader / chef) ;
--   - auto-réparation après acceptation d'une demande ;
--   - édition de l'horaire et des réunions par le chef ;
--   - messagerie inter-départements ;
--   - lecture publique des contenus, départements, postes et audios actifs.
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

CREATE OR REPLACE FUNCTION public.is_member_or_above()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_profiles
    WHERE id = auth.uid() AND role <> 'visitor'
  );
$$;

-- Lecture d'un profil : soi-même, administration, communication, pastorat,
-- membres connectés (profils ayant terminé l'onboarding), et chefs vis-à-vis
-- des candidats de leur département.
CREATE OR REPLACE FUNCTION public.can_view_profile(p_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    p_id = auth.uid()
    OR public.is_church_admin()
    OR public.is_communication_manager()
    OR public.is_pastor_or_above()
    OR (
      public.is_member_or_above()
      AND EXISTS (
        SELECT 1 FROM public.user_profiles up
        WHERE up.id = p_id AND up.onboarding_completed = true
      )
    )
    OR EXISTS (
      SELECT 1 FROM public.department_requests dr
      WHERE dr.user_id = p_id
        AND dr.status = 'en_attente'
        AND public.is_department_leader(dr.department_id)
    );
$$;

REVOKE ALL ON FUNCTION public.is_department_leader(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_department_member(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.has_accepted_department_request(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_view_profile(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.is_church_admin() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_communication_manager() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_pastor_or_above() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_member_or_above() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_department_leader(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_department_member(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.has_accepted_department_request(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_profile(uuid) TO authenticated;

-- ─── 1. USER_PROFILES — anti-escalade de privilèges ───────────────────────

CREATE OR REPLACE FUNCTION public.guard_user_profile_privileges()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Service role / migration / trigger auth.users : auth.uid() est NULL.
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  -- Un administrateur peut tout modifier.
  IF public.is_church_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- Un compte ordinaire ne peut jamais naître administrateur.
    NEW.is_admin := false;
    NEW.role_level := 1;
    NEW.is_principal_pastor := false;
    NEW.is_blocked := false;
    NEW.blocked_at := NULL;
    NEW.blocked_reason := NULL;
    NEW.pastor_category := NULL;
    NEW.extension_id := NULL;
    NEW.previous_role := NULL;
    NEW.role := 'visitor'::public.user_role;
    RETURN NEW;
  END IF;

  IF NEW.is_admin IS DISTINCT FROM OLD.is_admin
     OR NEW.role_level IS DISTINCT FROM OLD.role_level
     OR NEW.is_principal_pastor IS DISTINCT FROM OLD.is_principal_pastor
     OR NEW.is_blocked IS DISTINCT FROM OLD.is_blocked
     OR NEW.blocked_at IS DISTINCT FROM OLD.blocked_at
     OR NEW.blocked_reason IS DISTINCT FROM OLD.blocked_reason
     OR NEW.pastor_category IS DISTINCT FROM OLD.pastor_category
     OR NEW.extension_id IS DISTINCT FROM OLD.extension_id
     OR NEW.previous_role IS DISTINCT FROM OLD.previous_role
     OR NEW.role IS DISTINCT FROM OLD.role
  THEN
    RAISE EXCEPTION 'Modification des champs de rôle réservée aux administrateurs.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_user_profile_privileges ON public.user_profiles;
CREATE TRIGGER guard_user_profile_privileges
  BEFORE INSERT OR UPDATE ON public.user_profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_user_profile_privileges();

-- ─── 2. DEPARTMENT_REQUESTS — le candidat ne peut pas s'auto-accepter ──────

CREATE OR REPLACE FUNCTION public.guard_department_request()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  caller uuid := auth.uid();
BEGIN
  IF caller IS NULL OR public.is_church_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.user_id IS DISTINCT FROM caller THEN
      RAISE EXCEPTION 'Vous ne pouvez créer une demande que pour vous-même.'
        USING ERRCODE = '42501';
    END IF;
    NEW.status := 'en_attente';
    NEW.responded_by := NULL;
    NEW.responded_at := NULL;
    NEW.response := NULL;
    RETURN NEW;
  END IF;

  IF NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.department_id IS DISTINCT FROM OLD.department_id
  THEN
    RAISE EXCEPTION 'Le demandeur et le département ne peuvent pas être modifiés.'
      USING ERRCODE = '42501';
  END IF;

  -- Le demandeur ne peut jamais s'auto-accepter : toute modification remet
  -- la demande en attente et efface la réponse administrative.
  IF OLD.user_id = caller THEN
    NEW.status := 'en_attente';
    NEW.responded_by := NULL;
    NEW.responded_at := NULL;
    NEW.response := NULL;
    RETURN NEW;
  END IF;

  -- Chef du département ciblé : peut accepter ou refuser.
  IF public.is_department_leader(OLD.department_id) THEN
    IF NEW.status NOT IN ('en_attente', 'accepte', 'refuse') THEN
      RAISE EXCEPTION 'Statut de demande invalide.'
        USING ERRCODE = '22023';
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Modification de cette demande non autorisée.'
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS guard_department_request ON public.department_requests;
CREATE TRIGGER guard_department_request
  BEFORE INSERT OR UPDATE ON public.department_requests
  FOR EACH ROW EXECUTE FUNCTION public.guard_department_request();

-- ─── 3. Suppression de toutes les anciennes politiques des tables ciblées ──

DO $$
DECLARE p record;
BEGIN
  FOR p IN
    SELECT tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN (
        'user_profiles', 'site_settings', 'page_contents',
        'departments', 'positions', 'department_members',
        'department_requests', 'department_meetings',
        'department_communications', 'audio_tracks',
        'contact_messages', 'theme_settings'
      )
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', p.policyname, p.tablename);
  END LOOP;
END $$;

ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.page_contents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.department_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.department_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.department_meetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.department_communications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audio_tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.theme_settings ENABLE ROW LEVEL SECURITY;

-- ─── 4. USER_PROFILES — lecture contrôlée, écriture self/admin + trigger ───

CREATE POLICY lc_profiles_select ON public.user_profiles
  FOR SELECT TO authenticated
  USING (public.can_view_profile(id));

CREATE POLICY lc_profiles_insert ON public.user_profiles
  FOR INSERT TO authenticated
  WITH CHECK (id = auth.uid() OR public.is_church_admin());

CREATE POLICY lc_profiles_update ON public.user_profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid() OR public.is_church_admin())
  WITH CHECK (id = auth.uid() OR public.is_church_admin());

CREATE POLICY lc_profiles_delete ON public.user_profiles
  FOR DELETE TO authenticated
  USING (public.is_church_admin());

-- ─── 5. CONTENUS PUBLICS — lecture publique, écriture admin ────────────────

CREATE POLICY lc_settings_read ON public.site_settings
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY lc_settings_insert ON public.site_settings
  FOR INSERT TO authenticated WITH CHECK (public.is_church_admin());
CREATE POLICY lc_settings_update ON public.site_settings
  FOR UPDATE TO authenticated
  USING (public.is_church_admin()) WITH CHECK (public.is_church_admin());
CREATE POLICY lc_settings_delete ON public.site_settings
  FOR DELETE TO authenticated USING (public.is_church_admin());

CREATE POLICY lc_contents_read ON public.page_contents
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY lc_contents_insert ON public.page_contents
  FOR INSERT TO authenticated WITH CHECK (public.is_church_admin());
CREATE POLICY lc_contents_update ON public.page_contents
  FOR UPDATE TO authenticated
  USING (public.is_church_admin()) WITH CHECK (public.is_church_admin());
CREATE POLICY lc_contents_delete ON public.page_contents
  FOR DELETE TO authenticated USING (public.is_church_admin());

CREATE POLICY lc_theme_read ON public.theme_settings
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY lc_theme_insert ON public.theme_settings
  FOR INSERT TO authenticated WITH CHECK (public.is_church_admin());
CREATE POLICY lc_theme_update ON public.theme_settings
  FOR UPDATE TO authenticated
  USING (public.is_church_admin()) WITH CHECK (public.is_church_admin());
CREATE POLICY lc_theme_delete ON public.theme_settings
  FOR DELETE TO authenticated USING (public.is_church_admin());

-- ─── 6. DÉPARTEMENTS ET POSTES ─────────────────────────────────────────────

CREATE POLICY lc_departments_read ON public.departments
  FOR SELECT TO anon, authenticated
  USING (
    is_active = true
    OR public.is_church_admin()
    OR public.is_department_leader(id)
    OR public.is_department_member(id)
  );
CREATE POLICY lc_departments_insert ON public.departments
  FOR INSERT TO authenticated WITH CHECK (public.is_church_admin());
CREATE POLICY lc_departments_update ON public.departments
  FOR UPDATE TO authenticated
  USING (public.is_church_admin() OR public.is_department_leader(id))
  WITH CHECK (public.is_church_admin() OR public.is_department_leader(id));
CREATE POLICY lc_departments_delete ON public.departments
  FOR DELETE TO authenticated USING (public.is_church_admin());

CREATE POLICY lc_positions_read ON public.positions
  FOR SELECT TO anon, authenticated
  USING (
    public.is_church_admin()
    OR public.is_department_leader(department_id)
    OR public.is_department_member(department_id)
    OR EXISTS (
      SELECT 1 FROM public.departments d
      WHERE d.id = positions.department_id AND d.is_active = true
    )
  );
CREATE POLICY lc_positions_insert ON public.positions
  FOR INSERT TO authenticated
  WITH CHECK (public.is_church_admin() OR public.is_department_leader(department_id));
CREATE POLICY lc_positions_update ON public.positions
  FOR UPDATE TO authenticated
  USING (public.is_church_admin() OR public.is_department_leader(department_id))
  WITH CHECK (public.is_church_admin() OR public.is_department_leader(department_id));
CREATE POLICY lc_positions_delete ON public.positions
  FOR DELETE TO authenticated USING (public.is_church_admin());

-- ─── 7. MEMBRES DE DÉPARTEMENT ─────────────────────────────────────────────

CREATE POLICY lc_dept_members_read ON public.department_members
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_church_admin()
    OR public.is_department_leader(department_id)
    OR public.is_department_member(department_id)
  );

CREATE POLICY lc_dept_members_insert ON public.department_members
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_church_admin()
    OR public.is_department_leader(department_id)
    OR (
      user_id = auth.uid()
      AND role_in_dept IN ('pending', 'member')
      AND position_id IS NULL
      AND is_primary = false
      AND public.has_accepted_department_request(department_id)
    )
  );

CREATE POLICY lc_dept_members_update ON public.department_members
  FOR UPDATE TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_church_admin()
    OR public.is_department_leader(department_id)
  )
  WITH CHECK (
    public.is_church_admin()
    OR public.is_department_leader(department_id)
    OR (
      user_id = auth.uid()
      AND role_in_dept IN ('pending', 'member')
      AND position_id IS NULL
      AND is_primary = false
      AND public.has_accepted_department_request(department_id)
    )
  );

CREATE POLICY lc_dept_members_delete ON public.department_members
  FOR DELETE TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_church_admin()
    OR public.is_department_leader(department_id)
  );

-- ─── 8. DEMANDES DE DÉPARTEMENT ────────────────────────────────────────────

CREATE POLICY lc_dept_requests_read ON public.department_requests
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_church_admin()
    OR public.is_department_leader(department_id)
  );
CREATE POLICY lc_dept_requests_insert ON public.department_requests
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());
CREATE POLICY lc_dept_requests_update ON public.department_requests
  FOR UPDATE TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_church_admin()
    OR public.is_department_leader(department_id)
  )
  WITH CHECK (
    user_id = auth.uid()
    OR public.is_church_admin()
    OR public.is_department_leader(department_id)
  );
CREATE POLICY lc_dept_requests_delete ON public.department_requests
  FOR DELETE TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_church_admin()
    OR public.is_department_leader(department_id)
  );

-- ─── 9. RÉUNIONS ET COMMUNICATIONS DE DÉPARTEMENT ──────────────────────────

CREATE POLICY lc_dept_meetings_read ON public.department_meetings
  FOR SELECT TO authenticated
  USING (
    public.is_church_admin()
    OR public.is_department_leader(department_id)
    OR public.is_department_member(department_id)
  );
CREATE POLICY lc_dept_meetings_insert ON public.department_meetings
  FOR INSERT TO authenticated
  WITH CHECK (public.is_church_admin() OR public.is_department_leader(department_id));
CREATE POLICY lc_dept_meetings_update ON public.department_meetings
  FOR UPDATE TO authenticated
  USING (public.is_church_admin() OR public.is_department_leader(department_id))
  WITH CHECK (public.is_church_admin() OR public.is_department_leader(department_id));
CREATE POLICY lc_dept_meetings_delete ON public.department_meetings
  FOR DELETE TO authenticated
  USING (public.is_church_admin() OR public.is_department_leader(department_id));

CREATE POLICY lc_dept_comms_read ON public.department_communications
  FOR SELECT TO authenticated
  USING (
    public.is_church_admin()
    OR public.is_department_member(sender_department_id)
    OR public.is_department_member(recipient_department_id)
    OR public.is_department_leader(sender_department_id)
    OR public.is_department_leader(recipient_department_id)
  );
CREATE POLICY lc_dept_comms_insert ON public.department_communications
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_church_admin()
    OR public.is_department_member(sender_department_id)
    OR public.is_department_leader(sender_department_id)
  );
CREATE POLICY lc_dept_comms_update ON public.department_communications
  FOR UPDATE TO authenticated
  USING (
    public.is_church_admin()
    OR public.is_department_leader(sender_department_id)
    OR public.is_department_member(recipient_department_id)
  )
  WITH CHECK (
    public.is_church_admin()
    OR public.is_department_leader(sender_department_id)
    OR public.is_department_member(recipient_department_id)
  );
CREATE POLICY lc_dept_comms_delete ON public.department_communications
  FOR DELETE TO authenticated
  USING (public.is_church_admin() OR public.is_department_leader(sender_department_id));

-- ─── 10. AUDIO, MESSAGES DE CONTACT ────────────────────────────────────────

CREATE POLICY lc_audio_read ON public.audio_tracks
  FOR SELECT TO anon, authenticated
  USING (is_active = true OR public.is_church_admin());
CREATE POLICY lc_audio_insert ON public.audio_tracks
  FOR INSERT TO authenticated WITH CHECK (public.is_church_admin());
CREATE POLICY lc_audio_update ON public.audio_tracks
  FOR UPDATE TO authenticated
  USING (public.is_church_admin()) WITH CHECK (public.is_church_admin());
CREATE POLICY lc_audio_delete ON public.audio_tracks
  FOR DELETE TO authenticated USING (public.is_church_admin());

CREATE POLICY lc_messages_insert ON public.contact_messages
  FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY lc_messages_read ON public.contact_messages
  FOR SELECT TO authenticated USING (public.is_church_admin());
CREATE POLICY lc_messages_update ON public.contact_messages
  FOR UPDATE TO authenticated
  USING (public.is_church_admin()) WITH CHECK (public.is_church_admin());
CREATE POLICY lc_messages_delete ON public.contact_messages
  FOR DELETE TO authenticated USING (public.is_church_admin());

-- ─── 11. PRIVILÈGES DE TABLE — anon en lecture seule sauf formulaires ──────

REVOKE ALL ON TABLE public.user_profiles FROM anon;
REVOKE ALL ON TABLE public.department_members FROM anon;
REVOKE ALL ON TABLE public.department_requests FROM anon;
REVOKE ALL ON TABLE public.department_meetings FROM anon;
REVOKE ALL ON TABLE public.department_communications FROM anon;

REVOKE ALL ON TABLE public.site_settings FROM anon;
GRANT SELECT ON TABLE public.site_settings TO anon;

REVOKE ALL ON TABLE public.page_contents FROM anon;
GRANT SELECT ON TABLE public.page_contents TO anon;

REVOKE ALL ON TABLE public.departments FROM anon;
GRANT SELECT ON TABLE public.departments TO anon;

REVOKE ALL ON TABLE public.positions FROM anon;
GRANT SELECT ON TABLE public.positions TO anon;

REVOKE ALL ON TABLE public.audio_tracks FROM anon;
GRANT SELECT ON TABLE public.audio_tracks TO anon;

REVOKE ALL ON TABLE public.theme_settings FROM anon;
GRANT SELECT ON TABLE public.theme_settings TO anon;

REVOKE ALL ON TABLE public.contact_messages FROM anon;
GRANT INSERT ON TABLE public.contact_messages TO anon;

-- Les rôles connectés gardent les droits PostgREST utiles ; la RLS filtre.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.user_profiles, public.site_settings, public.page_contents,
  public.departments, public.positions, public.department_members,
  public.department_requests, public.department_meetings,
  public.department_communications, public.audio_tracks,
  public.contact_messages, public.theme_settings
TO authenticated;

REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE
  public.user_profiles, public.site_settings, public.page_contents,
  public.departments, public.positions, public.department_members,
  public.department_requests, public.department_meetings,
  public.department_communications, public.audio_tracks,
  public.contact_messages, public.theme_settings
FROM authenticated;

REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE
  public.site_settings, public.page_contents, public.departments,
  public.positions, public.audio_tracks, public.theme_settings,
  public.contact_messages
FROM anon;

COMMIT;

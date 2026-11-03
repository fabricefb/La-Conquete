-- ═══════════════════════════════════════════════════════════════════
-- 2026-10-30 — Suppression intégrale d'un membre + un numéro = un compte
-- À exécuter dans le SQL Editor Supabase (rôle postgres).
-- Idempotent : peut être relancé sans risque.
-- ═══════════════════════════════════════════════════════════════════

-- ─── 1. Normalisation du téléphone ────────────────────────────────
-- On compare les 9 derniers chiffres : « +243 997 030 259 »,
-- « 0997030259 » et « 997030259 » désignent le même abonné.
CREATE OR REPLACE FUNCTION public.lc_normalize_phone(p_phone text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) >= 9
      THEN right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 9)
    ELSE NULL
  END;
$$;

-- ─── 2. Unicité du numéro ─────────────────────────────────────────
-- Si des doublons existent déjà, l'index n'est pas créé : la migration
-- continue et affiche la liste à traiter (voir requête en fin de fichier).
DO $$
BEGIN
  BEGIN
    CREATE UNIQUE INDEX IF NOT EXISTS user_profiles_phone_unique
      ON public.user_profiles (public.lc_normalize_phone(phone))
      WHERE phone IS NOT NULL;
  EXCEPTION WHEN unique_violation THEN
    RAISE NOTICE 'Index d''unicité non créé : des numéros sont déjà en double. Voir la requête de contrôle en fin de fichier.';
  END;
END $$;

-- ─── 3. Le numéro est-il déjà pris ? ──────────────────────────────
-- Appelable avant l'inscription (anon autorisé) : aucune donnée
-- personnelle n'est renvoyée, seulement vrai/faux.
CREATE OR REPLACE FUNCTION public.phone_registered(p_phone text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_norm text := public.lc_normalize_phone(p_phone);
BEGIN
  IF v_norm IS NULL THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1 FROM public.user_profiles p
    WHERE public.lc_normalize_phone(p.phone) = v_norm
  ) OR EXISTS (
    SELECT 1 FROM auth.users u
    WHERE public.lc_normalize_phone(u.raw_user_meta_data->>'phone') = v_norm
  );
END;
$$;

REVOKE ALL ON FUNCTION public.phone_registered(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.phone_registered(text) TO anon, authenticated;

-- ─── 4. Suppression intégrale d'un membre (admin) ────────────────
-- Supprime les données personnelles du membre, neutralise ses
-- références dans les registres d'église, puis supprime le compte
-- d'authentification (qui emporte le profil par cascade).
CREATE OR REPLACE FUNCTION public.admin_delete_member(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_admin_id uuid := auth.uid();
  v_is_admin boolean;
  v_target_admin boolean;
  v_target_name text;
  v_deleted jsonb := '{}'::jsonb;
  v_detached jsonb := '{}'::jsonb;
  v_count bigint;
  v_fk record;
  v_targets text[][] := ARRAY[
    ['member_testimonies', 'user_id'],
    ['testimonials',       'author_id'],
    ['prayer_requests',    'user_id'],
    ['visit_requests',     'requester_id'],
    ['department_members', 'user_id'],
    ['department_requests','user_id'],
    ['role_requests',      'user_id'],
    ['notifications',      'user_id'],
    ['notification_preferences', 'user_id'],
    ['onboarding_answers', 'user_id'],
    ['spiritual_assessments', 'user_id'],
    ['spiritual_evaluations', 'user_id'],
    ['event_rsvps',        'user_id'],
    ['event_assignments',  'user_id'],
    ['event_comments',     'user_id'],
    ['creneau_responses',  'responder_id'],
    ['chat_messages',      'user_id'],
    ['protocol_team_members', 'user_id'],
    ['department_notes',   'user_id'],
    ['department_posts',   'author_id'],
    ['post_comments',      'author_id'],
    ['service_assignments','user_id'],
    ['cult_reports',       'user_id'],
    ['visitor_followups',  'visitor_id'],
    ['media_library',      'created_by']
  ];
  v_pair text[];
  v_table text;
  v_column text;
BEGIN
  -- Garde-fou : seul un administrateur peut supprimer un membre.
  SELECT coalesce(p.is_admin, false) INTO v_is_admin
  FROM public.user_profiles p WHERE p.id = v_admin_id;

  IF NOT coalesce(v_is_admin, false) THEN
    RAISE EXCEPTION 'Action réservée aux administrateurs.' USING ERRCODE = '42501';
  END IF;

  IF p_user_id = v_admin_id THEN
    RAISE EXCEPTION 'Vous ne pouvez pas supprimer votre propre compte.' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(p.full_name, p.email, 'ce membre'), coalesce(p.is_admin, false)
    INTO v_target_name, v_target_admin
  FROM public.user_profiles p WHERE p.id = p_user_id;

  IF v_target_name IS NULL THEN
    RAISE EXCEPTION 'Membre introuvable.' USING ERRCODE = 'P0002';
  END IF;

  -- Un administrateur doit d'abord être rétrogradé : on évite ainsi
  -- qu'un compte admin disparaisse sur un simple clic.
  IF v_target_admin THEN
    RAISE EXCEPTION 'Retirez d''abord les droits administrateur de %.', v_target_name
      USING ERRCODE = '42501';
  END IF;

  FOREACH v_pair SLICE 1 IN ARRAY v_targets LOOP
    v_table := v_pair[1];
    v_column := v_pair[2];
    IF to_regclass('public.' || v_table) IS NOT NULL
       AND EXISTS (
         SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = v_table AND column_name = v_column
       ) THEN
      EXECUTE format('DELETE FROM public.%I WHERE %I = $1', v_table, v_column) USING p_user_id;
      GET DIAGNOSTICS v_count = ROW_COUNT;
      IF v_count > 0 THEN
        v_deleted := v_deleted || jsonb_build_object(v_table, v_count);
      END IF;
    END IF;
  END LOOP;

  /* Filet de sécurité : toute table publique qui référence encore le
     membre sans cascade ni SET NULL bloquerait la suppression du compte.
     On neutralise la référence (colonne nullable) ou on supprime la
     ligne (colonne obligatoire). Les tables futures sont couvertes. */
  FOR v_fk IN
    SELECT tc.table_name AS t, kcu.column_name AS c, col.is_nullable AS nullable
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu
      ON kcu.constraint_name = tc.constraint_name AND kcu.constraint_schema = tc.constraint_schema
    JOIN information_schema.constraint_column_usage ccu
      ON ccu.constraint_name = tc.constraint_name AND ccu.constraint_schema = tc.constraint_schema
    JOIN information_schema.referential_constraints rc
      ON rc.constraint_name = tc.constraint_name AND rc.constraint_schema = tc.constraint_schema
    JOIN information_schema.columns col
      ON col.table_schema = tc.table_schema AND col.table_name = tc.table_name
     AND col.column_name = kcu.column_name
    WHERE tc.constraint_type = 'FOREIGN KEY'
      AND tc.table_schema = 'public'
      AND ccu.table_schema IN ('public', 'auth')
      AND ccu.table_name IN ('user_profiles', 'users')
      AND rc.delete_rule IN ('NO ACTION', 'RESTRICT')
  LOOP
    IF v_fk.nullable = 'YES' THEN
      EXECUTE format('UPDATE public.%I SET %I = NULL WHERE %I = $1', v_fk.t, v_fk.c, v_fk.c)
        USING p_user_id;
    ELSE
      EXECUTE format('DELETE FROM public.%I WHERE %I = $1', v_fk.t, v_fk.c) USING p_user_id;
    END IF;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    IF v_count > 0 THEN
      v_detached := v_detached || jsonb_build_object(v_fk.t || '.' || v_fk.c, v_count);
    END IF;
  END LOOP;

  -- Fichiers déposés dans le stockage (avatars, médias personnels).
  -- Un échec ici ne doit pas empêcher la suppression du compte.
  IF to_regclass('storage.objects') IS NOT NULL THEN
    BEGIN
      DELETE FROM storage.objects WHERE owner = p_user_id;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;

  -- Le compte d'authentification : le profil et ses dépendances en
  -- cascade partent avec lui.
  DELETE FROM auth.users WHERE id = p_user_id;
  GET DIAGNOSTICS v_count = ROW_COUNT;

  IF v_count = 0 THEN
    RAISE EXCEPTION 'Compte d''authentification introuvable.' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object('deleted', v_deleted, 'detached', v_detached, 'auth_users', v_count, 'name', v_target_name);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_member(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_delete_member(uuid) TO authenticated;

-- ─── 5. Contrôle des doublons existants ──────────────────────────
-- À exécuter après coup si l'index n'a pas pu être créé :
--   SELECT public.lc_normalize_phone(phone) AS numero,
--          count(*), array_agg(id), array_agg(full_name)
--   FROM public.user_profiles
--   WHERE phone IS NOT NULL
--   GROUP BY 1 HAVING count(*) > 1;

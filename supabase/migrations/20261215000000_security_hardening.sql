-- ═══════════════════════════════════════════════════════════════════════════
-- 20261215000000 — DURCISSEMENT COMPLÉMENTAIRE (RPC, PRIVILÈGES, STOCKAGE)
--
-- Projet : yltlpljqhjnescqufibx (Église Évangélique La Conquête)
-- Idempotent : OUI. Transactionnel : OUI (BEGIN … COMMIT).
-- À appliquer APRÈS 20261214000000_lockdown_rls_and_form_rpcs.sql.
--
-- Objet :
--   1. Retirer du rôle anon l'exécution de toute fonction SECURITY DEFINER
--      non strictement nécessaire au site public (liste blanche explicite).
--   2. Retirer l'objet obsolète submit_prayer_request().
--   3. Re-créer get_dashboard_stats(), create_department_meetings_if_not_exists()
--      avec contrôle de rôle back-office.
--   4. Sécuriser lookup_email_by_phone() (search_path fixe, numéro normalisé)
--      et recréer evangelism_public_stats() avec search_path fixe.
--   5. Activer security_invoker sur la vue v_evangelism_stats (la RLS des
--      tables sous-jacentes s'applique au lieu du propriétaire de la vue).
--   6. Formulaire culte : get_worship_form() refuse un lien expiré ou une
--      date limite dépassée ; submit_worship_orator_form() vérifie expiration
--      et date limite à CHAQUE soumission (y compris pour une mise à jour).
--   7. department_communications : un simple destinataire ne peut plus
--      modifier le contenu, l'expéditeur ou les destinataires ; seul is_read
--      est modifiable (sauf admin / chef du département expéditeur).
--   8. Limitation de débit serveur sur les RPC publiques (fenêtres glissantes
--      en base) contre le spam de contact, prières et témoignages.
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

-- ─── 1. Retrait de l'objet obsolète submit_prayer_request ──────────────────
-- Ne pas faire de REVOKE ciblé ici : si la fonction n'existe pas en production,
-- PostgreSQL lève 42883 (REVOKE n'accepte pas IF EXISTS). DROP IF EXISTS suffit
-- et supprime de toute façon les privilèges attachés à la fonction.

DROP FUNCTION IF EXISTS public.submit_prayer_request(text, text, boolean, boolean);

-- ─── 2. Balayage : aucun anon sur les fonctions SECURITY DEFINER ───────────
-- On retire PUBLIC et anon de TOUTES les fonctions SECURITY DEFINER du schéma
-- public. Les listes blanches ci-dessous réattribuent ensuite uniquement ce
-- qui est nécessaire. authenticated n'est pas révoqué globalement pour ne pas
-- casser les triggers et fonctions internes existantes.

DO $$
DECLARE f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND p.prosecdef
  LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION ' || f.sig || ' FROM PUBLIC, anon';
  END LOOP;
END $$;

-- ─── 3. Tableau de bord : réservé au back-office ───────────────────────────

CREATE OR REPLACE FUNCTION public.get_dashboard_stats()
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_result json;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_backoffice() THEN
    RAISE EXCEPTION 'Accès réservé au back-office.' USING ERRCODE = '42501';
  END IF;

  SELECT json_build_object(
    'total_members', (SELECT COUNT(*) FROM public.user_profiles),
    'new_converts_month', (SELECT COUNT(*) FROM public.convertis
      WHERE created_at >= date_trunc('month', NOW())),
    'upcoming_events', (SELECT COUNT(*) FROM public.calendar_events
      WHERE event_date >= NOW()),
    'pending_visit_requests', (SELECT COUNT(*) FROM public.visit_requests
      WHERE status = 'en_attente'),
    'open_prayer_requests', (SELECT COUNT(*) FROM public.prayer_requests
      WHERE status IN ('nouveau', 'en_priere')),
    'convertis_in_pipeline', (SELECT COUNT(*) FROM public.convertis
      WHERE pipeline_stage != 'membre_actif'),
    'unresolved_alerts', (SELECT COUNT(*) FROM public.pastoral_alerts
      WHERE status = 'ouverte')
  ) INTO v_result;

  RETURN v_result;
END;
$$;

-- ─── 4. Création de table département : réservée au back-office ────────────

CREATE OR REPLACE FUNCTION public.create_department_meetings_if_not_exists()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_backoffice() THEN
    RAISE EXCEPTION 'Accès réservé au back-office.' USING ERRCODE = '42501';
  END IF;

  CREATE TABLE IF NOT EXISTS public.department_meetings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    department_id UUID NOT NULL REFERENCES public.departments(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    meeting_date DATE NOT NULL,
    meeting_time TIME,
    location TEXT,
    agenda TEXT,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
END;
$$;

-- ─── 5. Récupération d'email par téléphone (mot de passe oublié) ───────────
-- Même numéro normalisé que l'index unique des profils (9 derniers chiffres).

CREATE OR REPLACE FUNCTION public.lookup_email_by_phone(p_phone text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT up.email
  FROM public.user_profiles up
  WHERE up.email IS NOT NULL
    AND public.lc_normalize_phone(p_phone) IS NOT NULL
    AND public.lc_normalize_phone(up.phone) = public.lc_normalize_phone(p_phone)
  LIMIT 1;
$$;

-- ─── 6. Statistiques publiques d'évangélisation (agrégats uniquement) ──────

CREATE OR REPLACE FUNCTION public.evangelism_public_stats()
RETURNS TABLE (outings bigint, contacts bigint, integrated bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    (SELECT count(*) FROM public.evangelism_outings),
    (SELECT count(*) FROM public.evangelism_contacts),
    (SELECT count(*) FROM public.evangelism_contacts WHERE status = 'integre_eglise');
$$;

-- ─── 7. Vue v_evangelism_stats : appliquer la RLS de l'appelant ─────────────

DO $$
BEGIN
  IF to_regclass('public.v_evangelism_stats') IS NOT NULL THEN
    EXECUTE 'ALTER VIEW public.v_evangelism_stats SET (security_invoker = true)';
    EXECUTE 'REVOKE ALL ON TABLE public.v_evangelism_stats FROM PUBLIC, anon';
    EXECUTE 'GRANT SELECT ON TABLE public.v_evangelism_stats TO authenticated';
  END IF;
END $$;

-- ─── 8. Formulaire culte : lecture et soumission orateur durcies ───────────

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

  IF v_link.expires_at IS NOT NULL AND v_link.expires_at < now() THEN
    RAISE EXCEPTION 'Ce lien a expiré. Contactez le département média.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_service
  FROM public.worship_services
  WHERE id = v_link.service_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v_service.form_deadline_at IS NOT NULL AND v_service.form_deadline_at < now() THEN
    RAISE EXCEPTION 'La date limite pour soumettre ce formulaire est expirée. Contactez le département média.' USING ERRCODE = '22023';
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

  -- Expiration et date limite vérifiées à CHAQUE soumission (création comme
  -- mise à jour) : la date limite est définitive.
  IF v_link.expires_at IS NOT NULL AND v_link.expires_at < now() THEN
    RAISE EXCEPTION 'Ce lien a expiré. Contactez le département média.' USING ERRCODE = '22023';
  END IF;
  IF v_service.form_deadline_at IS NOT NULL AND v_service.form_deadline_at < now() THEN
    RAISE EXCEPTION 'La date limite pour soumettre ce formulaire est expirée. Contactez le département média.' USING ERRCODE = '22023';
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

-- ─── 9. Communications départementales : destinataire = is_read seulement ───

CREATE OR REPLACE FUNCTION public.guard_department_communication_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- L'administration et le chef du département expéditeur gardent la main.
  IF public.is_church_admin() OR public.is_department_leader(OLD.sender_department_id) THEN
    RETURN NEW;
  END IF;

  -- Pour tout autre rôle autorisé par la RLS (membre destinataire), seule la
  -- colonne is_read peut changer : contenu, expéditeur et cible sont figés.
  IF (to_jsonb(NEW) - 'is_read') IS DISTINCT FROM (to_jsonb(OLD) - 'is_read') THEN
    RAISE EXCEPTION 'Seul l''état de lecture peut être modifié.' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_dept_comms_update ON public.department_communications;
CREATE TRIGGER trg_guard_dept_comms_update
  BEFORE UPDATE ON public.department_communications
  FOR EACH ROW EXECUTE FUNCTION public.guard_department_communication_update();

-- ─── 10. RPC publiques : validation + limitation de débit en base ───────────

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
  v_phone_digits text := regexp_replace(v_phone, '\D', '', 'g');
  v_id uuid;
BEGIN
  IF length(v_name) < 2 THEN
    RAISE EXCEPTION 'Indiquez votre nom complet.' USING ERRCODE = '22023';
  END IF;
  IF length(v_phone_digits) < 7 THEN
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

  -- Anti-spam : 5 messages maximum par numéro sur 10 minutes.
  IF (
    SELECT count(*) FROM public.contact_messages cm
    WHERE regexp_replace(coalesce(cm.phone, ''), '\D', '', 'g') = v_phone_digits
      AND cm.created_at > now() - interval '10 minutes'
  ) >= 5 THEN
    RAISE EXCEPTION 'Trop de messages envoyés. Réessayez dans quelques minutes.' USING ERRCODE = '54000';
  END IF;

  INSERT INTO public.contact_messages (name, phone, email, visitor_type, subject, message, status)
  VALUES (v_name, v_phone, v_email, v_visitor, v_subject, v_message, 'nouveau')
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$$;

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

  -- Anti-spam : 10 demandes par compte / 5 contenus identiques sur 10 minutes.
  IF v_uid IS NOT NULL AND (
    SELECT count(*) FROM public.prayer_requests pr
    WHERE pr.user_id = v_uid
      AND pr.created_at > now() - interval '10 minutes'
  ) >= 10 THEN
    RAISE EXCEPTION 'Trop de demandes envoyées. Réessayez dans quelques minutes.' USING ERRCODE = '54000';
  END IF;
  IF (
    SELECT count(*) FROM public.prayer_requests pr
    WHERE pr.content = v_content
      AND pr.created_at > now() - interval '10 minutes'
  ) >= 5 THEN
    RAISE EXCEPTION 'Cette demande a déjà été envoyée plusieurs fois. Réessayez plus tard.' USING ERRCODE = '54000';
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

  -- Anti-spam : 5 témoignages par compte / 3 contenus identiques sur 10 minutes.
  IF v_uid IS NOT NULL AND (
    SELECT count(*) FROM public.testimonials t
    WHERE t.author_id = v_uid
      AND t.created_at > now() - interval '10 minutes'
  ) >= 5 THEN
    RAISE EXCEPTION 'Trop de témoignages envoyés. Réessayez dans quelques minutes.' USING ERRCODE = '54000';
  END IF;
  IF (
    SELECT count(*) FROM public.testimonials t
    WHERE t.content = v_content
      AND t.created_at > now() - interval '10 minutes'
  ) >= 3 THEN
    RAISE EXCEPTION 'Ce témoignage a déjà été envoyé plusieurs fois. Réessayez plus tard.' USING ERRCODE = '54000';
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

-- ─── 11. Privilèges d'exécution : listes blanches explicites ────────────────

DO $$
DECLARE f record;
BEGIN
  -- RPC publiques accessibles sans connexion (jeton / formulaire public).
  FOR f IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prokind = 'f'
      AND p.proname IN (
        'submit_contact_message',
        'submit_public_prayer_request',
        'submit_public_testimony',
        'get_public_worship_services',
        'get_worship_form',
        'submit_worship_orator_form',
        'submit_worship_president_form',
        'get_communication_by_token',
        'lookup_email_by_phone',
        'phone_registered',
        'evangelism_public_stats'
      )
  LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION ' || f.sig || ' FROM PUBLIC, anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION ' || f.sig || ' TO anon, authenticated';
  END LOOP;

  -- Helpers d'autorisation utilisés dans les politiques RLS (anon inclus).
  FOR f IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prokind = 'f'
      AND p.proname IN (
        'is_church_admin',
        'is_pastor_or_above',
        'is_communication_manager',
        'is_backoffice',
        'is_member_or_above',
        'is_department_leader',
        'is_department_member'
      )
  LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION ' || f.sig || ' FROM PUBLIC, anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION ' || f.sig || ' TO anon, authenticated';
  END LOOP;

  -- Fonctions réservées aux comptes connectés (back-office et profil).
  FOR f IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prokind = 'f'
      AND p.proname IN (
        'has_accepted_department_request',
        'can_view_profile',
        'admin_delete_member',
        'create_notification',
        'create_department_meetings_if_not_exists',
        'get_dashboard_stats'
      )
  LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION ' || f.sig || ' FROM PUBLIC, anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION ' || f.sig || ' TO authenticated';
  END LOOP;

  -- La fonction de trigger de garde n'est appelée que par le trigger.
  FOR f IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prokind = 'f'
      AND p.proname = 'guard_department_communication_update'
  LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION ' || f.sig || ' FROM PUBLIC, anon, authenticated';
  END LOOP;
END $$;

COMMIT;

-- ═══════════════════════════════════════════════════════════════════════════
-- VÉRIFICATIONS POST-DÉPLOIEMENT (manuelles)
-- ═══════════════════════════════════════════════════════════════════════════
-- 1) Aucune fonction SECURITY DEFINER exécutable par anon hors liste blanche :
--    SELECT p.oid::regprocedure
--    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--    WHERE n.nspname = 'public' AND p.prosecdef
--      AND has_function_privilege('anon', p.oid, 'EXECUTE');
-- 2) get_dashboard_stats() et create_department_meetings_if_not_exists()
--    refusent anon (401/403) et un compte non back-office.
-- 3) get_worship_form / submit_worship_orator_form avec un lien expiré :
--    erreur « Ce lien a expiré… ».
-- 4) Un membre destinataire qui tente de modifier le contenu d'une
--    communication départementale reçoit 42501.
-- 5) v_evangelism_stats : relrowsecurity/security_invoker actif, anon sans accès.
-- ═══════════════════════════════════════════════════════════════════════════

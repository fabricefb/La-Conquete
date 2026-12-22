-- ═══════════════════════════════════════════════════════════════════════════
-- 20261222000000 — FORMULAIRE DE L'ORATEUR V2
--
-- Projet : yltlpljqhjnescqufibx (Église Évangélique La Conquête)
-- Idempotent : OUI. Transactionnel : OUI (BEGIN … COMMIT).
-- À appliquer APRÈS 20261220000000_public_event_rsvps.sql.
--
-- Objet :
--   1. Enrichir worship_orator_forms : contacts de l'orateur (téléphone,
--      e-mail, fonction, assemblée), type / langue / durée du message,
--      versets structurés (bible_references), suivi de modification
--      (first_submitted_at, edit_count) et état de traitement côté média
--      (processed_at, processed_by).
--   2. Accusé de réception des recommandations par l'orateur
--      (worship_form_recommendations.acknowledged_at).
--   3. Autoriser la notification « orator_form » (formulaire reçu / modifié).
--   4. get_worship_form() : après la date limite (ou expiration du lien), un
--      formulaire orateur déjà soumis reste lisible en lecture seule
--      (closed = true) au lieu de renvoyer une erreur. Les autres cas
--      (aucun formulaire, jeton président) conservent l'erreur d'origine.
--   5. submit_worship_orator_form() : nouveaux champs validés côté serveur,
--      conservation de la première date d'envoi, compteur de modifications,
--      remise à zéro de l'état « traité » en cas de modification, et
--      notification des responsables + équipe média.
--   6. Nouvelle RPC ack_worship_recommendation() (jeton public) pour
--      enregistrer la prise de connaissance d'une recommandation.
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

-- ───────────────────────────────────────────────────────────────────────────
-- 1. Colonnes V2 sur les formulaires orateur
-- ───────────────────────────────────────────────────────────────────────────
ALTER TABLE public.worship_orator_forms
  ADD COLUMN IF NOT EXISTS orator_phone text,
  ADD COLUMN IF NOT EXISTS orator_email text,
  ADD COLUMN IF NOT EXISTS orator_title text,
  ADD COLUMN IF NOT EXISTS orator_church text,
  ADD COLUMN IF NOT EXISTS message_language text
    CHECK (message_language IS NULL OR message_language IN ('francais', 'lingala', 'swahili')),
  ADD COLUMN IF NOT EXISTS message_type text
    CHECK (message_type IS NULL OR message_type IN ('predication', 'enseignement', 'temoignage')),
  ADD COLUMN IF NOT EXISTS duration_minutes integer
    CHECK (duration_minutes IS NULL OR (duration_minutes >= 5 AND duration_minutes <= 240)),
  ADD COLUMN IF NOT EXISTS bible_references jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS first_submitted_at timestamptz,
  ADD COLUMN IF NOT EXISTS edit_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS processed_at timestamptz,
  ADD COLUMN IF NOT EXISTS processed_by uuid REFERENCES public.user_profiles(id) ON DELETE SET NULL;

-- Reprise des formulaires existants : la première date d'envoi est celle
-- déjà connue.
UPDATE public.worship_orator_forms
   SET first_submitted_at = submitted_at
 WHERE first_submitted_at IS NULL
   AND submitted_at IS NOT NULL;

-- ───────────────────────────────────────────────────────────────────────────
-- 2. Accusé de réception des recommandations
-- ───────────────────────────────────────────────────────────────────────────
ALTER TABLE public.worship_form_recommendations
  ADD COLUMN IF NOT EXISTS acknowledged_at timestamptz;

-- ───────────────────────────────────────────────────────────────────────────
-- 3. Type de notification « orator_form »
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
      'protocol',
      'orator_form'
    ]::text[])
  );

-- ───────────────────────────────────────────────────────────────────────────
-- 4. Lecture du formulaire : verrouillage lecture seule après échéance
-- ───────────────────────────────────────────────────────────────────────────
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
  v_link_expired boolean := false;
  v_deadline_passed boolean := false;
  v_closed boolean := false;
  v_closed_reason text := NULL;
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

  v_link_expired := v_link.expires_at IS NOT NULL AND v_link.expires_at < now();
  v_deadline_passed := v_service.form_deadline_at IS NOT NULL AND v_service.form_deadline_at < now();
  v_closed := v_link_expired OR v_deadline_passed;
  IF v_link_expired THEN
    v_closed_reason := 'lien_expire';
  ELSIF v_deadline_passed THEN
    v_closed_reason := 'date_limite';
  END IF;

  IF v_link.link_type = 'orator' THEN
    SELECT * INTO v_form
    FROM public.worship_orator_forms
    WHERE service_id = v_link.service_id
    ORDER BY submitted_at DESC NULLS LAST, created_at DESC NULLS LAST
    LIMIT 1;
    v_has_form := FOUND;

    -- Après échéance : seul un formulaire déjà soumis reste consultable
    -- (lecture seule). Sinon on conserve l'erreur d'origine.
    IF v_closed THEN
      IF NOT (v_has_form AND v_form.status = 'submitted') THEN
        IF v_link_expired THEN
          RAISE EXCEPTION 'Ce lien a expiré. Contactez le département média.' USING ERRCODE = '22023';
        END IF;
        RAISE EXCEPTION 'La date limite pour soumettre ce formulaire est expirée. Contactez le département média.' USING ERRCODE = '22023';
      END IF;
    END IF;

    IF v_has_form THEN
      SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.position), '[]'::jsonb)
        INTO v_points
        FROM public.worship_orator_points p
        WHERE p.form_id = v_form.id;

      SELECT coalesce(jsonb_agg(jsonb_build_object(
          'id', r.id, 'form_id', r.form_id, 'author_id', r.author_id,
          'author_name', r.author_name, 'author_role', r.author_role,
          'target', r.target, 'content', r.content, 'created_at', r.created_at,
          'acknowledged_at', r.acknowledged_at
        ) ORDER BY r.created_at ASC), '[]'::jsonb)
        INTO v_recos
        FROM public.worship_form_recommendations r
        WHERE r.form_id = v_form.id AND r.target = 'orator';
    END IF;
  ELSE
    IF v_link_expired THEN
      RAISE EXCEPTION 'Ce lien a expiré. Contactez le département média.' USING ERRCODE = '22023';
    END IF;
    IF v_deadline_passed THEN
      RAISE EXCEPTION 'La date limite pour soumettre ce formulaire est expirée. Contactez le département média.' USING ERRCODE = '22023';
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
    'recommendations', v_recos,
    'closed', v_closed,
    'closed_reason', v_closed_reason
  );
END;
$$;

-- ───────────────────────────────────────────────────────────────────────────
-- 5. Soumission orateur V2
--    L'ancienne signature (10 paramètres) est remplacée : un appelant qui
--    n'envoie que les anciens paramètres reste compatible grâce aux valeurs
--    par défaut.
-- ───────────────────────────────────────────────────────────────────────────
DROP FUNCTION IF EXISTS public.submit_worship_orator_form(
  text, text, text, text, text, text, text, text, text, jsonb
);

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
  p_points jsonb DEFAULT '[]'::jsonb,
  p_orator_phone text DEFAULT NULL,
  p_orator_email text DEFAULT NULL,
  p_orator_title text DEFAULT NULL,
  p_orator_church text DEFAULT NULL,
  p_message_language text DEFAULT NULL,
  p_message_type text DEFAULT NULL,
  p_duration_minutes integer DEFAULT NULL,
  p_bible_references jsonb DEFAULT '[]'::jsonb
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
  v_was_submitted boolean := false;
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
  v_phone_digits text;
  v_phone text;
  v_email text;
  v_title text := nullif(left(btrim(coalesce(p_orator_title, '')), 150), '');
  v_church text := nullif(left(btrim(coalesce(p_orator_church, '')), 150), '');
  v_language text := nullif(lower(btrim(coalesce(p_message_language, ''))), '');
  v_message_type text := nullif(lower(btrim(coalesce(p_message_type, ''))), '');
  v_duration integer := p_duration_minutes;
  v_refs jsonb := coalesce(p_bible_references, '[]'::jsonb);
  v_refs_clean jsonb := '[]'::jsonb;
  v_notif_title text;
  v_notif_body text;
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

  -- Téléphone / WhatsApp : chiffres uniquement, 09… → 243…, 00… retiré.
  IF btrim(coalesce(p_orator_phone, '')) <> '' THEN
    v_phone_digits := regexp_replace(p_orator_phone, '[^0-9]', '', 'g');
    IF left(v_phone_digits, 2) = '00' THEN
      v_phone_digits := substr(v_phone_digits, 3);
    END IF;
    IF left(v_phone_digits, 1) = '0' THEN
      v_phone_digits := '243' || substr(v_phone_digits, 2);
    END IF;
    v_phone := nullif(left(v_phone_digits, 20), '');
    IF v_phone IS NULL OR length(v_phone) < 9 OR length(v_phone) > 15 THEN
      RAISE EXCEPTION 'Numéro de téléphone / WhatsApp invalide.' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF btrim(coalesce(p_orator_email, '')) <> '' THEN
    v_email := left(btrim(p_orator_email), 160);
    IF v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
      RAISE EXCEPTION 'Adresse e-mail invalide.' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF v_language IS NOT NULL AND v_language NOT IN ('francais', 'lingala', 'swahili') THEN
    RAISE EXCEPTION 'Langue du message invalide.' USING ERRCODE = '22023';
  END IF;
  IF v_message_type IS NOT NULL AND v_message_type NOT IN ('predication', 'enseignement', 'temoignage') THEN
    RAISE EXCEPTION 'Type de message invalide.' USING ERRCODE = '22023';
  END IF;
  IF v_duration IS NOT NULL AND (v_duration < 5 OR v_duration > 240) THEN
    RAISE EXCEPTION 'Durée du message invalide (entre 5 et 240 minutes).' USING ERRCODE = '22023';
  END IF;

  -- Versets structurés : objets { book, book_number, chapter, verses, text }.
  IF jsonb_typeof(v_refs) <> 'array' THEN
    v_refs := '[]'::jsonb;
  END IF;
  IF jsonb_array_length(v_refs) > 30 THEN
    RAISE EXCEPTION 'Trop de versets (30 maximum).' USING ERRCODE = '22023';
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'book', left(btrim(coalesce(r->>'book', '')), 60),
      'book_number', CASE
        WHEN coalesce(r->>'book_number', '') ~ '^[0-9]{1,2}$' THEN (r->>'book_number')::int
        ELSE NULL
      END,
      'chapter', left(btrim(coalesce(r->>'chapter', '')), 10),
      'verses', left(btrim(coalesce(r->>'verses', '')), 30),
      'text', left(btrim(coalesce(r->>'text', '')), 1500)
    ) ORDER BY ord), '[]'::jsonb)
    INTO v_refs_clean
    FROM jsonb_array_elements(v_refs) WITH ORDINALITY AS t(r, ord)
    WHERE length(btrim(coalesce(r->>'book', ''))) > 0;

  SELECT * INTO v_form
  FROM public.worship_orator_forms
  WHERE service_id = v_link.service_id
  ORDER BY submitted_at DESC NULLS LAST, created_at DESC NULLS LAST
  LIMIT 1
  FOR UPDATE;
  v_has_form := FOUND;
  v_was_submitted := v_has_form AND v_form.status = 'submitted';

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
      orator_phone = v_phone,
      orator_email = v_email,
      orator_title = v_title,
      orator_church = v_church,
      message_language = v_language,
      message_type = v_message_type,
      duration_minutes = v_duration,
      bible_references = v_refs_clean,
      status = 'submitted',
      first_submitted_at = coalesce(v_form.first_submitted_at, v_form.submitted_at, now()),
      edit_count = coalesce(v_form.edit_count, 0) + CASE WHEN v_was_submitted THEN 1 ELSE 0 END,
      -- Une modification après traitement remet la fiche dans « à traiter ».
      processed_at = CASE WHEN v_form.processed_at IS NOT NULL THEN NULL ELSE v_form.processed_at END,
      processed_by = CASE WHEN v_form.processed_at IS NOT NULL THEN NULL ELSE v_form.processed_by END,
      submitted_at = now(),
      updated_at = now()
    WHERE id = v_form.id
    RETURNING * INTO v_form;
  ELSE
    INSERT INTO public.worship_orator_forms
      (service_id, orator_name, theme, sub_theme, bible_book, bible_chapter,
       bible_verses, summary, remarks, orator_phone, orator_email, orator_title,
       orator_church, message_language, message_type, duration_minutes,
       bible_references, status, submitted_at, first_submitted_at, edit_count)
    VALUES
      (v_link.service_id, v_name, v_theme, v_sub_theme, v_book, v_chapter,
       v_verses, v_summary, v_remarks, v_phone, v_email, v_title,
       v_church, v_language, v_message_type, v_duration,
       v_refs_clean, 'submitted', now(), now(), 0)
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

  -- Notification de l'équipe (responsables + département média). Ne bloque
  -- jamais la soumission de l'orateur en cas d'incident sur les notifications.
  BEGIN
    v_notif_title := CASE WHEN v_was_submitted THEN 'Formulaire orateur modifié' ELSE 'Formulaire orateur reçu' END;
    v_notif_body := v_name || ' — « ' || v_theme || ' » · culte du ' || to_char(v_service.date, 'DD/MM/YYYY');

    INSERT INTO public.notifications (user_id, type, title, body, link, ref_table, ref_id)
    SELECT DISTINCT u.id, 'orator_form', v_notif_title, v_notif_body, '/#/admin', 'worship_orator_forms', v_form.id
    FROM public.user_profiles u
    WHERE coalesce(u.is_blocked, false) = false
      AND (
        coalesce(u.role_level, 0) >= 3
        OR coalesce(u.is_admin, false) = true
        OR coalesce(u.is_principal_pastor, false) = true
        OR EXISTS (
          SELECT 1
          FROM public.department_members dm
          JOIN public.departments d ON d.id = dm.department_id
          WHERE dm.user_id = u.id
            AND dm.is_active = true
            AND (
              lower(coalesce(d.slug, '')) IN ('media', 'medias', 'multimedia', 'communication', 'media-communication')
              OR lower(coalesce(d.name, '')) LIKE '%média%'
              OR lower(coalesce(d.name, '')) LIKE '%media%'
              OR lower(coalesce(d.name, '')) LIKE '%communication%'
            )
        )
      );
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RETURN jsonb_build_object(
    'ok', true,
    'form', to_jsonb(v_form),
    'points', v_points_out
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_worship_orator_form(
  text, text, text, text, text, text, text, text, text, jsonb,
  text, text, text, text, text, text, integer, jsonb
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_worship_orator_form(
  text, text, text, text, text, text, text, text, text, jsonb,
  text, text, text, text, text, text, integer, jsonb
) TO anon, authenticated;

-- ───────────────────────────────────────────────────────────────────────────
-- 6. Accusé de réception d'une recommandation par l'orateur (jeton public)
-- ───────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.ack_worship_recommendation(
  p_token text,
  p_recommendation_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_link public.worship_form_links%ROWTYPE;
  v_rec public.worship_form_recommendations%ROWTYPE;
  v_ack timestamptz;
BEGIN
  IF p_token IS NULL OR length(btrim(p_token)) < 8 OR p_recommendation_id IS NULL THEN
    RAISE EXCEPTION 'Recommandation introuvable.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_link
  FROM public.worship_form_links
  WHERE token = btrim(p_token)
  LIMIT 1;
  IF NOT FOUND OR v_link.link_type <> 'orator' THEN
    RAISE EXCEPTION 'Recommandation introuvable.' USING ERRCODE = '22023';
  END IF;

  SELECT r.* INTO v_rec
  FROM public.worship_form_recommendations r
  JOIN public.worship_orator_forms f ON f.id = r.form_id
  WHERE r.id = p_recommendation_id
    AND f.service_id = v_link.service_id
    AND r.target = 'orator'
  FOR UPDATE OF r;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Recommandation introuvable.' USING ERRCODE = '22023';
  END IF;

  v_ack := coalesce(v_rec.acknowledged_at, now());
  IF v_rec.acknowledged_at IS NULL THEN
    UPDATE public.worship_form_recommendations
       SET acknowledged_at = v_ack
     WHERE id = v_rec.id;
  END IF;

  RETURN jsonb_build_object('ok', true, 'acknowledged_at', v_ack);
END;
$$;

REVOKE ALL ON FUNCTION public.ack_worship_recommendation(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ack_worship_recommendation(text, uuid) TO anon, authenticated;

COMMIT;

-- ═══════════════════════════════════════════════════════════════════════════
-- VÉRIFICATIONS POST-DÉPLOIEMENT (manuelles)
-- ═══════════════════════════════════════════════════════════════════════════
-- 1) Colonnes V2 présentes sur worship_orator_forms ; acknowledged_at sur
--    worship_form_recommendations.
-- 2) Un appel anon à get_worship_form avec un jeton valide renvoie
--    closed = false avant échéance.
-- 3) submit_worship_orator_form avec les 18 paramètres enregistre téléphone,
--    fonction, assemblée, langue, type, durée et bible_references ; un second
--    envoi incrémente edit_count et conserve first_submitted_at.
-- 4) Après la date limite : get_worship_form renvoie la fiche soumise avec
--    closed = true (lecture seule) ; submit_worship_orator_form refuse.
-- 5) Un appel anon à l'ancienne signature (10 paramètres) n'existe plus :
--    seule la nouvelle signature répond.
-- 6) ack_worship_recommendation accepte une recommandation du formulaire lié
--    au jeton et refuse tout autre identifiant.
-- 7) Les notifications « orator_form » sont créées pour les responsables et
--    l'équipe média, sans faire échouer la soumission en cas d'erreur.
-- ═══════════════════════════════════════════════════════════════════════════

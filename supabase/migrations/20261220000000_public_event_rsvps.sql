-- ═══════════════════════════════════════════════════════════════════════════
-- 20261220000000 — RSVP PUBLIC AUX ÉVÉNEMENTS (INVITÉS SANS COMPTE)
--
-- Projet : yltlpljqhjnescqufibx (Église Évangélique La Conquête)
-- Idempotent : OUI. Transactionnel : OUI (BEGIN … COMMIT).
-- À appliquer APRÈS 20261219000000_protocol_department.sql.
--
-- Objet :
--   1. Permettre à un visiteur sans compte de confirmer sa présence
--      (« going ») ou son intérêt (« maybe ») à un événement à venir, avec
--      nom, email et téléphone facultatif.
--   2. Réutiliser event_rsvps (les compteurs du tableau de bord et du
--      back-office incluent ainsi les réponses des invités) : user_id devient
--      nullable, les colonnes invité sont ajoutées et un index unique par
--      événement + email évite les doublons.
--   3. La table reste fermée en écriture directe aux visiteurs : seule la RPC
--      SECURITY DEFINER submit_public_event_rsvp() écrit, avec validation
--      serveur. anon ne lit jamais les lignes.
--   4. get_event_rsvp_counts() n'expose que des totaux agrégés (aucune donnée
--      personnelle), pour la page publique et le tableau de bord membre.
--   5. Le back-office (is_backoffice()) garde la lecture complète des
--      réponses via les politiques existantes.
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

-- ───────────────────────────────────────────────────────────────────────────
-- 1. Schéma : invités sans compte
-- ───────────────────────────────────────────────────────────────────────────
ALTER TABLE public.event_rsvps
  ALTER COLUMN user_id DROP NOT NULL;

ALTER TABLE public.event_rsvps
  ADD COLUMN IF NOT EXISTS guest_name text,
  ADD COLUMN IF NOT EXISTS guest_email text,
  ADD COLUMN IF NOT EXISTS guest_phone text;

ALTER TABLE public.event_rsvps
  ADD COLUMN IF NOT EXISTS guest_email_normalized text
  GENERATED ALWAYS AS (lower(btrim(guest_email))) STORED;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'event_rsvps_identity_check'
      AND conrelid = 'public.event_rsvps'::regclass
  ) THEN
    ALTER TABLE public.event_rsvps
      ADD CONSTRAINT event_rsvps_identity_check
      CHECK (user_id IS NOT NULL OR (guest_name IS NOT NULL AND guest_email IS NOT NULL));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'event_rsvps_guest_name_len'
      AND conrelid = 'public.event_rsvps'::regclass
  ) THEN
    ALTER TABLE public.event_rsvps
      ADD CONSTRAINT event_rsvps_guest_name_len
      CHECK (guest_name IS NULL OR char_length(guest_name) BETWEEN 2 AND 120);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'event_rsvps_guest_email_len'
      AND conrelid = 'public.event_rsvps'::regclass
  ) THEN
    ALTER TABLE public.event_rsvps
      ADD CONSTRAINT event_rsvps_guest_email_len
      CHECK (guest_email IS NULL OR char_length(guest_email) BETWEEN 5 AND 160);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'event_rsvps_guest_phone_len'
      AND conrelid = 'public.event_rsvps'::regclass
  ) THEN
    ALTER TABLE public.event_rsvps
      ADD CONSTRAINT event_rsvps_guest_phone_len
      CHECK (guest_phone IS NULL OR char_length(guest_phone) <= 40);
  END IF;
END
$$;

-- Les lignes de membres ont guest_email_normalized NULL : NULL étant distinct
-- dans un index unique, plusieurs membres peuvent répondre au même événement.
-- Une même adresse invitée ne crée qu'une ligne par événement (mise à jour).
CREATE UNIQUE INDEX IF NOT EXISTS uq_event_rsvps_guest_email
  ON public.event_rsvps (event_id, guest_email_normalized);

CREATE INDEX IF NOT EXISTS idx_event_rsvps_event_status
  ON public.event_rsvps (event_id, status);

-- ───────────────────────────────────────────────────────────────────────────
-- 2. Réponse publique (invité sans compte)
-- ───────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.submit_public_event_rsvp(
  p_event_id uuid,
  p_name text,
  p_email text,
  p_phone text DEFAULT NULL,
  p_status text DEFAULT 'going'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_name text := left(btrim(coalesce(p_name, '')), 120);
  v_email text := lower(left(btrim(coalesce(p_email, '')), 160));
  v_phone text := nullif(left(btrim(coalesce(p_phone, '')), 40), '');
  v_status text := coalesce(nullif(lower(btrim(coalesce(p_status, ''))), ''), 'going');
BEGIN
  IF p_event_id IS NULL THEN
    RAISE EXCEPTION 'Événement introuvable.' USING ERRCODE = '22023';
  END IF;

  IF char_length(v_name) < 2 THEN
    RAISE EXCEPTION 'Merci d’indiquer votre nom complet.' USING ERRCODE = '22023';
  END IF;

  IF length(v_email) < 5 OR length(v_email) > 160
     OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Adresse email invalide.' USING ERRCODE = '22023';
  END IF;

  IF v_status NOT IN ('going', 'maybe') THEN
    RAISE EXCEPTION 'Réponse invalide.' USING ERRCODE = '22023';
  END IF;

  -- Un événement reste ouvert aux réponses le jour même (marge d'un jour
  -- pour absorber les décalages de fuseau horaire).
  IF NOT EXISTS (
    SELECT 1
    FROM public.events e
    WHERE e.id = p_event_id
      AND e.event_date >= now() - interval '1 day'
  ) THEN
    RAISE EXCEPTION 'Cet événement n’est plus ouvert aux réponses.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.event_rsvps (
    event_id,
    user_id,
    status,
    guest_name,
    guest_email,
    guest_phone
  ) VALUES (
    p_event_id,
    NULL,
    v_status,
    v_name,
    v_email,
    v_phone
  )
  ON CONFLICT (event_id, guest_email_normalized) DO UPDATE
    SET status = excluded.status,
        guest_name = excluded.guest_name,
        guest_phone = coalesce(excluded.guest_phone, public.event_rsvps.guest_phone)
    WHERE public.event_rsvps.user_id IS NULL;

  RETURN jsonb_build_object('ok', true, 'status', v_status);
END;
$$;

REVOKE ALL ON FUNCTION public.submit_public_event_rsvp(uuid, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_public_event_rsvp(uuid, text, text, text, text) TO anon, authenticated;

-- ───────────────────────────────────────────────────────────────────────────
-- 3. Compteurs agrégés publics (aucune donnée personnelle)
-- ───────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_event_rsvp_counts(p_event_ids uuid[])
RETURNS TABLE (event_id uuid, going integer, maybe integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    r.event_id,
    count(*) FILTER (WHERE r.status = 'going')::integer AS going,
    count(*) FILTER (WHERE r.status = 'maybe')::integer AS maybe
  FROM public.event_rsvps r
  WHERE p_event_ids IS NOT NULL
    AND r.event_id = ANY (p_event_ids)
  GROUP BY r.event_id;
$$;

REVOKE ALL ON FUNCTION public.get_event_rsvp_counts(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_event_rsvp_counts(uuid[]) TO anon, authenticated;

-- ───────────────────────────────────────────────────────────────────────────
-- 4. Droits de table (les politiques RLS existantes restent en place)
-- ───────────────────────────────────────────────────────────────────────────
REVOKE ALL ON TABLE public.event_rsvps FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.event_rsvps TO authenticated;

COMMIT;

-- ═══════════════════════════════════════════════════════════════════════════
-- VÉRIFICATIONS POST-DÉPLOIEMENT (manuelles)
-- ═══════════════════════════════════════════════════════════════════════════
-- 1) anon ne lit ni n'écrit directement event_rsvps :
--    GET  /rest/v1/event_rsvps                       → 401/42501
--    POST /rest/v1/event_rsvps                       → 401/42501
-- 2) anon peut répondre via la RPC :
--    POST /rest/v1/rpc/submit_public_event_rsvp
--      {"p_event_id":"<uuid>","p_name":"Visiteur Test",
--       "p_email":"visiteur@example.com","p_status":"going"}
--    → {"ok": true, "status": "going"} ; une seconde réponse avec le même
--      email met à jour la ligne sans doublon.
-- 3) anon lit les totaux via /rest/v1/rpc/get_event_rsvp_counts
--    {"p_event_ids":["<uuid>"]} → [{event_id, going, maybe}].
-- 4) Un membre connecté ne voit que sa propre ligne ; le back-office voit
--    toutes les réponses (invités + membres).
-- 5) Un événement passé ou une email invalide est refusé (message français).
-- ═══════════════════════════════════════════════════════════════════════════

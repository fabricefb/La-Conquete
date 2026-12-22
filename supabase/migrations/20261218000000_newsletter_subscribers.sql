-- ═══════════════════════════════════════════════════════════════════════════
-- 20261218000000 — NEWSLETTER : ABONNÉS PUBLICS ET DÉSINSCRIPTION
--
-- Projet : yltlpljqhjnescqufibx (Église Évangélique La Conquête)
-- Idempotent : OUI. Transactionnel : OUI (BEGIN … COMMIT).
-- À appliquer APRÈS 20261217000000_public_visit_requests.sql.
--
-- Objet :
--   1. Recevoir les inscriptions à la lettre d'information depuis le site,
--      avec consentement explicite et sans exposer la liste des abonnés.
--   2. La table newsletter_subscribers reste fermée en écriture directe à
--      anon et authenticated ; seules les RPC SECURITY DEFINER écrivent.
--   3. Le back-office (is_backoffice()) peut consulter, mettre à jour ou
--      supprimer les abonnés, mais jamais les visiteurs du site.
--   4. Un jeton aléatoire par abonné permet une désinscription en un clic.
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

CREATE TABLE IF NOT EXISTS public.newsletter_subscribers (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email              TEXT NOT NULL,
  email_normalized   TEXT GENERATED ALWAYS AS (lower(btrim(email))) STORED,
  name               TEXT,
  phone              TEXT,
  source             TEXT NOT NULL DEFAULT 'site',
  status             TEXT NOT NULL DEFAULT 'confirmed'
    CHECK (status IN ('pending', 'confirmed', 'unsubscribed')),
  consent_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  confirmed_at       TIMESTAMPTZ,
  unsubscribed_at    TIMESTAMPTZ,
  unsubscribe_token  UUID NOT NULL DEFAULT gen_random_uuid(),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT newsletter_subscribers_email_len
    CHECK (char_length(email) BETWEEN 5 AND 160),
  CONSTRAINT newsletter_subscribers_name_len
    CHECK (name IS NULL OR char_length(name) <= 120),
  CONSTRAINT newsletter_subscribers_phone_len
    CHECK (phone IS NULL OR char_length(phone) <= 40),
  CONSTRAINT newsletter_subscribers_source_len
    CHECK (char_length(source) BETWEEN 1 AND 40)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_newsletter_subscribers_email
  ON public.newsletter_subscribers (email_normalized);
CREATE UNIQUE INDEX IF NOT EXISTS uq_newsletter_subscribers_token
  ON public.newsletter_subscribers (unsubscribe_token);
CREATE INDEX IF NOT EXISTS idx_newsletter_subscribers_status
  ON public.newsletter_subscribers (status, created_at DESC);

ALTER TABLE public.newsletter_subscribers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS newsletter_subscribers_select_backoffice ON public.newsletter_subscribers;
CREATE POLICY newsletter_subscribers_select_backoffice
  ON public.newsletter_subscribers FOR SELECT
  TO authenticated
  USING (public.is_backoffice());

DROP POLICY IF EXISTS newsletter_subscribers_update_backoffice ON public.newsletter_subscribers;
CREATE POLICY newsletter_subscribers_update_backoffice
  ON public.newsletter_subscribers FOR UPDATE
  TO authenticated
  USING (public.is_backoffice())
  WITH CHECK (public.is_backoffice());

DROP POLICY IF EXISTS newsletter_subscribers_delete_backoffice ON public.newsletter_subscribers;
CREATE POLICY newsletter_subscribers_delete_backoffice
  ON public.newsletter_subscribers FOR DELETE
  TO authenticated
  USING (public.is_backoffice());

-- Aucun accès direct pour les visiteurs. Le back-office garde la lecture et
-- la gestion, mais l'insertion passe uniquement par la RPC ci-dessous.
REVOKE ALL ON TABLE public.newsletter_subscribers FROM anon;
REVOKE ALL ON TABLE public.newsletter_subscribers FROM authenticated;
GRANT SELECT, UPDATE, DELETE ON TABLE public.newsletter_subscribers TO authenticated;

-- ───────────────────────────────────────────────────────────────────────────
-- Inscription publique : consentement explicite, validation serveur, réponse
-- identique que l'adresse soit déjà inscrite ou non (pas d'énumération).
-- ───────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.subscribe_newsletter(
  p_email text,
  p_name text DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_source text DEFAULT 'site'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_name text := nullif(left(btrim(coalesce(p_name, '')), 120), '');
  v_phone text := nullif(left(btrim(coalesce(p_phone, '')), 40), '');
  v_source text := left(coalesce(nullif(btrim(coalesce(p_source, '')), ''), 'site'), 40);
  v_status text;
BEGIN
  IF length(v_email) < 5 OR length(v_email) > 160
     OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Adresse email invalide.' USING ERRCODE = '22023';
  END IF;

  SELECT status INTO v_status
  FROM public.newsletter_subscribers
  WHERE email_normalized = v_email;

  -- Une personne désinscrite n'est jamais réabonnée automatiquement : elle
  -- doit nous écrire ou utiliser le formulaire de contact. Cela empêche un
  -- tiers de la réinscrire contre son gré.
  IF v_status = 'unsubscribed' THEN
    RETURN jsonb_build_object('ok', true);
  END IF;

  INSERT INTO public.newsletter_subscribers (
    email,
    name,
    phone,
    source,
    status,
    consent_at,
    confirmed_at
  ) VALUES (
    v_email,
    v_name,
    v_phone,
    v_source,
    'confirmed',
    now(),
    now()
  )
  ON CONFLICT (email_normalized) DO UPDATE
    SET name = coalesce(excluded.name, public.newsletter_subscribers.name),
        phone = coalesce(excluded.phone, public.newsletter_subscribers.phone),
        source = excluded.source,
        consent_at = now(),
        updated_at = now()
    WHERE public.newsletter_subscribers.status IN ('pending', 'confirmed');

  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.subscribe_newsletter(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.subscribe_newsletter(text, text, text, text) TO anon, authenticated;

-- ───────────────────────────────────────────────────────────────────────────
-- Désinscription : jeton opaque, réponse identique même si le jeton est
-- inconnu (pas d'énumération des abonnés).
-- ───────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.unsubscribe_newsletter(p_token uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.newsletter_subscribers
  SET status = 'unsubscribed',
      unsubscribed_at = now(),
      updated_at = now()
  WHERE unsubscribe_token = p_token
    AND status <> 'unsubscribed';

  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.unsubscribe_newsletter(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.unsubscribe_newsletter(uuid) TO anon, authenticated;

COMMIT;

-- ═══════════════════════════════════════════════════════════════════════════
-- VÉRIFICATIONS POST-DÉPLOIEMENT (manuelles)
-- ═══════════════════════════════════════════════════════════════════════════
-- 1) anon ne lit ni n'écrit directement la table :
--    GET  /rest/v1/newsletter_subscribers          → 401/42501
--    POST /rest/v1/newsletter_subscribers          → 401/42501
-- 2) anon peut s'inscrire via la RPC :
--    POST /rest/v1/rpc/subscribe_newsletter {"p_email":"…"}
--    → {"ok": true} (même si l'adresse existe déjà)
-- 3) Le back-office voit les abonnés (RLS is_backoffice()) et peut exporter
--    la liste ; un membre ordinaire ne voit aucune ligne.
-- 4) Une désinscription avec un jeton valide passe le statut à
--    « unsubscribed » ; un jeton inconnu renvoie aussi {"ok": true}.
-- ═══════════════════════════════════════════════════════════════════════════

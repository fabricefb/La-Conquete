-- ═══════════════════════════════════════════════════════════════════════════
-- 20261217000000 — PREMIÈRE VISITE : DEMANDE PUBLIQUE DE CONTACT / VISITE
--
-- Projet : yltlpljqhjnescqufibx (Église Évangélique La Conquête)
-- Idempotent : OUI. Transactionnel : OUI (BEGIN … COMMIT).
-- À appliquer APRÈS 20261216000000_privacy_prayer_phone_enumeration.sql.
--
-- Objet :
--   1. La page publique « Première visite » permet à un visiteur (sans compte)
--      de demander à être recontacté ou de solliciter une visite pastorale.
--   2. La table visit_requests reste inaccessible en écriture directe à anon ;
--      seule la RPC submit_public_visit_request() écrit, avec validation
--      serveur et limitation de débit par numéro de téléphone.
--   3. Les champs sensibles (statut, assignation, notes pastorales) ne
--      peuvent jamais être renseignés par le formulaire public.
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

CREATE OR REPLACE FUNCTION public.submit_public_visit_request(
  p_name text,
  p_phone text,
  p_email text DEFAULT NULL,
  p_address text DEFAULT NULL,
  p_visit_type text DEFAULT 'suivi',
  p_preferred_date date DEFAULT NULL,
  p_message text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_name text := left(btrim(coalesce(p_name, '')), 120);
  v_phone text := left(btrim(coalesce(p_phone, '')), 40);
  v_email text := nullif(left(btrim(coalesce(p_email, '')), 160), '');
  v_address text := left(btrim(coalesce(p_address, '')), 300);
  v_type text := coalesce(nullif(btrim(coalesce(p_visit_type, '')), ''), 'suivi');
  v_message text := left(btrim(coalesce(p_message, '')), 2000);
  v_recent integer;
  v_id uuid;
BEGIN
  IF length(v_name) < 2 THEN
    RAISE EXCEPTION 'Indiquez votre nom complet.' USING ERRCODE = '22023';
  END IF;
  IF length(regexp_replace(v_phone, '\D', '', 'g')) < 7 THEN
    RAISE EXCEPTION 'Indiquez un numéro de téléphone valide.' USING ERRCODE = '22023';
  END IF;
  IF v_email IS NOT NULL AND v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Adresse email invalide.' USING ERRCODE = '22023';
  END IF;
  IF v_type NOT IN ('pastorale', 'evangelisation', 'malade', 'encouragement', 'suivi') THEN
    RAISE EXCEPTION 'Type de demande invalide.' USING ERRCODE = '22023';
  END IF;
  IF p_preferred_date IS NOT NULL
     AND (p_preferred_date < current_date OR p_preferred_date > current_date + 365) THEN
    RAISE EXCEPTION 'Choisissez une date entre aujourd''hui et un an.' USING ERRCODE = '22023';
  END IF;

  -- Limitation simple : au plus 3 demandes par numéro sur une heure glissante.
  -- La comparaison ignore la mise en forme du numéro.
  SELECT count(*) INTO v_recent
  FROM public.visit_requests vr
  WHERE regexp_replace(coalesce(vr.requester_phone, ''), '\D', '', 'g')
        = regexp_replace(v_phone, '\D', '', 'g')
    AND vr.created_at > now() - interval '1 hour';

  IF v_recent >= 3 THEN
    RAISE EXCEPTION 'Trop de demandes envoyées pour ce numéro. Réessayez plus tard ou appelez-nous.'
      USING ERRCODE = '54000';
  END IF;

  INSERT INTO public.visit_requests (
    requester_id,
    requester_name,
    requester_phone,
    requester_email,
    beneficiary_name,
    beneficiary_phone,
    beneficiary_address,
    visit_type,
    reason,
    urgency,
    preferred_date,
    status
  ) VALUES (
    v_uid,
    v_name,
    v_phone,
    v_email,
    v_name,
    v_phone,
    coalesce(nullif(v_address, ''), 'Non précisée'),
    v_type,
    nullif(v_message, ''),
    'normale',
    p_preferred_date,
    'en_attente'
  )
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$$;

REVOKE ALL ON FUNCTION public.submit_public_visit_request(text, text, text, text, text, date, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_public_visit_request(text, text, text, text, text, date, text) TO anon, authenticated;

COMMIT;

-- ═══════════════════════════════════════════════════════════════════════════
-- VÉRIFICATIONS POST-DÉPLOIEMENT (manuelles)
-- ═══════════════════════════════════════════════════════════════════════════
-- 1) anon peut appeler la RPC mais ne lit ni n'écrit directement la table :
--    POST /rest/v1/rpc/submit_public_visit_request {"p_name":"…","p_phone":"…"}
--    GET  /rest/v1/visit_requests  → 401/42501
--    POST /rest/v1/visit_requests  → 401/42501
-- 2) La RPC est exécutable par anon et authenticated, pas par PUBLIC :
--    SELECT has_function_privilege('anon', 'public.submit_public_visit_request(text,text,text,text,text,date,text)', 'EXECUTE'); -- true
-- 3) Une demande créée par la RPC arrive en statut « en_attente » et
--    remonte dans le back-office (Alertes pastorales → Demandes de visite).
-- ═══════════════════════════════════════════════════════════════════════════

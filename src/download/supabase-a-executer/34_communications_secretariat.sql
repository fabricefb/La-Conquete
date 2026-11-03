-- ═══════════════════════════════════════════════════════════════════════════
-- 34 — COMMUNIQUÉS DU SECRÉTARIAT
--
-- Un communiqué devient un objet complet :
--   · audience       : public (site) | interne (membres) | both
--   · catégorie      : jeûne, travaux, santé, départements, événement…
--   · département    : concerne un département précis (optionnel)
--   · ciblage        : tout le monde | département | sélection de membres
--   · bande passante : affichage dans le marquee du site (public uniquement)
--   · statut         : brouillon | publié | archivé
--   · lien           : jeton partageable #communiques/<jeton>
--   · accusés        : table communication_receipts (lu / non lu par membre)
--
-- Droits d'écriture : admin, pasteur principal, secrétaire, tout profil
-- de niveau 4 et plus. La lecture publique reste limitée aux communiqués
-- publics actifs ; un lien jeton donne accès au communiqué partagé.
--
-- Idempotent : peut être relancé sans erreur.
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

-- ─── 0. Table de base si elle manque encore ──────────────────────────────
CREATE TABLE IF NOT EXISTS public.communications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  excerpt text NOT NULL DEFAULT '',
  content text NOT NULL DEFAULT '',
  category text NOT NULL DEFAULT 'Général',
  is_active boolean NOT NULL DEFAULT true,
  published_at timestamptz DEFAULT now(),
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- ─── 1. Colonnes ──────────────────────────────────────────────────────────
ALTER TABLE public.communications
  ADD COLUMN IF NOT EXISTS audience text NOT NULL DEFAULT 'public',
  ADD COLUMN IF NOT EXISTS department_id uuid REFERENCES public.departments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS target_scope text NOT NULL DEFAULT 'all',
  ADD COLUMN IF NOT EXISTS recipient_ids uuid[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS extra_phones text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS show_in_marquee boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS marquee_text text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'published',
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS link_token text,
  ADD COLUMN IF NOT EXISTS expires_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'communications_audience_check') THEN
    ALTER TABLE public.communications
      ADD CONSTRAINT communications_audience_check
      CHECK (audience IN ('public', 'internal', 'both'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'communications_target_scope_check') THEN
    ALTER TABLE public.communications
      ADD CONSTRAINT communications_target_scope_check
      CHECK (target_scope IN ('all', 'department', 'selection'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'communications_status_check') THEN
    ALTER TABLE public.communications
      ADD CONSTRAINT communications_status_check
      CHECK (status IN ('draft', 'published', 'archived'));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS communications_link_token_key
  ON public.communications (link_token)
  WHERE link_token IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_communications_status
  ON public.communications (status, is_active, published_at DESC);

-- ─── 2. Qui peut publier ──────────────────────────────────────────────────
-- SECURITY DEFINER : évite la récursion RLS sur user_profiles.
CREATE OR REPLACE FUNCTION public.is_communication_manager()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_profiles
    WHERE id = auth.uid()
      AND (
        is_admin
        OR is_principal_pastor
        OR pastor_category = 'secretaire'
        OR role_level >= 3
      )
  );
$$;

REVOKE ALL ON FUNCTION public.is_communication_manager() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_communication_manager() TO authenticated;

-- ─── 3. Accusés de lecture ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.communication_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  communication_id uuid NOT NULL REFERENCES public.communications(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  read_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (communication_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_communication_receipts_user
  ON public.communication_receipts (user_id, read_at DESC);

ALTER TABLE public.communication_receipts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS receipts_select_own ON public.communication_receipts;
CREATE POLICY receipts_select_own ON public.communication_receipts
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_communication_manager());

DROP POLICY IF EXISTS receipts_insert_own ON public.communication_receipts;
CREATE POLICY receipts_insert_own ON public.communication_receipts
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS receipts_delete_own ON public.communication_receipts;
CREATE POLICY receipts_delete_own ON public.communication_receipts
  FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.is_communication_manager());

-- ─── 4. RLS communications ────────────────────────────────────────────────
ALTER TABLE public.communications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "communications_select" ON public.communications;
DROP POLICY IF EXISTS "communications_admin" ON public.communications;
DROP POLICY IF EXISTS communications_public_read ON public.communications;
DROP POLICY IF EXISTS communications_member_read ON public.communications;
DROP POLICY IF EXISTS communications_link_read ON public.communications;
DROP POLICY IF EXISTS communications_manager_all ON public.communications;

-- Visiteurs : uniquement les communiqués publics, publiés et non expirés.
CREATE POLICY communications_public_read ON public.communications
  FOR SELECT
  USING (
    is_active
    AND status = 'published'
    AND audience IN ('public', 'both')
    AND (expires_at IS NULL OR expires_at > now())
  );

-- Membres connectés : communiqués internes qui les concernent.
CREATE POLICY communications_member_read ON public.communications
  FOR SELECT TO authenticated
  USING (
    is_active
    AND status = 'published'
    AND audience IN ('internal', 'both')
    AND (expires_at IS NULL OR expires_at > now())
    AND (
      target_scope = 'all'
      OR (
        target_scope = 'department'
        AND department_id IN (
          SELECT dm.department_id
          FROM public.department_members dm
          WHERE dm.user_id = auth.uid() AND dm.is_active
        )
      )
      OR (target_scope = 'selection' AND auth.uid() = ANY (recipient_ids))
    )
  );

-- Lien partagé : lecture par jeton via une fonction dédiée. Une politique
-- large exposerait la liste de tous les liens ; ici, seule la ligne dont
-- le jeton est fourni est renvoyée.
CREATE OR REPLACE FUNCTION public.get_communication_by_token(p_token text)
RETURNS TABLE (
  id uuid,
  title text,
  excerpt text,
  content text,
  category text,
  published_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT c.id, c.title, c.excerpt, c.content, c.category, c.published_at
  FROM public.communications c
  WHERE c.link_token = p_token
    AND c.is_active
    AND c.status = 'published'
    AND (c.expires_at IS NULL OR c.expires_at > now());
$$;

REVOKE ALL ON FUNCTION public.get_communication_by_token(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_communication_by_token(text) TO anon, authenticated;

-- Secrétariat, pasteur et admin : tout.
CREATE POLICY communications_manager_all ON public.communications
  FOR ALL TO authenticated
  USING (public.is_communication_manager())
  WITH CHECK (public.is_communication_manager());

-- ─── 5. Le secrétariat peut lister les membres (sélection, WhatsApp) ──────
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'user_profiles' AND c.relrowsecurity
  ) THEN
    DROP POLICY IF EXISTS up_select_managers ON public.user_profiles;
    CREATE POLICY up_select_managers ON public.user_profiles
      FOR SELECT TO authenticated
      USING (public.is_communication_manager());
  END IF;
END $$;

COMMIT;

-- ─── Vérification ─────────────────────────────────────────────────────────
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'communications'
  AND column_name IN ('audience', 'department_id', 'target_scope', 'recipient_ids',
                      'extra_phones', 'show_in_marquee', 'marquee_text', 'status',
                      'created_by', 'link_token', 'expires_at')
ORDER BY column_name;

SELECT public.is_communication_manager() AS je_peux_publier;

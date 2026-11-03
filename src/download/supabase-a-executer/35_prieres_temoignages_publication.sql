-- ═══════════════════════════════════════════════════════════════════
-- 35. Prières & témoignages — publication et modération
-- ═══════════════════════════════════════════════════════════════════
-- À exécuter UNE FOIS dans Supabase → SQL Editor.
-- Idempotent : peut être relancé sans risque.
--
-- Rend fonctionnels :
--   • le mur de prière (requêtes validées par l'équipe avant publication)
--   • les témoignages soumis par les membres ET par les visiteurs du site
--   • les colonnes de la demande de visite pastorale (formulaire
--     momentanément indisponible côté site)
--   • la boîte de réception des messages (téléphone, statut de traitement)
-- ═══════════════════════════════════════════════════════════════════

-- ─── 1. prayer_requests : colonnes attendues par l'application ─────
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='prayer_requests' AND column_name='visibility') THEN
    ALTER TABLE prayer_requests
      ADD COLUMN visibility TEXT NOT NULL DEFAULT 'privee'
      CHECK (visibility IN ('privee','publique','intercesseurs','pastoral','confidentiel'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='prayer_requests' AND column_name='urgency') THEN
    ALTER TABLE prayer_requests
      ADD COLUMN urgency TEXT NOT NULL DEFAULT 'normale'
      CHECK (urgency IN ('basse','normale','haute','urgente'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='prayer_requests' AND column_name='prayer_count') THEN
    ALTER TABLE prayer_requests ADD COLUMN prayer_count INTEGER NOT NULL DEFAULT 0;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='prayer_requests' AND column_name='expires_at') THEN
    ALTER TABLE prayer_requests ADD COLUMN expires_at TIMESTAMPTZ;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='prayer_requests' AND column_name='response') THEN
    ALTER TABLE prayer_requests ADD COLUMN response TEXT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='prayer_requests' AND column_name='responded_by') THEN
    ALTER TABLE prayer_requests ADD COLUMN responded_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='prayer_requests' AND column_name='responded_at') THEN
    ALTER TABLE prayer_requests ADD COLUMN responded_at TIMESTAMPTZ;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='prayer_requests' AND column_name='moderated_by') THEN
    ALTER TABLE prayer_requests ADD COLUMN moderated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='prayer_requests' AND column_name='moderated_at') THEN
    ALTER TABLE prayer_requests ADD COLUMN moderated_at TIMESTAMPTZ;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='prayer_requests' AND column_name='updated_at') THEN
    ALTER TABLE prayer_requests ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
  END IF;
END $$;

-- Les requêtes déjà existantes restaient visibles sur le mur avant la
-- migration : elles passent en « publique ». Les confidentielles restent
-- réservées à l'équipe pastorale.
UPDATE prayer_requests
SET visibility = CASE WHEN is_confidential THEN 'confidentiel' ELSE 'publique' END
WHERE visibility = 'privee';
UPDATE prayer_requests SET expires_at = created_at + INTERVAL '30 days' WHERE expires_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_pr_visibility ON prayer_requests(visibility, status, created_at DESC);

-- ─── 2. contact_messages : boîte de réception complète ─────────────
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contact_messages' AND column_name='phone') THEN
    ALTER TABLE contact_messages ADD COLUMN phone TEXT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contact_messages' AND column_name='visitor_type') THEN
    ALTER TABLE contact_messages ADD COLUMN visitor_type TEXT
      CHECK (visitor_type IN ('nouveau','visiteur','membre','autre'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contact_messages' AND column_name='status') THEN
    ALTER TABLE contact_messages ADD COLUMN status TEXT NOT NULL DEFAULT 'nouveau'
      CHECK (status IN ('nouveau','en_cours','traite','ferme'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contact_messages' AND column_name='assigned_to') THEN
    ALTER TABLE contact_messages ADD COLUMN assigned_to UUID REFERENCES auth.users(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contact_messages' AND column_name='handled_at') THEN
    ALTER TABLE contact_messages ADD COLUMN handled_at TIMESTAMPTZ;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contact_messages' AND column_name='handler_notes') THEN
    ALTER TABLE contact_messages ADD COLUMN handler_notes TEXT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contact_messages' AND column_name='updated_at') THEN
    ALTER TABLE contact_messages ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
  END IF;
END $$;

-- ─── 3. visit_requests : demande de visite pastorale ───────────────
DO $$ BEGIN
  IF to_regclass('public.visit_requests') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='visit_requests' AND column_name='requester_id') THEN
      ALTER TABLE visit_requests ADD COLUMN requester_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='visit_requests' AND column_name='requester_name') THEN
      ALTER TABLE visit_requests ADD COLUMN requester_name TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='visit_requests' AND column_name='requester_phone') THEN
      ALTER TABLE visit_requests ADD COLUMN requester_phone TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='visit_requests' AND column_name='beneficiary_name') THEN
      ALTER TABLE visit_requests ADD COLUMN beneficiary_name TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='visit_requests' AND column_name='beneficiary_phone') THEN
      ALTER TABLE visit_requests ADD COLUMN beneficiary_phone TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='visit_requests' AND column_name='beneficiary_address') THEN
      ALTER TABLE visit_requests ADD COLUMN beneficiary_address TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='visit_requests' AND column_name='visit_type') THEN
      ALTER TABLE visit_requests ADD COLUMN visit_type TEXT NOT NULL DEFAULT 'pastorale';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='visit_requests' AND column_name='response') THEN
      ALTER TABLE visit_requests ADD COLUMN response TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='visit_requests' AND column_name='responded_at') THEN
      ALTER TABLE visit_requests ADD COLUMN responded_at TIMESTAMPTZ;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='visit_requests' AND column_name='updated_at') THEN
      ALTER TABLE visit_requests ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
    END IF;
  END IF;
END $$;

-- ─── 4. testimonials : publication ─────────────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='testimonials' AND column_name='published_at') THEN
    ALTER TABLE testimonials ADD COLUMN published_at TIMESTAMPTZ;
  END IF;
  -- Copie publique créée automatiquement quand un témoignage membre est validé
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='testimonials' AND column_name='member_testimony_id') THEN
    ALTER TABLE testimonials ADD COLUMN member_testimony_id UUID REFERENCES member_testimonies(id) ON DELETE CASCADE;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_testimonials_member_link ON testimonials(member_testimony_id)
  WHERE member_testimony_id IS NOT NULL;

-- ─── 5. RLS — écriture publique maîtrisée, lecture encadrée ────────
-- Le formulaire public (#priere) écrit sans compte : INSERT anonyme
-- uniquement ; la lecture et la modération restent réservées.

ALTER TABLE prayer_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE testimonials ENABLE ROW LEVEL SECURITY;

-- Prières
DROP POLICY IF EXISTS prayer_requests_admin_read ON prayer_requests;
DROP POLICY IF EXISTS prayer_requests_admin_update ON prayer_requests;
DROP POLICY IF EXISTS prayer_requests_admin_delete ON prayer_requests;
DROP POLICY IF EXISTS prayer_requests_insert ON prayer_requests;
DROP POLICY IF EXISTS prayer_requests_member_insert ON prayer_requests;
DROP POLICY IF EXISTS prayer_requests_own_read ON prayer_requests;
DROP POLICY IF EXISTS prayer_requests_wall_read ON prayer_requests;
DROP POLICY IF EXISTS prayer_requests_anon_insert ON prayer_requests;

CREATE POLICY prayer_requests_admin_read ON prayer_requests
  FOR SELECT TO authenticated USING (public.is_super_admin());
CREATE POLICY prayer_requests_own_read ON prayer_requests
  FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY prayer_requests_wall_read ON prayer_requests
  FOR SELECT TO authenticated USING (visibility = 'publique');
CREATE POLICY prayer_requests_member_insert ON prayer_requests
  FOR INSERT TO authenticated WITH CHECK (user_id IS NULL OR user_id = auth.uid());
CREATE POLICY prayer_requests_anon_insert ON prayer_requests
  FOR INSERT TO anon WITH CHECK (user_id IS NULL);
CREATE POLICY prayer_requests_admin_update ON prayer_requests
  FOR UPDATE TO authenticated USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());
CREATE POLICY prayer_requests_admin_delete ON prayer_requests
  FOR DELETE TO authenticated USING (public.is_super_admin());

-- Messages de contact
DROP POLICY IF EXISTS contact_messages_insert ON contact_messages;
DROP POLICY IF EXISTS contact_messages_admin_read ON contact_messages;
DROP POLICY IF EXISTS contact_messages_admin_update ON contact_messages;
DROP POLICY IF EXISTS contact_messages_admin_delete ON contact_messages;

CREATE POLICY contact_messages_insert ON contact_messages
  FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY contact_messages_admin_read ON contact_messages
  FOR SELECT TO authenticated USING (public.is_super_admin());
CREATE POLICY contact_messages_admin_update ON contact_messages
  FOR UPDATE TO authenticated USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());
CREATE POLICY contact_messages_admin_delete ON contact_messages
  FOR DELETE TO authenticated USING (public.is_super_admin());

-- Témoignages
DROP POLICY IF EXISTS testimonials_admin_read ON testimonials;
DROP POLICY IF EXISTS testimonials_admin_update ON testimonials;
DROP POLICY IF EXISTS testimonials_admin_delete ON testimonials;
DROP POLICY IF EXISTS testimonials_insert ON testimonials;
DROP POLICY IF EXISTS testimonials_public_read ON testimonials;
DROP POLICY IF EXISTS testimonials_own_read ON testimonials;
DROP POLICY IF EXISTS testimonials_admin_insert ON testimonials;

CREATE POLICY testimonials_insert ON testimonials
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    status = 'pending' AND is_active = false
    AND (author_id IS NULL OR author_id = auth.uid())
  );
CREATE POLICY testimonials_admin_insert ON testimonials
  FOR INSERT TO authenticated
  WITH CHECK (public.is_super_admin());
CREATE POLICY testimonials_public_read ON testimonials
  FOR SELECT TO anon, authenticated
  USING (status = 'published' AND is_active = true);
CREATE POLICY testimonials_own_read ON testimonials
  FOR SELECT TO authenticated USING (author_id = auth.uid());
CREATE POLICY testimonials_admin_read ON testimonials
  FOR SELECT TO authenticated USING (public.is_super_admin());
CREATE POLICY testimonials_admin_update ON testimonials
  FOR UPDATE TO authenticated USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());
CREATE POLICY testimonials_admin_delete ON testimonials
  FOR DELETE TO authenticated USING (public.is_super_admin());

-- ─── 6. Vérification ───────────────────────────────────────────────
SELECT
  (SELECT count(*) FROM information_schema.columns WHERE table_name='prayer_requests' AND column_name IN ('visibility','urgency','prayer_count','expires_at','response','responded_by','responded_at','moderated_by','moderated_at','updated_at')) AS prayer_cols,
  (SELECT count(*) FROM information_schema.columns WHERE table_name='contact_messages' AND column_name IN ('phone','visitor_type','status','assigned_to','handled_at','handler_notes','updated_at')) AS contact_cols,
  (SELECT count(*) FROM information_schema.columns WHERE table_name='visit_requests' AND column_name IN ('requester_id','requester_name','requester_phone','beneficiary_name','beneficiary_phone','beneficiary_address','visit_type','response','responded_at','updated_at')) AS visit_cols,
  (SELECT count(*) FROM information_schema.columns WHERE table_name='testimonials' AND column_name IN ('published_at','member_testimony_id')) AS testimonial_cols,
  (SELECT count(*) FROM pg_policies WHERE tablename IN ('prayer_requests','contact_messages','testimonials')) AS policies;

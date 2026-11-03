-- 39 — Réponses aux événements (je confirme / j'aime)
-- La table manquait en production alors que le tableau de bord membre
-- l'interroge déjà. RLS activée : chacun ne modifie que sa propre réponse,
-- les réponses agrégées restent lisibles par les membres connectés.

CREATE TABLE IF NOT EXISTS public.event_rsvps (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_id   uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  status     text NOT NULL DEFAULT 'going' CHECK (status IN ('going', 'maybe', 'not_going')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, event_id)
);

CREATE INDEX IF NOT EXISTS idx_rsvp_user ON public.event_rsvps(user_id);
CREATE INDEX IF NOT EXISTS idx_rsvp_event ON public.event_rsvps(event_id);

ALTER TABLE public.event_rsvps ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "rsvp_select_authenticated" ON public.event_rsvps;
CREATE POLICY "rsvp_select_authenticated"
  ON public.event_rsvps FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "rsvp_insert_own" ON public.event_rsvps;
CREATE POLICY "rsvp_insert_own"
  ON public.event_rsvps FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "rsvp_update_own" ON public.event_rsvps;
CREATE POLICY "rsvp_update_own"
  ON public.event_rsvps FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "rsvp_delete_own" ON public.event_rsvps;
CREATE POLICY "rsvp_delete_own"
  ON public.event_rsvps FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

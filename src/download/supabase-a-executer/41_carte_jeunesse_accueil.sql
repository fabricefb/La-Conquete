-- ═══════════════════════════════════════════════════════════════════════════
-- 41 — SIXIÈME CARTE « DÉCOUVREZ NOS ACTIVITÉS » : GÉNÉRATION ESPOIR
--
-- Contexte : la page d'accueil présente cinq portes d'entrée. La jeunesse
-- (Génération Espoir) est désormais une page publique à part entière ; elle
-- devient la sixième carte pour compléter la grille en deux rangées de trois.
--
-- Idempotent : `ON CONFLICT (card_key) DO NOTHING`. Une carte déjà modifiée
-- depuis le back-office n'est jamais écrasée. Le sous-titre n'est ajusté que
-- s'il porte encore le texte d'origine « Cinq portes… ».
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

INSERT INTO activity_cards (card_key, title, stat_label, image_url, target_page, sort_order, is_active, updated_at)
VALUES
  ('jeunesse', 'Jeunesse', 'Génération Espoir', '/church-photo-3.webp', 'jeunesse', 6, true, now())
ON CONFLICT (card_key) DO NOTHING;

UPDATE page_contents
SET value = 'Six portes d''entrée dans la vie de l''église : prédications, rendez-vous, ministères, médias, actualités et jeunesse.',
    updated_at = now()
WHERE page = 'home'
  AND section_key = 'explore'
  AND field_key = 'subtitle'
  AND value LIKE 'Cinq portes%';

COMMIT;

-- VÉRIFICATION (après exécution) :
--   SELECT card_key, title, sort_order FROM activity_cards ORDER BY sort_order;
--   -- attendu : 6 lignes, la dernière étant 'jeunesse' (6)
--   SELECT value FROM page_contents
--    WHERE page='home' AND section_key='explore' AND field_key='subtitle';
--   -- attendu : « Six portes d'entrée… actualités et jeunesse. »

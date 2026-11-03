-- ═══════════════════════════════════════════════════════════════════
-- 36 — Thème : valeur « default » = charte en ligne intacte
-- Permet à l'admin de choisir « Charte actuelle » pour les styles de
-- boutons et de cartes. Les polices (title_font/body_font, TEXT sans
-- contrainte) acceptent déjà 'default'.
-- Idempotent : à ré-exécuter sans risque.
-- ═══════════════════════════════════════════════════════════════════

ALTER TABLE public.theme_settings
  DROP CONSTRAINT IF EXISTS theme_settings_button_style_check,
  DROP CONSTRAINT IF EXISTS theme_settings_card_style_check;

ALTER TABLE public.theme_settings
  ADD CONSTRAINT theme_settings_button_style_check
    CHECK (button_style IN ('default','pill','rounded','sharp','outline','gradient'));

ALTER TABLE public.theme_settings
  ADD CONSTRAINT theme_settings_card_style_check
    CHECK (card_style IN ('default','glass','flat','bordered','shadowed','glass-bordered'));

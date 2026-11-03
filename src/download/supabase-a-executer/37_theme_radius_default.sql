-- 37 — Thème : rayon « Charte actuelle »
-- Le rayon global ne doit s'appliquer que si l'admin en choisit un.
-- La valeur 'default' retire la variable : la charte en ligne reste intacte
-- (aucun arrondi imposé aux pages internes).

ALTER TABLE public.theme_settings
  DROP CONSTRAINT IF EXISTS theme_settings_border_radius_check;

ALTER TABLE public.theme_settings
  ADD CONSTRAINT theme_settings_border_radius_check
    CHECK (border_radius IN ('default', 'none', 'small', 'medium', 'large', 'full'));

UPDATE public.theme_settings
   SET border_radius = 'default',
       updated_at = now()
 WHERE id = 1;

SELECT id, button_style, card_style, border_radius, title_font, body_font
  FROM public.theme_settings
 WHERE id = 1;

-- 40 — Marathon de prière : les six objectifs + réseau TikTok
-- 1) Publie l'article « Les six objectifs du marathon de prière » (novembre 2026).
-- 2) Enregistre l'URL officielle TikTok, pour qu'elle apparaisse dans
--    « Nos canaux » (Médias) et « Suivre l'église » (Prédications).
-- À exécuter dans Supabase → SQL Editor (les écritures sont réservées à l'admin).

-- ─── 1. Article : les six objectifs ──────────────────────────────
INSERT INTO public.articles (
  slug, title, category, published_at, excerpt, image_url,
  body, quote_text, quote_reference, source_url, is_featured, is_published
)
VALUES (
  'marathon-2026-les-six-objectifs',
  'Les six objectifs du marathon de prière',
  'Annonce',
  '2026-11-03T07:00:00+00:00',
  'La mission, la prière, le combat spirituel, l''équipement pour 2027, les attitudes du cœur et la reprise des habitudes de prière : les six objectifs qui donnent sa direction au marathon de novembre.',
  'https://yltlpljqhjnescqufibx.supabase.co/storage/v1/object/public/media/articles/1793141782606-fyhwrg.webp',
  jsonb_build_array(
    $txt$Le marathon de prière du mois de novembre 2026 poursuit six objectifs globaux. Ils ne sont pas six programmes séparés, mais une seule direction donnée à tout le mois, pour les rencontres du temple comme pour la prière personnelle et les groupes.$txt$,
    $txt$1. La mission de l'Église locale. La mission n'épargne personne : elle engage l'esprit, le corps et l'âme. Prier, c'est consentir à être envoyé, et refuser de vivre sa foi en dehors du monde qui attend l'Évangile.$txt$,
    $txt$2. La prière, cœur battant de l'Église. Adoration, intercession et action de grâces : voilà le rythme du marathon. Une église qui prie est une église vivante ; sans la prière, les activités ne sont que du mouvement.$txt$,
    $txt$3. Le combat spirituel. Le marathon est aussi un temps de prière de combat, pour tenir l'ordre suprême du Seigneur : « Allez ». La mission se reçoit et se garde dans la prière, face aux résistances du monde moderne.$txt$,
    $txt$4. Un équipement pour affronter 2027. Ce mois veut nous fortifier et nous équiper spirituellement, afin d'aborder l'année qui vient affermis, et non épuisés.$txt$,
    $txt$5. Les attitudes face à l'argent, à la chair et à la distraction. La prière met à nu ce qui gouverne réellement nos décisions. Le marathon travaille ces trois terrains, pour que le cœur soit libre.$txt$,
    $txt$6. La reprise des habitudes de prière avec le jeûne. Trois formes sont proposées : la prière pendant le culte, la prière personnelle et la prière en petit groupe — commission, département, équipe d'intercession ou famille.$txt$,
    $txt$Chacun peut entrer dans ces objectifs selon sa mesure, mais personne n'est dispensé. Une heure tenue fidèlement, ajoutée à celle des autres, fait du marathon ce qu'il est : un peuple qui cherche Dieu ensemble.$txt$
  ),
  'Priez sans cesse.',
  '1 Thessaloniciens 5:17',
  'https://web.facebook.com/laconquete.eec',
  false,
  true
)
ON CONFLICT (slug) DO UPDATE SET
  title           = EXCLUDED.title,
  category        = EXCLUDED.category,
  published_at    = EXCLUDED.published_at,
  excerpt         = EXCLUDED.excerpt,
  image_url       = EXCLUDED.image_url,
  body            = EXCLUDED.body,
  quote_text      = EXCLUDED.quote_text,
  quote_reference = EXCLUDED.quote_reference,
  source_url      = EXCLUDED.source_url,
  is_featured     = EXCLUDED.is_featured,
  is_published    = EXCLUDED.is_published,
  updated_at      = now();

-- ─── 2. Réseau TikTok officiel ───────────────────────────────────
INSERT INTO public.site_settings (key, value, type, category, label, description, sort_order)
VALUES (
  'tiktok_url',
  'https://www.tiktok.com/@e.e.c.la.conquete?lang=fr',
  'url',
  'social',
  'TikTok',
  'Compte officiel TikTok de l''Église La Conquête.',
  505
)
ON CONFLICT (key) DO UPDATE SET
  value       = EXCLUDED.value,
  type        = EXCLUDED.type,
  category    = EXCLUDED.category,
  label       = EXCLUDED.label,
  description = EXCLUDED.description,
  sort_order  = EXCLUDED.sort_order,
  updated_at  = now();

-- ─── Vérification ────────────────────────────────────────────────
SELECT slug, title, is_published
FROM public.articles
WHERE slug = 'marathon-2026-les-six-objectifs';

SELECT key, value
FROM public.site_settings
WHERE key = 'tiktok_url';

-- ═══════════════════════════════════════════════════════════════════
-- 33 — Données réelles éditables dans Paramètres
-- 1. Autorise les catégories « calendar » (horaires) et « giving » (dons)
-- 2. Enregistre la devise, le programme hebdomadaire et les comptes de don
--    avec les valeurs réelles déjà affichées sur le site.
--    ON CONFLICT DO NOTHING : une valeur modifiée au back-office n'est
--    jamais écrasée si ce script est relancé.
-- ═══════════════════════════════════════════════════════════════════

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'site_settings_category_check'
      AND conrelid = 'site_settings'::regclass
  ) THEN
    ALTER TABLE site_settings DROP CONSTRAINT site_settings_category_check;
  END IF;

  ALTER TABLE site_settings ADD CONSTRAINT site_settings_category_check
    CHECK (category IN ('general', 'contact', 'social', 'seo', 'calendar', 'giving'));
END $$;

INSERT INTO site_settings (key, value, type, category, label, description, sort_order)
VALUES
  (
    'vision',
    'La conquête des âmes, la conquête des terres habitables et cultivables',
    'text',
    'general',
    'Devise de l’église',
    'Affichée sur « Qui sommes-nous » et « Missions & extensions ».',
    40
  ),
  (
    'vision_reference',
    'Psaumes 2:8',
    'text',
    'general',
    'Référence biblique de la devise',
    'Ex. Psaumes 2:8.',
    50
  ),
  (
    'service_times',
    '[{"day":"Dimanche","service":"Culte Principal","time":"08h00 – 10h30","start":"08:00"},{"day":"Mercredi","service":"Culte d''enseignement et prière","time":"16h30 – 18h30","start":"16:30"},{"day":"Vendredi","service":"Culte de jeûne et prière","time":"16h00 – 18h30","start":"16:00"},{"day":"Samedi","service":"Génération Espoir — Culte de la jeunesse","time":"14h30 – 17h00","start":"14:30"}]',
    'json',
    'calendar',
    'Programme hebdomadaire',
    'Affiché sur l’accueil, Activités, Contact et le pied de page. L’heure de début sert au compte à rebours.',
    160
  ),
  (
    'giving_accounts',
    '[{"label":"Mobile Money — M-Pesa / Orange Money","value":"+243 997 030 259"},{"label":"Equity BCDC — USD","value":"16610-00997-08928"},{"label":"Equity BCDC — FC","value":"16620-00997-10572"}]',
    'json',
    'giving',
    'Comptes de don',
    'Affichés sur la page « Faire un don ».',
    170
  )
ON CONFLICT (key) DO NOTHING;

-- Vérification
SELECT key, category, type, sort_order
FROM site_settings
WHERE key IN ('vision', 'vision_reference', 'service_times', 'giving_accounts')
ORDER BY sort_order;

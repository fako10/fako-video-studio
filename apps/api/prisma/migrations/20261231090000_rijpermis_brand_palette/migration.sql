-- Palette exacte de rijpermis.be. Ne remplace que la palette d'origine du seed : une palette déjà
-- modifiée dans l'admin est conservée.
UPDATE "Brand"
SET "colors" = '{"primary": "#2563eb", "secondary": "#1e3a8a", "accent": "#f97316", "background": "#f8fafc", "text": "#0f172a"}'::jsonb,
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "slug" = 'rijpermis'
  AND "colors" = '{"primary": "#1e6fe8", "secondary": "#0a1540", "accent": "#ff5a1f", "background": "#ffffff", "text": "#0a1540"}'::jsonb;

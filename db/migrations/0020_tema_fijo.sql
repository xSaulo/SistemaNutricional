-- D137: todas las organizaciones usan el tema fijo de la plataforma. Los colores y la fuente
-- de la marca ya no se configuran; la marca queda en el nombre visible y el logo.
ALTER TABLE organization_branding
  DROP COLUMN primary_color,
  DROP COLUMN secondary_color,
  DROP COLUMN accent_color,
  DROP COLUMN font_family;

COMMENT ON TABLE organization_branding IS 'Fase 1. Nombre visible y logo de cada organización. Colores y letras son fijos, los del tema de la plataforma (D137). Sin fila = nombre de la organización y sus iniciales.';

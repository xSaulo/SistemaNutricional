-- Fase 1. Fuentes de la base de alimentos (D62).
-- Cada alimento de la plataforma se identifica por su tabla de origen y el
-- código que tiene en ella. Las semillas y `pnpm db:import:foods` actualizan
-- por esa llave; el índice impide duplicados y les sirve de búsqueda.
CREATE UNIQUE INDEX foods_platform_source_uq ON foods (source, source_ref)
  WHERE organization_id IS NULL AND source_ref IS NOT NULL;

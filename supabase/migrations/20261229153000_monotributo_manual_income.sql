-- Manual computable income tracking for each issuer.
-- Official income-bracket limits effective 2026-08-01, verified on ARCA:
-- https://www.arca.gob.ar/monotributo/categorias.asp
-- This migration is intentionally not applied to any remote database.

BEGIN;

CREATE TABLE public.monotributo_escalas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  categoria text NOT NULL CHECK (categoria IN ('A','B','C','D','E','F','G','H','I','J','K')),
  tope_ingresos numeric(14,2) NOT NULL CHECK (tope_ingresos > 0),
  vigencia_desde date NOT NULL,
  vigencia_hasta date,
  estado text NOT NULL DEFAULT 'activa'
    CHECK (estado IN ('pendiente_revision','activa','inactiva')),
  fuente_url text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT monotributo_escalas_vigencia_check
    CHECK (vigencia_hasta IS NULL OR vigencia_hasta >= vigencia_desde),
  CONSTRAINT monotributo_escalas_categoria_desde_unique
    UNIQUE (categoria, vigencia_desde)
);

CREATE TABLE public.monotributo_configuracion (
  emisor_id uuid PRIMARY KEY REFERENCES public.emisores(id) ON DELETE CASCADE,
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  categoria text NOT NULL CHECK (categoria IN ('A','B','C','D','E','F','G','H','I','J','K')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.monotributo_ingresos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  emisor_id uuid NOT NULL REFERENCES public.emisores(id) ON DELETE CASCADE,
  owner_user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  fecha date NOT NULL,
  importe_computable numeric(14,2) NOT NULL CHECK (importe_computable > 0),
  descripcion text CHECK (descripcion IS NULL OR char_length(descripcion) <= 200),
  origen text NOT NULL DEFAULT 'manual' CHECK (origen = 'manual'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX monotributo_ingresos_emisor_fecha_idx
  ON public.monotributo_ingresos (emisor_id, fecha DESC);

CREATE INDEX monotributo_ingresos_owner_idx
  ON public.monotributo_ingresos (owner_user_id, emisor_id);

ALTER TABLE public.monotributo_escalas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monotributo_configuracion ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monotributo_ingresos ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.monotributo_escalas FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL PRIVILEGES ON TABLE public.monotributo_configuracion FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL PRIVILEGES ON TABLE public.monotributo_ingresos FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT ON TABLE public.monotributo_escalas TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.monotributo_configuracion TO authenticated;
GRANT SELECT, INSERT ON TABLE public.monotributo_ingresos TO authenticated;

CREATE POLICY monotributo_escalas_authenticated_read
  ON public.monotributo_escalas FOR SELECT TO authenticated
  USING (true);

CREATE POLICY monotributo_configuracion_owner_read
  ON public.monotributo_configuracion FOR SELECT TO authenticated
  USING (
    owner_user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.emisores e
      WHERE e.id = monotributo_configuracion.emisor_id
        AND e.owner_user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY monotributo_configuracion_owner_insert
  ON public.monotributo_configuracion FOR INSERT TO authenticated
  WITH CHECK (
    owner_user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.emisores e
      WHERE e.id = monotributo_configuracion.emisor_id
        AND e.owner_user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY monotributo_configuracion_owner_update
  ON public.monotributo_configuracion FOR UPDATE TO authenticated
  USING (
    owner_user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.emisores e
      WHERE e.id = monotributo_configuracion.emisor_id
        AND e.owner_user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    owner_user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.emisores e
      WHERE e.id = monotributo_configuracion.emisor_id
        AND e.owner_user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY monotributo_ingresos_owner_read
  ON public.monotributo_ingresos FOR SELECT TO authenticated
  USING (
    owner_user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.emisores e
      WHERE e.id = monotributo_ingresos.emisor_id
        AND e.owner_user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY monotributo_ingresos_owner_insert
  ON public.monotributo_ingresos FOR INSERT TO authenticated
  WITH CHECK (
    owner_user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.emisores e
      WHERE e.id = monotributo_ingresos.emisor_id
        AND e.owner_user_id = (SELECT auth.uid())
    )
  );

INSERT INTO public.monotributo_escalas
  (categoria, tope_ingresos, vigencia_desde, estado, fuente_url)
VALUES
  ('A', 12009410.45, DATE '2026-08-01', 'activa', 'https://www.arca.gob.ar/monotributo/categorias.asp'),
  ('B', 17595182.74, DATE '2026-08-01', 'activa', 'https://www.arca.gob.ar/monotributo/categorias.asp'),
  ('C', 24670494.31, DATE '2026-08-01', 'activa', 'https://www.arca.gob.ar/monotributo/categorias.asp'),
  ('D', 30628651.43, DATE '2026-08-01', 'activa', 'https://www.arca.gob.ar/monotributo/categorias.asp'),
  ('E', 36028231.33, DATE '2026-08-01', 'activa', 'https://www.arca.gob.ar/monotributo/categorias.asp'),
  ('F', 45151659.41, DATE '2026-08-01', 'activa', 'https://www.arca.gob.ar/monotributo/categorias.asp'),
  ('G', 53995798.87, DATE '2026-08-01', 'activa', 'https://www.arca.gob.ar/monotributo/categorias.asp'),
  ('H', 81924660.37, DATE '2026-08-01', 'activa', 'https://www.arca.gob.ar/monotributo/categorias.asp'),
  ('I', 91699761.90, DATE '2026-08-01', 'activa', 'https://www.arca.gob.ar/monotributo/categorias.asp'),
  ('J', 105012519.20, DATE '2026-08-01', 'activa', 'https://www.arca.gob.ar/monotributo/categorias.asp'),
  ('K', 126610838.75, DATE '2026-08-01', 'activa', 'https://www.arca.gob.ar/monotributo/categorias.asp')
ON CONFLICT (categoria, vigencia_desde) DO NOTHING;

COMMENT ON TABLE public.monotributo_ingresos IS
  'Ingresos computables cargados manualmente por cuenta y emisor. No son comprobantes fiscales ni datos importados de ARCA.';
COMMENT ON COLUMN public.monotributo_ingresos.importe_computable IS
  'Importe que el usuario declara computable para el parámetro de ingresos brutos del monotributo; no incluye una discriminación de IVA.';
COMMENT ON TABLE public.monotributo_configuracion IS
  'Categoría de monotributo declarada para cada emisor. Debe revisarse al cambiar de categoría.';
COMMENT ON TABLE public.monotributo_escalas IS
  'Topes oficiales de ingresos brutos por categoría y vigencia. Las futuras sincronizaciones deben ingresar primero en revisión.';

COMMIT;

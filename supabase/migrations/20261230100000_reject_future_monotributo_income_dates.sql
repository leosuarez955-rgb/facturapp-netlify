-- Enforce the local Argentine calendar date at the database boundary.
-- Keep this migration separate; the prerequisite migration must be applied first in an isolated environment.

BEGIN;

CREATE OR REPLACE FUNCTION public.rechazar_fecha_futura_monotributo_ingreso()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.fecha > (pg_catalog.now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date THEN
    RAISE EXCEPTION 'La fecha del ingreso no puede ser futura.'
      USING ERRCODE = '22007';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL PRIVILEGES ON FUNCTION public.rechazar_fecha_futura_monotributo_ingreso()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER monotributo_ingresos_rechazar_fecha_futura
BEFORE INSERT OR UPDATE OF fecha
ON public.monotributo_ingresos
FOR EACH ROW
EXECUTE FUNCTION public.rechazar_fecha_futura_monotributo_ingreso();

COMMIT;


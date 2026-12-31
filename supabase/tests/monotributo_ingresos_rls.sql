-- Local PostgreSQL integration test for manual Monotributo income ownership and date integrity.
-- Run from the repository root with psql -f supabase/tests/monotributo_ingresos_rls.sql.

\set ON_ERROR_STOP on

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END
$$;

CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
GRANT USAGE ON SCHEMA auth TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;

CREATE TABLE public.emisores (
  id uuid PRIMARY KEY,
  owner_user_id uuid NOT NULL REFERENCES auth.users(id)
);
ALTER TABLE public.emisores ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.emisores TO authenticated;
CREATE POLICY "Owners can read their emisor"
  ON public.emisores FOR SELECT TO authenticated
  USING (owner_user_id = (SELECT auth.uid()));

INSERT INTO auth.users (id) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');

INSERT INTO public.emisores (id, owner_user_id) VALUES
  ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('22222222-2222-4222-8222-222222222222', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');

\i supabase/migrations/20261229153000_monotributo_manual_income.sql
\i supabase/migrations/20261230100000_reject_future_monotributo_income_dates.sql

SET ROLE authenticated;
SET request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

DO $$
DECLARE
  v_count integer;
BEGIN
  INSERT INTO public.monotributo_ingresos
    (emisor_id, owner_user_id, fecha, importe_computable, descripcion)
  VALUES
    ('11111111-1111-4111-8111-111111111111',
     'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
     (pg_catalog.now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date, 125000.50, 'Ingreso propio');

  SELECT count(*) INTO v_count FROM public.monotributo_ingresos;
  IF v_count <> 1 THEN RAISE EXCEPTION 'User A should see exactly one income row, got %', v_count; END IF;

  BEGIN
    INSERT INTO public.monotributo_ingresos
      (emisor_id, owner_user_id, fecha, importe_computable)
    VALUES
      ('11111111-1111-4111-8111-111111111111',
       'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
       (pg_catalog.now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date + 1, 1000);
    RAISE EXCEPTION 'Future-dated income unexpectedly succeeded';
  EXCEPTION WHEN SQLSTATE '22007' THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public.monotributo_ingresos
      (emisor_id, owner_user_id, fecha, importe_computable)
    VALUES
      ('22222222-2222-4222-8222-222222222222',
       'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
       (pg_catalog.now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date, 999);
    RAISE EXCEPTION 'Cross-account income insert unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  INSERT INTO public.monotributo_configuracion (emisor_id, owner_user_id, categoria)
  VALUES ('11111111-1111-4111-8111-111111111111',
          'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'A');

  SELECT count(*) INTO v_count FROM public.monotributo_escalas;
  IF v_count <> 11 THEN RAISE EXCEPTION 'Expected 11 public ARCA scale rows, got %', v_count; END IF;

  IF has_table_privilege(current_user, 'public.monotributo_ingresos', 'UPDATE')
     OR has_table_privilege(current_user, 'public.monotributo_ingresos', 'DELETE')
     OR has_table_privilege(current_user, 'public.monotributo_ingresos', 'TRUNCATE') THEN
    RAISE EXCEPTION 'Authenticated role must not update, delete or truncate manual income history';
  END IF;
END
$$;

RESET ROLE;

-- Run the UPDATE-trigger check as the table owner: authenticated intentionally has no UPDATE grant.
DO $
BEGIN
  BEGIN
    UPDATE public.monotributo_ingresos
       SET fecha = (pg_catalog.now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date + 1
     WHERE emisor_id = '11111111-1111-4111-8111-111111111111';
    RAISE EXCEPTION 'Future-dated income update unexpectedly succeeded';
  EXCEPTION WHEN SQLSTATE '22007' THEN
    NULL;
  END;
END
$;

SET ROLE authenticated;
SET request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

DO $$
DECLARE
  v_count integer;
BEGIN
  SELECT count(*) INTO v_count FROM public.monotributo_ingresos;
  IF v_count <> 0 THEN RAISE EXCEPTION 'User B must not see User A income rows, got %', v_count; END IF;

  INSERT INTO public.monotributo_ingresos
    (emisor_id, owner_user_id, fecha, importe_computable, descripcion)
  VALUES
    ('22222222-2222-4222-8222-222222222222',
     'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
     (pg_catalog.now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date, 250000, 'Ingreso del segundo usuario');

  SELECT count(*) INTO v_count FROM public.monotributo_ingresos;
  IF v_count <> 1 THEN RAISE EXCEPTION 'User B should see exactly one own income row, got %', v_count; END IF;

  SELECT count(*) INTO v_count FROM public.monotributo_configuracion;
  IF v_count <> 0 THEN RAISE EXCEPTION 'User B must not see User A category configuration'; END IF;
END
$$;

RESET ROLE;

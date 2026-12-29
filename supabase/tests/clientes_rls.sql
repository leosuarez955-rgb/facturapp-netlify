-- Integration test for account-scoped client agenda ownership and RLS isolation.
-- Runs against an isolated PostgreSQL service in CI; never touches production data.

create schema auth;
create table auth.users (id uuid primary key);
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create role supabase_admin nologin;
grant usage, create on schema public to supabase_admin;
create or replace function auth.uid()
returns uuid language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid; $$;
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;
grant usage on schema public to authenticated;

insert into auth.users (id) values
  ('11111111-1111-4111-8111-111111111111'),
  ('22222222-2222-4222-8222-222222222222');

create table public.emisores (id uuid primary key, owner_user_id uuid not null);
alter table public.emisores enable row level security;
create policy emisores_owner_select on public.emisores
  for select to authenticated using (owner_user_id = (select auth.uid()));
insert into public.emisores (id, owner_user_id) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', '11111111-1111-4111-8111-111111111111'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '22222222-2222-4222-8222-222222222222');

-- Reproduce permissive global, schema-specific and supabase_admin defaults.
alter default privileges grant all on tables to anon, authenticated, service_role;
alter default privileges grant all on sequences to anon, authenticated, service_role;
alter default privileges grant execute on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
alter default privileges for role supabase_admin in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges for role supabase_admin in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges for role supabase_admin in schema public grant execute on functions to anon, authenticated, service_role;

\ir ../migrations/20261221181911_agenda_clientes_20261218211726.sql
\ir ../migrations/20261221181925_clientes_least_privilege_staging.sql
\ir ../migrations/20261221183951_revoke_unsafe_public_table_grants_20261221.sql
\ir ../proposals/20261221142850_harden_public_default_privileges.sql
\ir ../migrations/20261223184359_account_scoped_client_agenda.sql

do $privcheck$
begin
  if has_table_privilege('authenticated','public.clientes','TRUNCATE')
     or has_table_privilege('authenticated','public.clientes','REFERENCES')
     or has_table_privilege('authenticated','public.clientes','TRIGGER')
     or has_table_privilege('anon','public.clientes','SELECT')
     or has_table_privilege('anon','public.clientes','INSERT')
     or has_table_privilege('anon','public.clientes','UPDATE')
     or has_table_privilege('anon','public.clientes','DELETE') then
    raise exception 'clientes has excessive client-role privileges';
  end if;
  if not has_table_privilege('authenticated','public.clientes','SELECT')
     or not has_table_privilege('authenticated','public.clientes','INSERT')
     or not has_table_privilege('authenticated','public.clientes','UPDATE')
     or not has_table_privilege('authenticated','public.clientes','DELETE')
     or not has_table_privilege('service_role','public.clientes','SELECT')
     or not has_table_privilege('service_role','public.clientes','INSERT')
     or not has_table_privilege('service_role','public.clientes','UPDATE')
     or not has_table_privilege('service_role','public.clientes','DELETE') then
    raise exception 'required clientes CRUD privileges are missing';
  end if;
end
$privcheck$;

-- Verify objects created after hardening do not inherit Data API access.
create table public.future_privilege_test (id bigint);
create sequence public.future_privilege_test_seq;
create function public.future_privilege_test_fn()
returns integer language sql as $future$ select 1; $future$;
do $futurecheck$
begin
  if has_table_privilege('anon','public.future_privilege_test','SELECT')
     or has_table_privilege('authenticated','public.future_privilege_test','SELECT')
     or has_table_privilege('service_role','public.future_privilege_test','SELECT')
     or has_sequence_privilege('anon','public.future_privilege_test_seq','USAGE')
     or has_sequence_privilege('authenticated','public.future_privilege_test_seq','USAGE')
     or has_sequence_privilege('service_role','public.future_privilege_test_seq','USAGE')
     or has_function_privilege('anon','public.future_privilege_test_fn()','EXECUTE')
     or has_function_privilege('authenticated','public.future_privilege_test_fn()','EXECUTE')
     or has_function_privilege('service_role','public.future_privilege_test_fn()','EXECUTE') then
    raise exception 'future public object inherited API-role privileges';
  end if;
end
$futurecheck$;

set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
insert into public.clientes (nombre, cuit) values
  ('Cliente A1', '20123456786'),
  ('Cliente A2', '27234567899');

do $account_a$
begin
  if (select count(*) from public.clientes) <> 2 then
    raise exception 'User A must see its shared agenda across both issuers';
  end if;
  begin
    insert into public.clientes (nombre, cuit) values ('Duplicado A', '20123456786');
    raise exception 'Duplicate CUIT within account unexpectedly succeeded';
  exception when unique_violation then null;
  end;
  begin
    insert into public.clientes (owner_user_id, nombre, cuit)
    values ('22222222-2222-4222-8222-222222222222', 'Spoofed owner', '20987654321');
    raise exception 'Cross-account owner assignment unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
end
$account_a$;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
do $account_b$
begin
  if (select count(*) from public.clientes) <> 0 then
    raise exception 'User B can see User A agenda';
  end if;
  insert into public.clientes (nombre, cuit) values ('Cliente B', '20123456786');
  if (select count(*) from public.clientes) <> 1 then
    raise exception 'User B cannot access its own agenda';
  end if;
end
$account_b$;

reset role;

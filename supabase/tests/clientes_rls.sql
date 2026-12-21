-- Integration test for the customer agenda ownership boundary.
-- Runs against an isolated PostgreSQL service in CI; never touches production data.

create schema auth;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create role supabase_admin nologin;
grant usage, create on schema public to supabase_admin;
create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;
grant usage on schema public to authenticated;

create table public.emisores (
  id uuid primary key,
  owner_user_id uuid not null
);
alter table public.emisores enable row level security;
create policy emisores_owner_select on public.emisores
  for select to authenticated
  using (owner_user_id = (select auth.uid()));
insert into public.emisores (id, owner_user_id) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '22222222-2222-4222-8222-222222222222');

-- Reproduce permissive global and schema-specific defaults. PostgreSQL combines both ACLs.
alter default privileges grant all on tables to anon, authenticated, service_role;
alter default privileges grant all on sequences to anon, authenticated, service_role;
alter default privileges grant execute on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

-- Production also has public defaults for the supabase_admin owner.
alter default privileges for role supabase_admin in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges for role supabase_admin in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges for role supabase_admin in schema public grant execute on functions to anon, authenticated, service_role;

\ir ../migrations/20261218211726_agenda_clientes.sql
\ir ../migrations/20261221142849_revoke_excess_client_table_privileges.sql
\ir ../migrations/20261221142850_harden_public_default_privileges.sql


-- Table-level grants must not bypass row-level ownership controls.
do $privcheck$
begin
  if has_table_privilege('authenticated', 'public.clientes', 'TRUNCATE')
     or has_table_privilege('authenticated', 'public.clientes', 'REFERENCES')
     or has_table_privilege('authenticated', 'public.clientes', 'TRIGGER')
     or has_table_privilege('service_role', 'public.clientes', 'TRUNCATE')
     or has_table_privilege('service_role', 'public.clientes', 'REFERENCES')
     or has_table_privilege('service_role', 'public.clientes', 'TRIGGER') then
    raise exception 'Authenticated role has an unnecessary table-level privilege on clientes';
  end if;
  if has_table_privilege('anon', 'public.clientes', 'SELECT')
     or has_table_privilege('anon', 'public.clientes', 'INSERT')
     or has_table_privilege('anon', 'public.clientes', 'UPDATE')
     or has_table_privilege('anon', 'public.clientes', 'DELETE') then
    raise exception 'Anonymous role has access to clientes';
  end if;
  if not has_table_privilege('authenticated', 'public.clientes', 'SELECT')
     or not has_table_privilege('authenticated', 'public.clientes', 'INSERT')
     or not has_table_privilege('authenticated', 'public.clientes', 'UPDATE')
     or not has_table_privilege('authenticated', 'public.clientes', 'DELETE')
     or not has_table_privilege('service_role', 'public.clientes', 'SELECT')
     or not has_table_privilege('service_role', 'public.clientes', 'INSERT')
     or not has_table_privilege('service_role', 'public.clientes', 'UPDATE')
     or not has_table_privilege('service_role', 'public.clientes', 'DELETE') then
    raise exception 'Authenticated role is missing a required CRUD privilege on clientes';
  end if;
end;
$privcheck$;

-- Future public objects must not become Data API surfaces by default.
create table public.future_privilege_test (id bigint);
create sequence public.future_privilege_test_seq;
create function public.future_privilege_test_fn()
returns integer language sql as $future$ select 1; $future$;

do $futurecheck$
begin
  if has_table_privilege('anon', 'public.future_privilege_test', 'SELECT')
     or has_table_privilege('authenticated', 'public.future_privilege_test', 'SELECT')
     or has_table_privilege('service_role', 'public.future_privilege_test', 'SELECT')
     or has_table_privilege('authenticated', 'public.future_privilege_test', 'TRUNCATE') then
    raise exception 'Future public table inherited role grants';
  end if;
  if has_sequence_privilege('anon', 'public.future_privilege_test_seq', 'USAGE')
     or has_sequence_privilege('authenticated', 'public.future_privilege_test_seq', 'USAGE')
     or has_sequence_privilege('service_role', 'public.future_privilege_test_seq', 'USAGE') then
    raise exception 'Future public sequence inherited role grants';
  end if;
  if has_function_privilege('anon', 'public.future_privilege_test_fn()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.future_privilege_test_fn()', 'EXECUTE')
     or has_function_privilege('service_role', 'public.future_privilege_test_fn()', 'EXECUTE') then
    raise exception 'Future public function inherited EXECUTE';
  end if;
end;
$futurecheck$;

-- Verify defaults for objects created by the second production migration owner.
set role supabase_admin;
create table public.future_supabase_admin_table_probe(id integer);
create sequence public.future_supabase_admin_sequence_probe;
create function public.future_supabase_admin_function_probe()
returns integer language sql as 'select 1';
reset role;

do $supabase_admin_probe$
begin
  if has_table_privilege('anon','public.future_supabase_admin_table_probe','SELECT')
     or has_table_privilege('authenticated','public.future_supabase_admin_table_probe','SELECT')
     or has_table_privilege('service_role','public.future_supabase_admin_table_probe','SELECT') then
    raise exception 'supabase_admin-created table inherited API-role privileges';
  end if;
  if has_sequence_privilege('anon','public.future_supabase_admin_sequence_probe','USAGE')
     or has_sequence_privilege('authenticated','public.future_supabase_admin_sequence_probe','USAGE')
     or has_sequence_privilege('service_role','public.future_supabase_admin_sequence_probe','USAGE') then
    raise exception 'supabase_admin-created sequence inherited API-role privileges';
  end if;
  if has_function_privilege('anon','public.future_supabase_admin_function_probe()','EXECUTE')
     or has_function_privilege('authenticated','public.future_supabase_admin_function_probe()','EXECUTE')
     or has_function_privilege('service_role','public.future_supabase_admin_function_probe()','EXECUTE') then
    raise exception 'supabase_admin-created function inherited API-role/PUBLIC EXECUTE';
  end if;
end;
$supabase_admin_probe$;

drop function public.future_supabase_admin_function_probe();
drop sequence public.future_supabase_admin_sequence_probe;
drop table public.future_supabase_admin_table_probe;

set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
insert into public.clientes (emisor_id, nombre, cuit)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Cliente A', '20123456786');

do $$
begin
  if not has_table_privilege(current_user, 'public.emisores', 'select') then
    raise exception 'Authenticated role must have SELECT on emisores for owner checks';
  end if;
  if (select count(*) from public.clientes) <> 1 then
    raise exception 'User A should see exactly their own client';
  end if;
  if exists (select 1 from public.clientes where emisor_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') then
    raise exception 'User A can see another owner client';
  end if;
end;
$$;

do $$
begin
  begin
    insert into public.clientes (emisor_id, nombre, cuit)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Duplicado', '20123456786');
    raise exception 'Duplicate CUIT unexpectedly succeeded';
  exception
    when unique_violation then null;
  end;
end;
$$;
do $$
begin
  begin
    insert into public.clientes (emisor_id, nombre)
    values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Unauthorized');
    raise exception 'Cross-owner INSERT unexpectedly succeeded';
  exception
    when insufficient_privilege then null;
  end;
end;
$$;

do $$
declare
  affected integer := 0;
begin
  begin
    update public.clientes
       set emisor_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
     where nombre = 'Cliente A';
    get diagnostics affected = row_count;
  exception
    when insufficient_privilege then
      -- PostgreSQL WITH CHECK rejects the attempted ownership transfer.
      affected := 0;
  end;
  if affected <> 0 then
    raise exception 'Cross-owner UPDATE unexpectedly changed a row';
  end if;
  if not exists (
    select 1 from public.clientes
    where nombre = 'Cliente A'
      and emisor_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  ) then
    raise exception 'User A client was modified by cross-owner UPDATE';
  end if;
end;
$$;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
do $$
begin
  if (select count(*) from public.clientes) <> 0 then
    raise exception 'User B can see User A client';
  end if;
end;
$$;
insert into public.clientes (emisor_id, nombre, cuit)
values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Cliente B', '27234567899');

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);

-- User A cannot delete a row owned by User B.
delete from public.clientes
where emisor_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
do $$
begin
  if (select count(*) from public.clientes where nombre = 'Cliente B') <> 1 then
    raise exception 'User A deleted User B client';
  end if;
end;
$$;

reset role;

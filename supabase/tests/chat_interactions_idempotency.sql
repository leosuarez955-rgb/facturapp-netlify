-- Integration tests for durable chat idempotency.
-- Executed only against an ephemeral PostgreSQL service in CI.
\set ON_ERROR_STOP on

do $roles$
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'anon') then
    execute 'create role anon nologin';
  end if;
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated') then
    execute 'create role authenticated nologin';
  end if;
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    execute 'create role service_role nologin bypassrls';
  end if;
end;
$roles$;

create table public.emisores (
  id uuid primary key
);

create table public.conversaciones (
  id uuid primary key,
  emisor_id uuid not null references public.emisores(id),
  canal text not null,
  estado text not null,
  pending_factura jsonb,
  last_interaction_id text,
  rate_limited_hasta timestamptz
);

create table public.mensajes (
  id bigint generated always as identity primary key,
  conversacion_id uuid not null references public.conversaciones(id),
  role text not null,
  content text not null,
  created_at timestamptz not null default pg_catalog.now()
);

\ir ../migrations/20261218090000_chat_interactions_idempotency.sql

begin;

insert into public.emisores (id)
values ('11111111-1111-4111-8111-111111111111');

insert into public.conversaciones (id, emisor_id, canal, estado)
values
  ('22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111', 'web', 'abierta'),
  ('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111', 'web', 'abierta');

do $tests$
declare
  v_result jsonb;
  v_count integer;
  v_token uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  v_new_token uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  v_hash constant text := repeat('a', 64);
  v_response jsonb := '{"ok":true,"resultado":{"mensaje_para_usuario":"Borrador guardado"}}'::jsonb;
begin
  -- First request claims its key.
  v_result := public.claim_chat_interaction(
    '22222222-2222-4222-8222-222222222222',
    '11111111-1111-4111-8111-111111111111',
    'aaaaaaaa-0000-4000-8000-000000000001',
    v_hash,
    v_token
  );
  if v_result->>'status' <> 'claimed' then
    raise exception 'expected initial claim, got %', v_result;
  end if;

  -- Duplicate while active must not invoke the worker a second time.
  v_result := public.claim_chat_interaction(
    '22222222-2222-4222-8222-222222222222',
    '11111111-1111-4111-8111-111111111111',
    'aaaaaaaa-0000-4000-8000-000000000001',
    v_hash,
    v_new_token
  );
  if v_result->>'status' <> 'processing' then
    raise exception 'expected processing for active duplicate, got %', v_result;
  end if;

  -- A different key cannot run concurrently in the same conversation.
  v_result := public.claim_chat_interaction(
    '22222222-2222-4222-8222-222222222222',
    '11111111-1111-4111-8111-111111111111',
    'aaaaaaaa-0000-4000-8000-000000000002',
    repeat('b', 64),
    v_new_token
  );
  if v_result->>'status' <> 'busy' then
    raise exception 'expected conversation busy, got %', v_result;
  end if;

  -- An abandoned worker lease is recovered and no longer blocks a new key.
  update public.chat_interactions
  set lease_until = pg_catalog.now() - interval '1 second'
  where interaction_id = 'aaaaaaaa-0000-4000-8000-000000000001';

  v_result := public.claim_chat_interaction(
    '22222222-2222-4222-8222-222222222222',
    '11111111-1111-4111-8111-111111111111',
    'aaaaaaaa-0000-4000-8000-000000000002',
    repeat('b', 64),
    v_new_token
  );
  if v_result->>'status' <> 'claimed' then
    raise exception 'expected new key claim after stale lease recovery, got %', v_result;
  end if;

  -- Completion atomically saves both messages, pending draft and replay response.
  perform public.complete_chat_interaction(
    '22222222-2222-4222-8222-222222222222',
    '11111111-1111-4111-8111-111111111111',
    'aaaaaaaa-0000-4000-8000-000000000002',
    repeat('b', 64),
    v_new_token,
    'Prepará una factura por 1000',
    'Preparé el borrador. No se envía a ARCA.',
    '{"accion":"emitir_factura","importe_total":1000}'::jsonb,
    false,
    v_response
  );

  select count(*) into v_count from public.mensajes
  where conversacion_id = '22222222-2222-4222-8222-222222222222';
  if v_count <> 2 then
    raise exception 'expected exactly two messages after completion, got %', v_count;
  end if;

  if (select pending_factura->>'importe_total' from public.conversaciones
      where id = '22222222-2222-4222-8222-222222222222') <> '1000' then
    raise exception 'pending draft was not saved atomically';
  end if;

  v_result := public.claim_chat_interaction(
    '22222222-2222-4222-8222-222222222222',
    '11111111-1111-4111-8111-111111111111',
    'aaaaaaaa-0000-4000-8000-000000000002',
    repeat('b', 64),
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
  );
  if v_result->>'status' <> 'completed' or v_result->'response' <> v_response then
    raise exception 'completed retry did not return the stored response: %', v_result;
  end if;

  select count(*) into v_count from public.mensajes
  where conversacion_id = '22222222-2222-4222-8222-222222222222';
  if v_count <> 2 then
    raise exception 'duplicate retry inserted extra messages: %', v_count;
  end if;

  -- Reusing the same key with a different payload is rejected.
  v_result := public.claim_chat_interaction(
    '22222222-2222-4222-8222-222222222222',
    '11111111-1111-4111-8111-111111111111',
    'aaaaaaaa-0000-4000-8000-000000000002',
    repeat('c', 64),
    v_token
  );
  if v_result->>'status' <> 'key_conflict' then
    raise exception 'expected key conflict for changed payload, got %', v_result;
  end if;

  -- An expired lease for the same key can be reclaimed with a new token.
  v_result := public.claim_chat_interaction(
    '33333333-3333-4333-8333-333333333333',
    '11111111-1111-4111-8111-111111111111',
    'aaaaaaaa-0000-4000-8000-000000000003',
    repeat('d', 64),
    v_token
  );
  if v_result->>'status' <> 'claimed' then
    raise exception 'expected third interaction claim, got %', v_result;
  end if;

  update public.chat_interactions
  set lease_until = pg_catalog.now() - interval '1 second'
  where interaction_id = 'aaaaaaaa-0000-4000-8000-000000000003';

  v_result := public.claim_chat_interaction(
    '33333333-3333-4333-8333-333333333333',
    '11111111-1111-4111-8111-111111111111',
    'aaaaaaaa-0000-4000-8000-000000000003',
    repeat('d', 64),
    v_new_token
  );
  if v_result->>'status' <> 'claimed' then
    raise exception 'expected expired same-key interaction to be reclaimed, got %', v_result;
  end if;

  -- A worker that lost its lease cannot complete or release the new worker's claim.
  begin
    perform public.complete_chat_interaction(
      '33333333-3333-4333-8333-333333333333',
      '11111111-1111-4111-8111-111111111111',
      'aaaaaaaa-0000-4000-8000-000000000003',
      repeat('d', 64),
      v_token,
      'old worker message',
      'old worker response',
      null,
      false,
      '{"ok":true}'::jsonb
    );
    raise exception 'stale worker unexpectedly completed';
  exception when others then
    if sqlerrm = 'stale worker unexpectedly completed' then
      raise;
    end if;
  end;

  if public.release_chat_interaction(
    '33333333-3333-4333-8333-333333333333',
    'aaaaaaaa-0000-4000-8000-000000000003',
    v_token
  ) then
    raise exception 'stale worker unexpectedly released the new lease';
  end if;

  -- Release after a recoverable provider failure allows a safe retry.
  perform public.release_chat_interaction(
    '33333333-3333-4333-8333-333333333333',
    'aaaaaaaa-0000-4000-8000-000000000003',
    v_new_token
  );
  v_result := public.claim_chat_interaction(
    '33333333-3333-4333-8333-333333333333',
    '11111111-1111-4111-8111-111111111111',
    'aaaaaaaa-0000-4000-8000-000000000003',
    repeat('d', 64),
    v_token
  );
  if v_result->>'status' <> 'claimed' then
    raise exception 'expected released interaction to be retryable, got %', v_result;
  end if;

  if not (select relrowsecurity from pg_catalog.pg_class where oid = 'public.chat_interactions'::regclass) then
    raise exception 'RLS must be enabled';
  end if;
  if has_table_privilege('anon', 'public.chat_interactions', 'SELECT')
     or has_table_privilege('authenticated', 'public.chat_interactions', 'SELECT') then
    raise exception 'client roles must not read idempotency table';
  end if;
  if has_function_privilege('anon', 'public.claim_chat_interaction(uuid,uuid,uuid,text,uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.claim_chat_interaction(uuid,uuid,uuid,text,uuid)', 'EXECUTE') then
    raise exception 'client roles must not execute internal claim RPC';
  end if;
end;
$tests$;

rollback;

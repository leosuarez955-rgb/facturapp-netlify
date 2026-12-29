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

-- Minimal fixture matching the live Supabase column types and nullability
-- used by the RPCs. No production data or credentials are copied.
create table public.emisores (
  id uuid primary key default gen_random_uuid(),
  cuit varchar not null unique,
  razon_social text not null,
  punto_venta integer not null,
  condicion_iva text not null,
  certificado_ref text,
  activo boolean default true,
  created_at timestamptz default now(),
  phone_number_id text unique,
  telefono_alertas text,
  owner_user_id uuid
);

create table public.conversaciones (
  id uuid primary key default gen_random_uuid(),
  emisor_id uuid not null references public.emisores(id),
  telefono text not null,
  canal text default 'whatsapp',
  estado text default 'abierta',
  pending_factura jsonb,
  created_at timestamptz default now(),
  last_interaction_id text,
  rate_limited_hasta timestamptz
);

create table public.mensajes (
  id uuid primary key default gen_random_uuid(),
  conversacion_id uuid not null references public.conversaciones(id),
  role text not null,
  content text not null,
  created_at timestamptz default now(),
  meta_message_id text
);

\ir ../migrations/20261221181906_chat_interactions_idempotency_20261218170637.sql
\ir ../migrations/20261221181916_atomic_web_conversation_claim_20261222100000.sql
\ir ../migrations/20261229120000_validate_chat_interaction_payload_hash.sql

begin;

insert into public.emisores (id, cuit, razon_social, punto_venta, condicion_iva, owner_user_id)
values ('11111111-1111-4111-8111-111111111111', '20123456786', 'Emisor de prueba', 1, 'Monotributista', '99999999-9999-4999-8999-999999999999');

insert into public.conversaciones (id, emisor_id, telefono, canal, estado)
values
  ('22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111', 'web:test-user', 'web', 'abierta'),
  ('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111', 'web:test-user', 'web', 'abierta');

do $tests$
declare
  v_result jsonb;
  v_count integer;
  v_token uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  v_new_token uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  v_hash constant text := repeat('a', 64);
  v_response jsonb := '{"ok":true,"resultado":{"mensaje_para_usuario":"Borrador guardado"}}'::jsonb;
begin

  -- First web message creates its conversation and claims its interaction atomically.
  v_result := public.resolve_web_conversation_and_claim(
    '11111111-1111-4111-8111-111111111111',
    '99999999-9999-4999-8999-999999999999',
    '44444444-4444-4444-8444-444444444444',
    'aaaaaaaa-0000-4000-8000-000000000010',
    repeat('f', 64), v_token, false
  );
  if v_result->>'status' <> 'claimed'
     or v_result->>'conversation_id' <> '44444444-4444-4444-8444-444444444444' then
    raise exception 'initial web conversation was not created and claimed atomically: %', v_result;
  end if;
  -- A duplicate first delivery with the same UUID/payload reuses the same claim.
  v_result := public.resolve_web_conversation_and_claim(
    '11111111-1111-4111-8111-111111111111',
    '99999999-9999-4999-8999-999999999999',
    '44444444-4444-4444-8444-444444444444',
    'aaaaaaaa-0000-4000-8000-000000000010',
    repeat('f', 64),
    v_new_token,
    false
  );
  if v_result->>'status' <> 'processing'
     or v_result->>'conversation_id' <> '44444444-4444-4444-8444-444444444444' then
    raise exception 'duplicate initial web delivery did not replay the active claim: %', v_result;
  end if;

  -- A distinct message in an existing conversation receives a normal busy result.
  v_result := public.resolve_web_conversation_and_claim(
    '11111111-1111-4111-8111-111111111111',
    '99999999-9999-4999-8999-999999999999',
    '44444444-4444-4444-8444-444444444444',
    'aaaaaaaa-0000-4000-8000-000000000015',
    repeat('2', 64),
    v_new_token,
    false
  );
  if v_result->>'status' <> 'busy'
     or v_result->>'conversation_id' <> '44444444-4444-4444-8444-444444444444' then
    raise exception 'existing conversation did not return a busy status: %', v_result;
  end if;

  -- A different operation cannot close a conversation while its first turn is processing.
  v_result := public.resolve_web_conversation_and_claim(
    '11111111-1111-4111-8111-111111111111',
    '99999999-9999-4999-8999-999999999999',
    '77777777-7777-4777-8777-777777777777',
    'aaaaaaaa-0000-4000-8000-000000000014',
    repeat('1', 64), v_new_token, true
  );
  if v_result->>'status' <> 'busy'
     or (select estado from public.conversaciones where id='44444444-4444-4444-8444-444444444444') <> 'abierta'
     or exists(select 1 from public.conversaciones where id='77777777-7777-4777-8777-777777777777') then
    raise exception 'active interaction did not block conversation replacement: %', v_result;
  end if;
  perform public.release_chat_interaction('44444444-4444-4444-8444-444444444444','aaaaaaaa-0000-4000-8000-000000000010',v_token);

  -- Replacement closes the prior conversation only when the new claim succeeds.
  v_result := public.resolve_web_conversation_and_claim(
    '11111111-1111-4111-8111-111111111111',
    '99999999-9999-4999-8999-999999999999',
    '55555555-5555-4555-8555-555555555555',
    'aaaaaaaa-0000-4000-8000-000000000011',
    repeat('e', 64), v_new_token, true
  );
  if v_result->>'status' <> 'claimed'
     or v_result->>'conversation_id' <> '55555555-5555-4555-8555-555555555555'
     or (select estado from public.conversaciones where id='44444444-4444-4444-8444-444444444444') <> 'cerrada' then
    raise exception 'new web operation did not replace the prior conversation atomically: %', v_result;
  end if;
  perform public.release_chat_interaction('55555555-5555-4555-8555-555555555555','aaaaaaaa-0000-4000-8000-000000000011',v_new_token);

  -- A pending draft blocks replacement without closing the current conversation.
  update public.conversaciones set pending_factura='{"importe_total":1000}'::jsonb
  where id='55555555-5555-4555-8555-555555555555';
  v_result := public.resolve_web_conversation_and_claim(
    '11111111-1111-4111-8111-111111111111',
    '99999999-9999-4999-8999-999999999999',
    '66666666-6666-4666-8666-666666666666',
    'aaaaaaaa-0000-4000-8000-000000000012',
    repeat('d', 64), v_token, true
  );
  if v_result->>'status' <> 'draft_pending'
     or (select estado from public.conversaciones where id='55555555-5555-4555-8555-555555555555') <> 'abierta'
     or exists(select 1 from public.conversaciones where id='66666666-6666-4666-8666-666666666666') then
    raise exception 'pending draft did not prevent conversation replacement: %', v_result;
  end if;

  -- A forced insert failure must roll back the preceding close.
  update public.conversaciones set pending_factura=null
  where id='55555555-5555-4555-8555-555555555555';
  begin
    perform public.resolve_web_conversation_and_claim(
      '11111111-1111-4111-8111-111111111111',
      '99999999-9999-4999-8999-999999999999',
      '55555555-5555-4555-8555-555555555555',
      'aaaaaaaa-0000-4000-8000-000000000013',
      repeat('c', 64), v_token, true
    );
    raise exception 'duplicate conversation id unexpectedly succeeded';
  exception when unique_violation then
    null;
  end;
  if (select estado from public.conversaciones where id='55555555-5555-4555-8555-555555555555') <> 'abierta' then
    raise exception 'failed replacement left the previous conversation closed';
  end if;

  -- NULL payload hashes must be rejected explicitly, not by a later NOT NULL constraint.
  begin
    perform public.claim_chat_interaction(
      '22222222-2222-4222-8222-222222222222',
      '11111111-1111-4111-8111-111111111111',
      'aaaaaaaa-0000-4000-8000-000000000099',
      null::text,
      v_token
    );
    raise exception 'null claim hash unexpectedly accepted';
  exception when others then
    if sqlerrm = 'null claim hash unexpectedly accepted' then raise; end if;
    if sqlerrm <> 'invalid interaction credentials' then raise; end if;
  end;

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
      where id = '22222222-2222-4222-8222-222222222222') is distinct from '1000' then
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

  -- An incomplete follow-up must preserve the last complete saved draft.
  v_result := public.claim_chat_interaction(
    '22222222-2222-4222-8222-222222222222',
    '11111111-1111-4111-8111-111111111111',
    'aaaaaaaa-0000-4000-8000-000000000004',
    repeat('e', 64),
    v_token
  );
  if v_result->>'status' <> 'claimed' then
    raise exception 'expected follow-up claim, got %', v_result;
  end if;

  perform public.complete_chat_interaction(
    '22222222-2222-4222-8222-222222222222',
    '11111111-1111-4111-8111-111111111111',
    'aaaaaaaa-0000-4000-8000-000000000004',
    repeat('e', 64),
    v_token,
    'Me falta confirmar un dato',
    'Necesito un dato adicional.',
    null,
    true,
    '{"ok":true,"resultado":{"accion":"info_faltante"}}'::jsonb
  );

  if (select pending_factura->>'importe_total' from public.conversaciones
      where id = '22222222-2222-4222-8222-222222222222') is distinct from '1000' then
    raise exception 'incomplete follow-up erased the previously saved draft';
  end if;

  -- A completed request remains replayable after its conversation is closed.
  update public.conversaciones
  set estado = 'cerrada'
  where id = '22222222-2222-4222-8222-222222222222';

  v_result := public.claim_chat_interaction(
    '22222222-2222-4222-8222-222222222222',
    '11111111-1111-4111-8111-111111111111',
    'aaaaaaaa-0000-4000-8000-000000000002',
    repeat('b', 64),
    'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
  );
  if v_result->>'status' <> 'completed' or v_result->'response' <> v_response then
    raise exception 'closed conversation did not replay completed interaction: %', v_result;
  end if;

  update public.conversaciones
  set estado = 'abierta'
  where id = '22222222-2222-4222-8222-222222222222';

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

  -- NULL credentials must fail closed instead of passing SQL three-valued logic.
  begin
    perform public.complete_chat_interaction(
      '33333333-3333-4333-8333-333333333333',
      '11111111-1111-4111-8111-111111111111',
      'aaaaaaaa-0000-4000-8000-000000000003',
      null,
      v_new_token,
      'message',
      'response',
      null,
      false,
      v_response
    );
    raise exception 'null payload hash unexpectedly accepted';
  exception when others then
    if sqlerrm = 'null payload hash unexpectedly accepted' then
      raise;
    end if;
    if sqlerrm <> 'invalid interaction payload' then
      raise;
    end if;
  end;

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
  if has_function_privilege('anon', 'public.resolve_web_conversation_and_claim(uuid,uuid,uuid,uuid,text,uuid,boolean)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.resolve_web_conversation_and_claim(uuid,uuid,uuid,uuid,text,uuid,boolean)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.resolve_web_conversation_and_claim(uuid,uuid,uuid,uuid,text,uuid,boolean)', 'EXECUTE') then
    raise exception 'atomic conversation RPC must be service_role-only';
  end if;
  if has_function_privilege('anon', 'public.claim_chat_interaction(uuid,uuid,uuid,text,uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.claim_chat_interaction(uuid,uuid,uuid,text,uuid)', 'EXECUTE') then
    raise exception 'client roles must not execute internal claim RPC';
  end if;
end;
$tests$;

rollback;

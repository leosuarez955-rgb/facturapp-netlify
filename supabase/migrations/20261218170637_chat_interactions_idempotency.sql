-- Facturapp: durable idempotency for web chat turns.
-- This migration is already recorded in Supabase as version 20261218170637.

create table if not exists public.chat_interactions (
  conversation_id uuid not null references public.conversaciones(id) on delete cascade,
  interaction_id uuid not null,
  emisor_id uuid not null references public.emisores(id) on delete cascade,
  payload_hash text not null check (payload_hash ~ '^[0-9a-f]{64}$'),
  status text not null check (status in ('processing', 'retryable', 'completed')),
  lease_token uuid,
  lease_until timestamptz,
  response jsonb,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  primary key (interaction_id),
  check (
    (status = 'completed' and response is not null and lease_token is null and lease_until is null)
    or
    (status = 'processing' and response is null and lease_token is not null and lease_until is not null)
    or
    (status = 'retryable' and response is null and lease_token is null and lease_until is null)
  )
);

create index if not exists chat_interactions_emisor_created_idx
  on public.chat_interactions (emisor_id, created_at desc);

-- A conversation processes only one distinct message at a time.
create unique index if not exists chat_interactions_one_processing_per_conversation
  on public.chat_interactions (conversation_id)
  where status = 'processing';

alter table public.chat_interactions enable row level security;
revoke all on table public.chat_interactions from public, anon, authenticated;
grant select, insert, update, delete on public.chat_interactions to service_role;

create or replace function public.claim_chat_interaction(
  p_conversation_id uuid,
  p_emisor_id uuid,
  p_interaction_id uuid,
  p_payload_hash text,
  p_lease_token uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_conversation public.conversaciones%rowtype;
  v_interaction public.chat_interactions%rowtype;
begin
  if p_payload_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid payload hash';
  end if;

  select * into v_conversation
  from public.conversaciones
  where id = p_conversation_id
    and emisor_id = p_emisor_id
    and canal = 'web'
  for update;

  if not found then
    raise exception 'conversation not found';
  end if;

  -- A completed interaction is immutable and may be replayed even if the
  -- conversation was subsequently closed. Check its identity before the
  -- open-conversation guard so a lost HTTP response remains recoverable.
  select * into v_interaction
  from public.chat_interactions
  where interaction_id = p_interaction_id
  for update;

  if found then
    if v_interaction.emisor_id <> p_emisor_id
       or v_interaction.conversation_id <> p_conversation_id
       or v_interaction.payload_hash <> p_payload_hash then
      return pg_catalog.jsonb_build_object('status', 'key_conflict');
    end if;
    if v_interaction.status = 'completed' then
      return pg_catalog.jsonb_build_object('status', 'completed', 'response', v_interaction.response);
    end if;
  end if;

  if v_conversation.estado <> 'abierta' then
    raise exception 'conversation not open';
  end if;

  insert into public.chat_interactions (
    conversation_id, interaction_id, emisor_id, payload_hash, status
  ) values (
    p_conversation_id, p_interaction_id, p_emisor_id, p_payload_hash, 'retryable'
  )
  on conflict (interaction_id) do nothing;

  select * into v_interaction
  from public.chat_interactions
  where interaction_id = p_interaction_id
  for update;

  if v_interaction.emisor_id <> p_emisor_id
     or v_interaction.conversation_id <> p_conversation_id
     or v_interaction.payload_hash <> p_payload_hash then
    return pg_catalog.jsonb_build_object('status', 'key_conflict');
  end if;

  if v_interaction.status = 'completed' then
    return pg_catalog.jsonb_build_object('status', 'completed', 'response', v_interaction.response);
  end if;

  -- Recover abandoned workers before checking the per-conversation lock.
  -- A stale processing row must not block a new interaction indefinitely.
  update public.chat_interactions
  set status = 'retryable',
      lease_token = null,
      lease_until = null,
      updated_at = pg_catalog.now()
  where conversation_id = p_conversation_id
    and status = 'processing'
    and lease_until <= pg_catalog.now();

  select * into v_interaction
  from public.chat_interactions
  where interaction_id = p_interaction_id
  for update;

  if v_interaction.status = 'processing'
     and v_interaction.lease_until > pg_catalog.now() then
    return pg_catalog.jsonb_build_object('status', 'processing');
  end if;

  if exists (
    select 1 from public.chat_interactions
    where conversation_id = p_conversation_id
      and status = 'processing'
      and interaction_id <> p_interaction_id
  ) then
    return pg_catalog.jsonb_build_object('status', 'busy');
  end if;

  update public.chat_interactions
  set status = 'processing',
      lease_token = p_lease_token,
      lease_until = pg_catalog.now() + interval '90 seconds',
      updated_at = pg_catalog.now()
  where interaction_id = p_interaction_id;

  return pg_catalog.jsonb_build_object('status', 'claimed');
end;
$function$;

-- Validate all completion credentials, then lock the open conversation before persisting.
create or replace function public.complete_chat_interaction(
  p_conversation_id uuid,
  p_emisor_id uuid,
  p_interaction_id uuid,
  p_payload_hash text,
  p_lease_token uuid,
  p_user_content text,
  p_assistant_content text,
  p_pending jsonb,
  p_keep_pending boolean,
  p_response jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_interaction public.chat_interactions%rowtype;
begin
  if p_user_content is null or pg_catalog.length(p_user_content) > 4000
     or p_assistant_content is null or pg_catalog.length(p_assistant_content) > 2000
     or p_payload_hash is null
     or pg_catalog.length(p_payload_hash) <> 64
     or p_payload_hash !~ '^[0-9a-f]{64}'
     or p_lease_token is null
     or p_response is null then
    raise exception 'invalid interaction payload';
  end if;

  perform 1
  from public.conversaciones
  where id = p_conversation_id
    and emisor_id = p_emisor_id
    and canal = 'web'
    and estado = 'abierta'
  for update;

  if not found then
    raise exception 'conversation not found or not open';
  end if;

  select * into v_interaction
  from public.chat_interactions
  where conversation_id = p_conversation_id
    and interaction_id = p_interaction_id
  for update;

  if not found
     or v_interaction.status <> 'processing'
     or v_interaction.emisor_id <> p_emisor_id
     or v_interaction.payload_hash <> p_payload_hash
     or v_interaction.lease_token is distinct from p_lease_token
     or v_interaction.lease_until <= pg_catalog.now() then
    raise exception 'interaction lease lost';
  end if;

  insert into public.mensajes (conversacion_id, role, content)
  values (p_conversation_id, 'user', p_user_content);

  insert into public.mensajes (conversacion_id, role, content)
  values (p_conversation_id, 'assistant', p_assistant_content);

  update public.conversaciones
  set pending_factura = case
        when coalesce(p_keep_pending, false) then pending_factura
        else p_pending
      end,
      last_interaction_id = p_interaction_id::text
  where id = p_conversation_id
    and emisor_id = p_emisor_id;

  update public.chat_interactions
  set status = 'completed',
      response = p_response,
      lease_token = null,
      lease_until = null,
      updated_at = pg_catalog.now()
  where conversation_id = p_conversation_id
    and interaction_id = p_interaction_id;

  return pg_catalog.jsonb_build_object('ok', true);
end;
$function$;

create or replace function public.release_chat_interaction(
  p_conversation_id uuid,
  p_interaction_id uuid,
  p_lease_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update public.chat_interactions
  set status = 'retryable',
      lease_token = null,
      lease_until = null,
      updated_at = pg_catalog.now()
  where conversation_id = p_conversation_id
    and interaction_id = p_interaction_id
    and status = 'processing'
    and lease_token = p_lease_token;
  return found;
end;
$function$;

revoke all on function public.claim_chat_interaction(uuid, uuid, uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.complete_chat_interaction(uuid, uuid, uuid, text, uuid, text, text, jsonb, boolean, jsonb) from public, anon, authenticated;
revoke all on function public.release_chat_interaction(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_chat_interaction(uuid, uuid, uuid, text, uuid) to service_role;
grant execute on function public.complete_chat_interaction(uuid, uuid, uuid, text, uuid, text, text, jsonb, boolean, jsonb) to service_role;
grant execute on function public.release_chat_interaction(uuid, uuid, uuid) to service_role;

     or p_lease_token is null
     or p_response is null then
    raise exception 'invalid interaction payload';
  end if;

  perform 1
  from public.conversaciones
  where id = p_conversation_id
    and emisor_id = p_emisor_id
    and canal = 'web'
    and estado = 'abierta'
  for update;

  if not found then
    raise exception 'conversation not found or not open';
  end if;

  select * into v_interaction
  from public.chat_interactions
  where conversation_id = p_conversation_id
    and interaction_id = p_interaction_id
  for update;

  if not found
     or v_interaction.status <> 'processing'
     or v_interaction.emisor_id <> p_emisor_id
     or v_interaction.payload_hash <> p_payload_hash
     or v_interaction.lease_token is distinct from p_lease_token
     or v_interaction.lease_until <= pg_catalog.now() then
    raise exception 'interaction lease lost';
  end if;

  insert into public.mensajes (conversacion_id, role, content)
  values (p_conversation_id, 'user', p_user_content);

  insert into public.mensajes (conversacion_id, role, content)
  values (p_conversation_id, 'assistant', p_assistant_content);

  update public.conversaciones
  set pending_factura = case
        when coalesce(p_keep_pending, false) then pending_factura
        else p_pending
      end,
      last_interaction_id = p_interaction_id::text
  where id = p_conversation_id
    and emisor_id = p_emisor_id;

  update public.chat_interactions
  set status = 'completed',
      response = p_response,
      lease_token = null,
      lease_until = null,
      updated_at = pg_catalog.now()
  where conversation_id = p_conversation_id
    and interaction_id = p_interaction_id;

  return pg_catalog.jsonb_build_object('ok', true);
end;
$function$;

create or replace function public.release_chat_interaction(
  p_conversation_id uuid,
  p_interaction_id uuid,
  p_lease_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update public.chat_interactions
  set status = 'retryable',
      lease_token = null,
      lease_until = null,
      updated_at = pg_catalog.now()
  where conversation_id = p_conversation_id
    and interaction_id = p_interaction_id
    and status = 'processing'
    and lease_token = p_lease_token;
  return found;
end;
$function$;

revoke all on function public.claim_chat_interaction(uuid, uuid, uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.complete_chat_interaction(uuid, uuid, uuid, text, uuid, text, text, jsonb, boolean, jsonb) from public, anon, authenticated;
revoke all on function public.release_chat_interaction(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_chat_interaction(uuid, uuid, uuid, text, uuid) to service_role;
grant execute on function public.complete_chat_interaction(uuid, uuid, uuid, text, uuid, text, text, jsonb, boolean, jsonb) to service_role;
grant execute on function public.release_chat_interaction(uuid, uuid, uuid) to service_role;

     or p_lease_token is null
     or p_response is null then
    raise exception 'invalid interaction payload';
  end if;

  perform 1
  from public.conversaciones
  where id = p_conversation_id
    and emisor_id = p_emisor_id
    and canal = 'web'
    and estado = 'abierta'
  for update;

  if not found then
    raise exception 'conversation not found or not open';
  end if;

  select * into v_interaction
  from public.chat_interactions
  where conversation_id = p_conversation_id
    and interaction_id = p_interaction_id
  for update;

  if not found
     or v_interaction.status <> 'processing'
     or v_interaction.emisor_id <> p_emisor_id
     or v_interaction.payload_hash <> p_payload_hash
     or v_interaction.lease_token is distinct from p_lease_token
     or v_interaction.lease_until <= pg_catalog.now() then
    raise exception 'interaction lease lost';
  end if;

  insert into public.mensajes (conversacion_id, role, content)
  values (p_conversation_id, 'user', p_user_content);

  insert into public.mensajes (conversacion_id, role, content)
  values (p_conversation_id, 'assistant', p_assistant_content);

  update public.conversaciones
  set pending_factura = case
        when coalesce(p_keep_pending, false) then pending_factura
        else p_pending
      end,
      last_interaction_id = p_interaction_id::text
  where id = p_conversation_id
    and emisor_id = p_emisor_id;

  update public.chat_interactions
  set status = 'completed',
      response = p_response,
      lease_token = null,
      lease_until = null,
      updated_at = pg_catalog.now()
  where conversation_id = p_conversation_id
    and interaction_id = p_interaction_id;

  return pg_catalog.jsonb_build_object('ok', true);
end;
$function$;

create or replace function public.release_chat_interaction(
  p_conversation_id uuid,
  p_interaction_id uuid,
  p_lease_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update public.chat_interactions
  set status = 'retryable',
      lease_token = null,
      lease_until = null,
      updated_at = pg_catalog.now()
  where conversation_id = p_conversation_id
    and interaction_id = p_interaction_id
    and status = 'processing'
    and lease_token = p_lease_token;
  return found;
end;
$function$;

revoke all on function public.claim_chat_interaction(uuid, uuid, uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.complete_chat_interaction(uuid, uuid, uuid, text, uuid, text, text, jsonb, boolean, jsonb) from public, anon, authenticated;
revoke all on function public.release_chat_interaction(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_chat_interaction(uuid, uuid, uuid, text, uuid) to service_role;
grant execute on function public.complete_chat_interaction(uuid, uuid, uuid, text, uuid, text, text, jsonb, boolean, jsonb) to service_role;
grant execute on function public.release_chat_interaction(uuid, uuid, uuid) to service_role;

     or p_lease_token is null
     or p_response is null then
    raise exception 'invalid interaction payload';
  end if;

  perform 1
  from public.conversaciones
  where id = p_conversation_id
    and emisor_id = p_emisor_id
    and canal = 'web'
    and estado = 'abierta'
  for update;

  if not found then
    raise exception 'conversation not found or not open';
  end if;

  select * into v_interaction
  from public.chat_interactions
  where conversation_id = p_conversation_id
    and interaction_id = p_interaction_id
  for update;

  if not found
     or v_interaction.status <> 'processing'
     or v_interaction.emisor_id <> p_emisor_id
     or v_interaction.payload_hash <> p_payload_hash
     or v_interaction.lease_token is distinct from p_lease_token
     or v_interaction.lease_until <= pg_catalog.now() then
    raise exception 'interaction lease lost';
  end if;

  insert into public.mensajes (conversacion_id, role, content)
  values (p_conversation_id, 'user', p_user_content);

  insert into public.mensajes (conversacion_id, role, content)
  values (p_conversation_id, 'assistant', p_assistant_content);

  update public.conversaciones
  set pending_factura = case
        when coalesce(p_keep_pending, false) then pending_factura
        else p_pending
      end,
      last_interaction_id = p_interaction_id::text
  where id = p_conversation_id
    and emisor_id = p_emisor_id;

  update public.chat_interactions
  set status = 'completed',
      response = p_response,
      lease_token = null,
      lease_until = null,
      updated_at = pg_catalog.now()
  where conversation_id = p_conversation_id
    and interaction_id = p_interaction_id;

  return pg_catalog.jsonb_build_object('ok', true);
end;
$function$;

create or replace function public.release_chat_interaction(
  p_conversation_id uuid,
  p_interaction_id uuid,
  p_lease_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update public.chat_interactions
  set status = 'retryable',
      lease_token = null,
      lease_until = null,
      updated_at = pg_catalog.now()
  where conversation_id = p_conversation_id
    and interaction_id = p_interaction_id
    and status = 'processing'
    and lease_token = p_lease_token;
  return found;
end;
$function$;

revoke all on function public.claim_chat_interaction(uuid, uuid, uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.complete_chat_interaction(uuid, uuid, uuid, text, uuid, text, text, jsonb, boolean, jsonb) from public, anon, authenticated;
revoke all on function public.release_chat_interaction(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_chat_interaction(uuid, uuid, uuid, text, uuid) to service_role;
grant execute on function public.complete_chat_interaction(uuid, uuid, uuid, text, uuid, text, text, jsonb, boolean, jsonb) to service_role;
grant execute on function public.release_chat_interaction(uuid, uuid, uuid) to service_role;

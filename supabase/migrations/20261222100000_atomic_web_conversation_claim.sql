-- Resolve a web conversation and claim its first interaction atomically.
-- The caller supplies the conversation UUID it observed (or generated). Locking
-- the issuer serializes conversation creation/closure for this user and issuer.
create or replace function public.resolve_web_conversation_and_claim(
  p_emisor_id uuid,
  p_user_id uuid,
  p_expected_conversation_id uuid,
  p_interaction_id uuid,
  p_payload_hash text,
  p_lease_token uuid,
  p_start_new boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_emisor public.emisores%rowtype;
  v_existing public.conversaciones%rowtype;
  v_interaction public.chat_interactions%rowtype;
  v_conversation_id uuid;
  v_claim jsonb;
  v_has_existing boolean := false;
begin
  if p_emisor_id is null
     or p_user_id is null
     or p_expected_conversation_id is null
     or p_interaction_id is null
     or p_lease_token is null
     or p_start_new is null
     or p_payload_hash is null
     or p_payload_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid web conversation claim credentials';
  end if;

  -- Serialize all web conversation lifecycle operations for this issuer.
  select * into v_emisor
  from public.emisores
  where id = p_emisor_id
    and owner_user_id = p_user_id
  for update;

  if not found then
    raise exception 'issuer not found or not owned';
  end if;

  -- A retry must always return to the conversation originally claimed.
  select * into v_interaction
  from public.chat_interactions
  where interaction_id = p_interaction_id
  for update;

  if found then
    if v_interaction.emisor_id <> p_emisor_id
       or v_interaction.payload_hash <> p_payload_hash then
      return pg_catalog.jsonb_build_object(
        'conversation_id', v_interaction.conversation_id,
        'status', 'key_conflict'
      );
    end if;
    v_conversation_id := v_interaction.conversation_id;
    v_claim := public.claim_chat_interaction(
      v_conversation_id, p_emisor_id, p_interaction_id, p_payload_hash, p_lease_token
    );
    return v_claim || pg_catalog.jsonb_build_object('conversation_id', v_conversation_id);
  end if;

  select * into v_existing
  from public.conversaciones
  where emisor_id = p_emisor_id
    and telefono = 'web:' || p_user_id::text
    and canal = 'web'
    and estado = 'abierta'
  order by created_at desc
  limit 1
  for update;
  v_has_existing := found;

  if p_start_new then
    -- An expired lease can no longer complete (complete_chat_interaction fences it).
    -- Release it before deciding whether an active worker blocks replacement.
    if v_has_existing then
      update public.chat_interactions
      set status = 'retryable', lease_token = null, lease_until = null,
          updated_at = pg_catalog.now()
      where conversation_id = v_existing.id
        and status = 'processing'
        and lease_until <= pg_catalog.now();
    end if;

    if v_has_existing and exists (
      select 1 from public.chat_interactions
      where conversation_id = v_existing.id and status = 'processing'
    ) then
      return pg_catalog.jsonb_build_object('status', 'busy', 'conversation_id', v_existing.id);
    end if;

    if v_has_existing and v_existing.pending_factura is not null then
      return pg_catalog.jsonb_build_object(
        'status', 'draft_pending',
        'conversation_id', v_existing.id
      );
    end if;

    if v_has_existing then
      update public.conversaciones
      set estado = 'cerrada'
      where id = v_existing.id
        and emisor_id = p_emisor_id
        and estado = 'abierta';
    end if;

    insert into public.conversaciones (
      id, emisor_id, telefono, canal, estado
    ) values (
      p_expected_conversation_id,
      p_emisor_id,
      'web:' || p_user_id::text,
      'web',
      'abierta'
    );
    v_conversation_id := p_expected_conversation_id;
  elsif v_has_existing then
    if v_existing.id <> p_expected_conversation_id then
      raise exception 'web conversation changed; retry with current state';
    end if;
    v_conversation_id := v_existing.id;
  else
    insert into public.conversaciones (
      id, emisor_id, telefono, canal, estado
    ) values (
      p_expected_conversation_id,
      p_emisor_id,
      'web:' || p_user_id::text,
      'web',
      'abierta'
    );
    v_conversation_id := p_expected_conversation_id;
  end if;

  v_claim := public.claim_chat_interaction(
    v_conversation_id, p_emisor_id, p_interaction_id, p_payload_hash, p_lease_token
  );

  -- A newly created/replaced conversation must never commit without its first
  -- durable claim. Raising rolls back both the close and insert above.
  if v_claim->>'status' <> 'claimed' then
    -- Existing conversations have no preceding lifecycle mutation to roll back;
    -- surface normal busy/conflict states to the caller. A new/replaced conversation
    -- must roll back unless its first interaction was durably claimed.
    if p_start_new or not v_has_existing then
      raise exception 'initial web interaction claim failed: %', v_claim->>'status';
    end if;
  end if;

  return v_claim || pg_catalog.jsonb_build_object('conversation_id', v_conversation_id);
end;
$function$;

revoke all on function public.resolve_web_conversation_and_claim(uuid, uuid, uuid, uuid, text, uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.resolve_web_conversation_and_claim(uuid, uuid, uuid, uuid, text, uuid, boolean)
  to service_role;

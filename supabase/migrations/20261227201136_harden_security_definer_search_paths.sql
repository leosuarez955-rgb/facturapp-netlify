-- Keep every SECURITY DEFINER routine away from writable schemas and temp-object shadowing.
-- All application objects referenced by these routines are schema-qualified.
-- pg_temp is explicit and last so it cannot shadow catalog objects.
ALTER FUNCTION public.adquirir_lock_wsaa(uuid, text)
  SET search_path = pg_catalog, pg_temp;
ALTER FUNCTION public.guardar_turno_chat(uuid, uuid, text, text, jsonb, boolean, text)
  SET search_path = pg_catalog, pg_temp;
ALTER FUNCTION public.read_secret(text)
  SET search_path = pg_catalog, pg_temp;
ALTER FUNCTION public.store_certificado_vault(uuid, text, text)
  SET search_path = pg_catalog, pg_temp;

ALTER FUNCTION public.claim_chat_interaction(uuid, uuid, uuid, text, uuid)
  SET search_path = pg_catalog, pg_temp;
ALTER FUNCTION public.complete_chat_interaction(uuid, uuid, uuid, text, uuid, text, text, jsonb, boolean, jsonb)
  SET search_path = pg_catalog, pg_temp;
ALTER FUNCTION public.release_chat_interaction(uuid, uuid, uuid)
  SET search_path = pg_catalog, pg_temp;
ALTER FUNCTION public.resolve_web_conversation_and_claim(uuid, uuid, uuid, uuid, text, uuid, boolean)
  SET search_path = pg_catalog, pg_temp;
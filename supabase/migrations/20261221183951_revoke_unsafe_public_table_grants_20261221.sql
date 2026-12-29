-- Revoke direct client-role access from internal application tables.
-- Backend Edge Functions use service_role; authenticated users only need
-- read access to their own records and CRUD access to their own clients.
REVOKE ALL PRIVILEGES ON TABLE
  public.emisores,
  public.conversaciones,
  public.mensajes,
  public.facturas_emitidas,
  public.numeracion_comprobantes,
  public.rate_limit_whatsapp,
  public.wsaa_tokens,
  public.chat_interactions,
  public.clientes
FROM anon, authenticated;

-- Authenticated clients may read only records covered by the existing owner RLS
-- policies. Writes are routed through the authenticated Edge Function.
GRANT SELECT ON TABLE
  public.emisores,
  public.conversaciones,
  public.mensajes,
  public.facturas_emitidas
TO authenticated;

-- The agenda uses the Supabase client directly and has owner-scoped RLS.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.clientes TO authenticated;

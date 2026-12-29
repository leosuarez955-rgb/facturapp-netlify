-- Allow one authenticated account to manage multiple fiscal issuers.
-- CUIT remains globally unique; ownership is still enforced by owner_user_id/RLS.
DROP INDEX IF EXISTS public.emisores_owner_user_id_uidx;

CREATE INDEX IF NOT EXISTS emisores_owner_user_id_idx
  ON public.emisores (owner_user_id)
  WHERE owner_user_id IS NOT NULL;
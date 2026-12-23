-- Convert the client agenda from issuer-scoped to account-scoped ownership.
-- Existing client rows are backfilled from their issuer owner. No rows are deleted.
-- Abort on orphaned rows or duplicate CUITs within an account; reconcile manually first.

ALTER TABLE public.clientes ADD COLUMN owner_user_id uuid;

UPDATE public.clientes c
SET owner_user_id = e.owner_user_id
FROM public.emisores e
WHERE e.id = c.emisor_id;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.clientes WHERE owner_user_id IS NULL) THEN
    RAISE EXCEPTION 'Cannot migrate clientes: at least one row has no owning user';
  END IF;
  IF EXISTS (
    SELECT owner_user_id, cuit
    FROM public.clientes
    WHERE cuit IS NOT NULL
    GROUP BY owner_user_id, cuit
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Cannot migrate clientes: duplicate CUITs exist within an account; reconcile them before retrying';
  END IF;
END
$$;

ALTER TABLE public.clientes
  ALTER COLUMN owner_user_id SET NOT NULL,
  ALTER COLUMN owner_user_id SET DEFAULT auth.uid(),
  ADD CONSTRAINT clientes_owner_user_id_fkey
    FOREIGN KEY (owner_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

DROP POLICY IF EXISTS "Owners can read their clients" ON public.clientes;
DROP POLICY IF EXISTS "Owners can insert their clients" ON public.clientes;
DROP POLICY IF EXISTS "Owners can update their clients" ON public.clientes;
DROP POLICY IF EXISTS "Owners can delete their clients" ON public.clientes;

DROP INDEX IF EXISTS public.clientes_emisor_cuit_unique;
DROP INDEX IF EXISTS public.clientes_emisor_nombre_idx;

ALTER TABLE public.clientes
  DROP CONSTRAINT IF EXISTS clientes_emisor_id_fkey,
  DROP COLUMN emisor_id;

CREATE UNIQUE INDEX clientes_owner_cuit_unique
  ON public.clientes (owner_user_id, cuit)
  WHERE cuit IS NOT NULL;
CREATE INDEX clientes_owner_nombre_idx
  ON public.clientes (owner_user_id, lower(nombre));

CREATE POLICY "Users can read their account clients"
  ON public.clientes FOR SELECT TO authenticated
  USING (owner_user_id = (SELECT auth.uid()));
CREATE POLICY "Users can insert their account clients"
  ON public.clientes FOR INSERT TO authenticated
  WITH CHECK (owner_user_id = (SELECT auth.uid()));
CREATE POLICY "Users can update their account clients"
  ON public.clientes FOR UPDATE TO authenticated
  USING (owner_user_id = (SELECT auth.uid()))
  WITH CHECK (owner_user_id = (SELECT auth.uid()));
CREATE POLICY "Users can delete their account clients"
  ON public.clientes FOR DELETE TO authenticated
  USING (owner_user_id = (SELECT auth.uid()));

REVOKE ALL ON TABLE public.clientes FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.clientes TO authenticated;

COMMENT ON TABLE public.clientes IS
  'Agenda personal compartida entre los emisores de una cuenta. Cada usuario solo accede a sus propios clientes.';

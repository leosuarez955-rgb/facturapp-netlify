-- Remove inherited table-level grants that bypass row-level policies.
-- RLS does not protect against TRUNCATE, and application users do not need
-- REFERENCES or TRIGGER privileges on the customer agenda.
revoke all privileges on table public.clientes from public, anon, authenticated;

grant select, insert, update, delete
  on table public.clientes
  to authenticated;

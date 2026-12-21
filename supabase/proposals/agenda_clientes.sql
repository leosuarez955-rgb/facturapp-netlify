-- PROPUESTA NO APLICADA: agenda de clientes por emisor.
-- Revisar antes de convertir en migración y aplicar en un entorno de prueba.

create table if not exists public.clientes (
  id uuid primary key default gen_random_uuid(),
  emisor_id uuid not null references public.emisores(id) on delete cascade,
  nombre text not null check (length(btrim(nombre)) between 1 and 160),
  cuit varchar(11),
  condicion_iva text,
  email text,
  telefono text,
  notas text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint clientes_cuit_formato_check
    check (cuit is null or cuit ~ '^[0-9]{11}$')
);

create unique index if not exists clientes_emisor_cuit_unique
  on public.clientes (emisor_id, cuit)
  where cuit is not null;

create index if not exists clientes_emisor_nombre_idx
  on public.clientes (emisor_id, lower(nombre));

alter table public.clientes enable row level security;

drop policy if exists "Owners can read their clients" on public.clientes;
create policy "Owners can read their clients"
  on public.clientes for select to authenticated
  using (
    exists (
      select 1 from public.emisores e
      where e.id = clientes.emisor_id
        and e.owner_user_id = (select auth.uid())
    )
  );

drop policy if exists "Owners can insert their clients" on public.clientes;
create policy "Owners can insert their clients"
  on public.clientes for insert to authenticated
  with check (
    exists (
      select 1 from public.emisores e
      where e.id = clientes.emisor_id
        and e.owner_user_id = (select auth.uid())
    )
  );

drop policy if exists "Owners can update their clients" on public.clientes;
create policy "Owners can update their clients"
  on public.clientes for update to authenticated
  using (
    exists (
      select 1 from public.emisores e
      where e.id = clientes.emisor_id
        and e.owner_user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.emisores e
      where e.id = clientes.emisor_id
        and e.owner_user_id = (select auth.uid())
    )
  );

drop policy if exists "Owners can delete their clients" on public.clientes;
create policy "Owners can delete their clients"
  on public.clientes for delete to authenticated
  using (
    exists (
      select 1 from public.emisores e
      where e.id = clientes.emisor_id
        and e.owner_user_id = (select auth.uid())
    )
  );

grant select, insert, update, delete on public.clientes to authenticated;

create or replace function public.set_clientes_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists clientes_set_updated_at on public.clientes;
create trigger clientes_set_updated_at
before update on public.clientes
for each row execute function public.set_clientes_updated_at();

-- PostgreSQL adds global default ACLs to schema-specific defaults.
-- A schema-level REVOKE cannot cancel a global GRANT, so remove global API-role
-- grants too. Future objects in any schema created by postgres need explicit grants.
-- Existing object grants are unchanged.
alter default privileges for role postgres
  revoke all privileges on tables from anon, authenticated, service_role;

alter default privileges for role postgres
  revoke all privileges on sequences from anon, authenticated, service_role;

-- Fail closed for future objects created by the postgres migration owner in public.
alter default privileges for role postgres in schema public
  revoke all privileges on tables from anon, authenticated, service_role;

alter default privileges for role postgres in schema public
  revoke all privileges on sequences from anon, authenticated, service_role;

alter default privileges for role postgres in schema public
  revoke all privileges on functions from anon, authenticated, service_role, public;

-- PostgreSQL grants EXECUTE on new functions to PUBLIC globally by default.
alter default privileges for role postgres
  revoke execute on functions from public;

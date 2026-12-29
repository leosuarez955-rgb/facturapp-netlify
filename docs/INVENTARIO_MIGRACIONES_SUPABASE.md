# Registro de migraciones de Facturapp — staging

**Proyecto:** `facturapp-staging`  
**Project ref:** `mqnsrtbqdeglikzkujho`  
**Verificación:** 29/12/2026, consulta de solo lectura a `supabase_migrations.schema_migrations`.

## Estado observado

El ledger remoto contiene **9 migraciones aplicadas**. Los archivos bajo `supabase/migrations/` se reconstruyen desde el contenido `statements[1]` devuelto por ese ledger. Longitudes y MD5 sirven como control de integridad del contenido recuperado, no como autenticación criptográfica.

| Versión | Nombre remoto | Caracteres | MD5 del SQL |
|---|---|---:|---|
| 20261221181900 | baseline_public_schema_20261217 | 14149 | `7a19233c69dcd5ba58a33e5df8609064` |
| 20261221181906 | chat_interactions_idempotency_20261218170637 | 9006 | `cec4fc227f75095859c5668f92467ab2` |
| 20261221181911 | agenda_clientes_20261218211726 | 2843 | `53282f872a8115ed784f7a7d60bc27d5` |
| 20261221181916 | atomic_web_conversation_claim_20261222100000 | 5496 | `6c8a2c45b68f30e320fd917e81d083cb` |
| 20261221181925 | clientes_least_privilege_staging | 401 | `8547b13f0d77c3ce274ae5fac39b112b` |
| 20261221183951 | revoke_unsafe_public_table_grants_20261221 | 937 | `de3a1b0e8ece7f6e93ee657e4e49a4f8` |
| 20261223184359 | account_scoped_client_agenda | 3495 | `8898b03a53cb20ed502ea366827c8c1b` |
| 20261223214201 | allow_multiple_issuers_per_account | 336 | `fcf9d67bb80b8f922fc3180073e9f28c` |
| 20261227201136 | harden_security_definer_search_paths | 1167 | `7e9d31f096af9cd3fcd853a5cdde39a9` |

## Alcance y advertencias

- La primera migración es un **baseline público** de 14.149 caracteres, capturado originalmente desde el proyecto `vjotksbiyfeuwgntxsww` el 17/12/2026. Staging registra ese SQL como su primer baseline; no equivale al historial original completo de ese proyecto ni reconstruye por sí solo Auth, Storage, Vault, cron, extensiones o configuración de Edge Functions.
- El repositorio separado `facturapp-api`, rama `recovery/migrations-from-schema-history`, contiene 26 migraciones históricas recuperadas del ledger del proyecto `vjotksbiyfeuwgntxsww`. Esas 26 versiones **no forman parte** del ledger actual de staging y no deben copiarse a esta secuencia.
- Las migraciones correctivas `20261221142849_revoke_excess_client_table_privileges.sql` y `20261221142850_harden_public_default_privileges.sql` se conservan bajo `supabase/proposals/`: no aparecen como versiones aplicadas en el ledger de staging.
- No ejecutar los archivos históricos como lote ni usar `migration repair` para ocultar diferencias.
- Esta reconciliación es de archivos versionados. No ejecuta DDL, no altera el ledger remoto y no despliega funciones.

## Corrección nueva propuesta

Se agrega `20261229120000_validate_chat_interaction_payload_hash.sql` como migración **nueva**, sin reescribir las versiones ya aplicadas. Las RPC remotas `claim_chat_interaction` y `complete_chat_interaction` usaban comparaciones regex sin comprobar explícitamente `IS NULL`. En PostgreSQL, `NULL !~ regex` devuelve NULL y una condición IF NULL no entra en la rama de error. La corrección agrega el rechazo explícito y mantiene los permisos restringidos a `service_role`.

La prueba de integración aplica esta migración después de las migraciones históricas exactas y verifica que ambos RPC rechacen hashes nulos. La migración propuesta no se aplicó a Supabase.

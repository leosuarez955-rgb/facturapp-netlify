# Inventario de historial de migraciones Supabase

**Corte verificado:** 21/12/2026  
**Proyecto:** `facturacion-arca-whatsapp` (`vjotksbiyfeuwgntxsww`)  
**Repositorio:** `leosuarez955-rgb/facturapp-netlify`

## Diagnóstico

El historial remoto registra **28 migraciones**. La carpeta `supabase/migrations` de esta rama contiene solo **4 archivos**:

| Versión | Archivo local | Estado remoto |
|---|---|---|
| `20261218170637` | `20261218170637_chat_interactions_idempotency.sql` | Aplicada |
| `20261218211726` | `20261218211726_agenda_clientes.sql` | Aplicada |
| `20261221142849` | `20261221142849_revoke_excess_client_table_privileges.sql` | Pendiente |
| `20261221142850` | `20261221142850_harden_public_default_privileges.sql` | Pendiente |

Por lo tanto, **26 migraciones remotas históricas no tienen su archivo SQL correspondiente en el repositorio**. El directorio actual no es un historial completo ni permite reconstruir de forma reproducible una base vacía.

## Recuperación parcial en repositorio separado

El repositorio `leosuarez955-rgb/facturapp-api` contiene una recuperación complementaria:

- `supabase/snapshots/20261217_public_schema.sql`: fotografía del esquema público observado el 17/12/2026; no reemplaza los 26 SQL históricos faltantes.
- `supabase/migrations/20261218170637_chat_interactions_idempotency.sql` y `20261218211726_agenda_clientes.sql`: migraciones posteriores recuperadas y versionadas.
- `.github/workflows/reconstructed-baseline.yml`: reconstruye ese snapshot en PostgreSQL descartable, aplica las dos migraciones y ejecuta aserciones de esquema, RLS y privilegios.

Esto permite probar una **reconstrucción del baseline capturado**, pero todavía no acredita una reconstrucción desde cero a través de las 28 migraciones originales ni de todos los componentes administrados de Supabase. La propuesta de endurecimiento de privilegios permanece separada y no se aplica al proyecto compartido.
## Historial registrado en Supabase

| Versión | Nombre remoto |
|---|---|
| `20260810225450` | `schema_facturacion_arca` |
| `20260810225648` | `unique_comprobante_constraint` |
| `20260811102145` | `numeracion_comprobantes_lock` |
| `20260811102543` | `activar_rls_todas_las_tablas` |
| `20260811155142` | `agregar_last_interaction_id` |
| `20260811213047` | `rollback_numero_comprobante_en_rechazo` |
| `20260811220720` | `relajar_unicidad_comprobante_solo_emitidas` |
| `20260811222414` | `soporte_notas_debito_credito` |
| `20260812023322` | `completar_notas_debito_credito` |
| `20260812103235` | `fix_unicidad_incluir_tipo_operacion` |
| `20260825011710` | `add_meta_message_id_idempotencia` |
| `20260825012658` | `vault_certificados_y_multitenant` |
| `20260825024530` | `revocar_acceso_publico_funciones_vault` |
| `20260825204316` | `habilitar_pg_cron_y_pg_net` |
| `20260825204354` | `reintentos_diferidos_cron` |
| `20260826102142` | `verificacion_diferida_pendientes` |
| `20260826102408` | `fix_search_path_funciones_numeracion` |
| `20260826205221` | `rate_limit_whatsapp_p5` |
| `20260831105528` | `revocar_execute_publico_numeracion_comprobantes` |
| `20260831105542` | `revocar_execute_anon_authenticated_numeracion_comprobantes` |
| `20261001165918` | `indices_conversaciones_mensajes_y_hardening_liberar_simple` |
| `20261002024743` | `indices_conversaciones_mensajes_y_hardening_liberar_simple` |
| `20261021173029` | `add_emisor_auth_owner` |
| `20261021173653` | `link_initial_emisor_owner` |
| `20261021173800` | `add_owner_read_policies_facturapp` |
| `20261025023819` | `add_guardar_turno_chat_atomico` |
| `20261218170637` | `chat_interactions_idempotency` |
| `20261218211726` | `agenda_clientes` |

## Plan seguro de recuperación

1. Recuperar los SQL originales de las 26 versiones faltantes desde el historial Git, respaldos o artefactos de CI confiables. No reconstruirlos por intuición a partir del esquema actual.
2. Verificar que cada archivo corresponda exactamente a su versión, orden y efecto histórico; conservar incluso migraciones correctivas o rollbacks.
3. Comparar el esquema, funciones, políticas, triggers, índices, grants y extensiones resultantes con el proyecto remoto.
4. Recién después, probar una reconstrucción completa en un proyecto Supabase aislado y descartable.
5. Mantener las migraciones correctivas `20261221142849` y `20261221142850` separadas y pendientes hasta completar la validación controlada.

## Restricciones

- **No ejecutar `supabase db reset` ni usar este directorio para crear una base vacía** mientras falten las 26 migraciones.
- No marcar migraciones como aplicadas ni alterar el historial remoto para ocultar la diferencia.
- No aplicar las dos migraciones correctivas en el proyecto compartido como parte de esta recuperación.
- No desplegar Edge Functions ni modificar producción.
- Este documento inventaría el estado; no reemplaza los SQL originales ni acredita que una reconstrucción ya haya sido probada.

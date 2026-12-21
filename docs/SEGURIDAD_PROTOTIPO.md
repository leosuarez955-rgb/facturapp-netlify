# Seguridad del prototipo de Facturapp

## Estado predeterminado

La emisión de comprobantes debe permanecer deshabilitada durante el prototipo.

La Edge Function `emitir-factura` está ACTIVE en Supabase (versión 45), pero contiene un bloqueo hard-coded `if (true)` que devuelve HTTP 423 (`emision_deshabilitada`) antes de consultar emisores, certificados o servicios ARCA. No existe una variable de entorno que pueda habilitarla: el bloqueo no depende de configuración.

El código posterior contiene endpoints de homologación y producción, pero queda inalcanzable mientras se mantenga ese bloqueo. No quitarlo ni reemplazarlo por un feature flag durante el prototipo. La función requiere una revisión independiente antes de cualquier habilitación.

## Configuración

- No agregar ni usar variables de entorno para habilitar emisión; el bloqueo actual es hard-coded.
- No colocar secretos ni claves de servicio en variables `VITE_*` ni en el frontend.
- La clave `service_role` solo puede existir en el entorno servidor.
- La acción `confirmar` de `chat-api` permanece bloqueada para usuarios.
- La emisión real no debe habilitarse por el solo hecho de que el contribuyente tenga permisos para facturar desde Comprobantes en Línea.

## Antes de habilitar homologación

Se requiere completar y verificar:
1. Registro durable de operación antes de cualquier solicitud a ARCA.
2. Clave de idempotencia y hash calculado en servidor.
3. Bloqueo de secuencia por emisor, ambiente, punto de venta y tipo.
4. Registro inmutable de intentos y recuperación con lease.
5. Validación estricta de HTTP, SOAP Fault, resultado de cabecera y detalle, CAE y vencimiento.
6. Persistencia confirmada antes de responder éxito.
7. Pruebas de concurrencia, timeout y recuperación.
8. Revisión de permisos, RLS y secretos.

## Restricción operativa

El bloqueo ya está activo en la función desplegada v45. Los cambios de estas ramas no modifican esa función. Cualquier despliegue futuro debe conservar el bloqueo hard-coded y no activar emisión real.


## Hallazgos de auditoría (21/12/2026)

- Todas las tablas de `public` tienen RLS habilitado.
- El advisor marca cuatro tablas internas sin políticas RLS (`chat_interactions`, `numeracion_comprobantes`, `rate_limit_whatsapp`, `wsaa_tokens`). Se mantienen sin políticas deliberadamente y sin grants a `anon`/`authenticated`: el acceso es exclusivo del backend `service_role`, por lo que RLS aplica denegación por defecto a clientes.
- No se encontraron grants de tablas para `anon`; `authenticated` tiene acceso directo solo a `clientes` (CRUD) y lectura de `emisores`.
- En `clientes` se detectaron grants heredados de `TRUNCATE`, `REFERENCES` y `TRIGGER` para roles de aplicación. Las migraciones correctivas `20261221142849` y `20261221142850` están en GitHub, pendientes de aplicación remota.
- Los privilegios por defecto de objetos nuevos creados por `postgres` en `public` eran amplios; la segunda migración los cierra para evitar accesos heredados.
- Supabase informa que la protección contra contraseñas filtradas está deshabilitada. Habilitarla desde Authentication → Settings → Password Security cuando se revise la configuración de Auth.
- La extensión `pg_net` está en el esquema `public`. No moverla sin revisar primero las tareas `pg_cron` que la utilizan.
- La migración de idempotencia de chat `20261218170637` está aplicada y `chat-api` v43 está ACTIVE; esto no equivale a idempotencia de emisión.
- `verificar-pendientes` está ACTIVE (v13). El cron `verificar-pendientes-arca` está activo cada 10 minutos; al momento de la auditoría hay 0 comprobantes en estado `pendiente_verificacion`, por lo que no tiene filas para consultar en ARCA. No desactivar el cron sin revisar antes el proceso de recuperación.

# Seguridad del prototipo de Facturapp

## Estado predeterminado

La emisión de comprobantes debe permanecer deshabilitada durante el prototipo.

La Edge Function `emitir-factura` aplica un bloqueo fail-closed: solo continúa si la variable de entorno del servidor `FACTURAPP_EMISSION_ENABLED` tiene exactamente el valor `true`. Si la variable falta, tiene otro valor o está configurada como `false`, responde HTTP 423 con el código `emision_deshabilitada`.

Además, la función rechaza cualquier ambiente distinto de homologación. Esta validación es una segunda barrera y no sustituye la autorización ni la idempotencia durable que todavía deben implementarse.

## Configuración

- No configurar `FACTURAPP_EMISSION_ENABLED=true` en el proyecto durante el prototipo.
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

Este cambio en GitHub no modifica la Edge Function ya desplegada. La protección solo estará activa en Supabase después de desplegar expresamente esta versión. Hasta entonces, no se debe considerar que el backend publicado ya aplica este bloqueo.

# Facturapp — prototipo de asistencia para facturación

Frontend React + Vite para ayudar a monotributistas, profesionales independientes y pequeños comercios a preparar borradores de comprobantes y comprender sus datos fiscales desde el celular.

## Alcance de esta versión

- Inicio de sesión con Supabase Auth.
- Selección del emisor autorizado para la cuenta.
- Asistente conversacional para preparar borradores de facturas y notas.
- Identificación de datos faltantes y presentación de importes estimados.
- Recuperación de conversaciones y borradores web guardados.
- Vista separada de borradores y consulta de solo lectura del historial de comprobantes registrados.
- **No emite comprobantes, no solicita CAE ni genera comprobantes fiscales válidos.**
- La vista previa es un borrador de trabajo; no equivale a un comprobante ni acredita una operación fiscal.

## Configuración local

1. Instalar Node.js 20.19+ (LTS).
2. Copiar `.env.example` a `.env.local`.
3. Completar `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` con los valores públicos del proyecto. Nunca usar `service_role` ni una clave secreta en el frontend.
4. Ejecutar `npm install` y `npm run dev`.
5. Validar con `npm test` y `npm run build`.

## Seguridad y despliegue

La rama incorpora bloqueo de confirmación y emisión para el prototipo, además de una barrera fail-closed en `emitir-factura`. **Estos cambios de backend todavía no están desplegados en Supabase** y, por lo tanto, no protegen la función que actualmente está publicada.

La rama también incorpora idempotencia durable para los turnos del chat. Requiere aplicar primero la migración `20261218090000_chat_interactions_idempotency.sql` en un entorno aislado y desplegar luego la Edge Function compatible. La migración no fue ejecutada y la función no fue desplegada.

No fusionar ni desplegar a producción hasta completar la validación controlada. Mantener secretos exclusivamente en Supabase. No deshabilitar CORS como solución de seguridad.

## Pendientes del prototipo

1. Validar la migración y la integración de idempotencia del chat en un entorno aislado.
2. Completar la revisión de seguridad de las Edge Functions desplegadas.
3. Diseñar una agenda persistente de clientes con permisos y RLS.
4. Mejorar la experiencia móvil y los mensajes de error.
5. Incorporar información fiscal y recordatorios como módulos opcionales.

La emisión ante ARCA permanece bloqueada. No activar `FACTURAPP_EMISSION_ENABLED` ni realizar pruebas con comprobantes reales.

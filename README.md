# Facturapp — prototipo de asistencia para facturación

Frontend React + Vite para ayudar a monotributistas, profesionales independientes y pequeños comercios a preparar borradores de comprobantes y comprender sus datos fiscales desde el celular.

## Alcance de esta versión
- Inicio de sesión con Supabase Auth.
- Selección del emisor autorizado para la cuenta.
- Asistente conversacional para preparar vistas previas de facturas y notas.
- Recuperación de la última conversación web abierta y del borrador asociado.
- Identificación de datos faltantes y presentación de importes estimados.
- Consulta de solo lectura del historial de comprobantes registrados para el emisor.
- **No emite comprobantes, no solicita CAE y no genera comprobantes fiscales válidos.**
- La vista previa es un borrador de trabajo; no equivale a un comprobante ni acredita una operación fiscal.

## Configuración local
1. Instalar Node.js 20.19+ (LTS).
2. Copiar `.env.example` a `.env.local`.
3. Completar `VITE_SUPABASE_ANON_KEY` con la clave pública/anon del proyecto. Nunca usar `service_role` ni una clave secreta en el frontend.
4. Ejecutar `npm install` y `npm run dev`.
5. Validar con `npm test` y `npm run build`.

## Variables de entorno
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

## Seguridad y despliegue
El frontend ya no expone una acción para confirmar o emitir facturas. Sin embargo, esto **no sustituye un bloqueo del lado del servidor**.

La auditoría del backend desplegado detectó que `emitir-factura` admitía una vía de acceso con JWT de usuario y que `chat-api` ejecutaba una ruta de confirmación que consumía el borrador antes de emitir. Esta rama incorpora correcciones de código para rechazar la emisión directa desde sesiones de usuario y deshabilitar la confirmación en `chat-api`. **Estas correcciones todavía no están desplegadas en Supabase.** Antes de publicar esta versión como prototipo de uso externo, hay que revisar y desplegar de forma controlada esas funciones, y verificar que solo el flujo interno autorizado pueda invocar el emisor.

No desplegar esta rama a producción hasta completar esa corrección del backend y validar autenticación, propiedad del emisor y RLS. Mantener secretos exclusivamente en Supabase. No deshabilitar CORS como solución de seguridad.

## Próximas etapas
1. Cerrar la ruta directa de emisión desde usuarios.
2. Separar borradores de comprobantes emitidos en el modelo de datos.
3. Incorporar agenda de clientes e historial.
4. Implementar idempotencia durable y recuperación antes de habilitar cualquier emisión real.
5. Añadir información fiscal y recordatorios como módulos opcionales.

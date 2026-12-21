# Guía de mantenimiento de Facturapp

## Propósito del producto
Facturapp es una PWA mobile-first para monotributistas, profesionales independientes y pequeños comercios de Argentina. Debe ayudar a personas sin conocimientos contables a preparar borradores de comprobantes, recuperar su trabajo y entender los datos que necesitan completar.

El prototipo prioriza simplicidad, claridad y operación de bajo costo. No debe transformarse en un sistema contable complejo.

## Arquitectura actual
- Frontend: React, TypeScript y Vite; despliegue previsto en Netlify.
- Backend: Supabase Auth, PostgreSQL y Edge Functions.
- `src/App.tsx`: interfaz principal, autenticación, selector de emisor, asistente, borradores e historial.
- `src/lib/chat.ts`: cliente autenticado de `chat-api`, validación defensiva de respuestas y tipos del dominio.
- `src/lib/supabase.ts`: inicialización del cliente Supabase con variables públicas `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`.
- `src/lib/comprobantePdf.ts`: generación del PDF/representación visual existente. No modificar su lógica fiscal ni el QR ARCA sin revisión específica.
- `supabase/functions/chat-api/index.ts`: API autenticada para emisores, historial, recuperación de conversaciones/borradores y turnos del chat.
- `supabase/functions/emitir-factura/index.ts`, `verificar-pendientes` y `wsaa-token`: componentes heredados de integración ARCA; no habilitar ni ampliar emisión dentro del prototipo.
- `supabase/migrations`: cambios versionados de base de datos. Nunca ejecutar migraciones remotas sin aprobación específica.

## Reglas funcionales y de seguridad
- El flujo del prototipo termina en un borrador revisable. No autorizar ni emitir comprobantes reales.
- Mantener la emisión bloqueada y no activar `FACTURAPP_EMISSION_ENABLED`.
- No enviar CUIL/CUIT real ni credenciales a pruebas automatizadas. Usar datos ficticios.
- Nunca incluir `service_role`, claves privadas, certificados, tokens ni secretos en el frontend o en Git.
- Todas las operaciones deben validar sesión, propiedad del emisor y alcance de la conversación.
- Al crear tablas en `public`, revocar explícitamente `ALL` de `PUBLIC`, `anon` y `authenticated` antes de conceder solo los privilegios CRUD necesarios; RLS no protege frente a `TRUNCATE`. Revisar también los privilegios efectivos y las políticas.
- Mantener los privilegios por defecto de objetos nuevos en `public` cerrados para `anon`, `authenticated` y `service_role`; cada migración debe conceder acceso explícito a los roles que realmente lo necesiten. Las funciones deben tener `EXECUTE` explícito y nunca heredar ejecución pública por defecto.
- No tratar errores de red/ARCA como rechazos fiscales confirmados.
- No alterar el formato QR de `comprobantePdf.ts` sin revisar el impacto.
- No ejecutar SQL, migraciones, cambios de RLS, secretos ni despliegues remotos sin autorización concreta.
- Trabajar en ramas y PR; no fusionar ni desplegar a producción sin autorización.
- No agregar servicios pagos ni dependencias innecesarias.

## Idempotencia del chat
La rama de prototipo incorpora una migración y RPC para reservar, completar y liberar interacciones del chat. La función desplegada debe ser compatible con esa migración. Orden obligatorio: validar esquema y migración en un entorno aislado; aplicar migración; luego desplegar la función correspondiente. No desplegar solo una parte del conjunto.

La idempotencia del chat no cubre la emisión ARCA.

## Calidad
- Ejecutar `npm test` y `npm run build` para cambios frontend.
- Ejecutar `deno check` para las Edge Functions modificadas.
- Ejecutar las pruebas SQL y de concurrencia para cambios de idempotencia.
- Mantener las pruebas automatizadas deterministas y sin datos personales reales.
- Documentar explícitamente todo cambio que requiera migración o despliegue remoto.
- Preferir cambios pequeños, revisables y con una razón concreta; no reescribir módulos completos para resolver problemas puntuales.

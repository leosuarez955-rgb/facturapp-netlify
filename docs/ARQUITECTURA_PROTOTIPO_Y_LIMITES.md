# Estado funcional y límites del prototipo

## Funciones incorporadas en esta rama

La Edge Function `chat-api` contempla estas acciones para una sesión autenticada:

- `listar_emisores`: lista emisores cuyo `owner_user_id` coincide con el usuario.
- `listar_facturas`: consulta hasta 50 registros de `facturas_emitidas` del emisor autorizado.
- `obtener_ultima_conversacion`: recupera la última conversación web abierta y sus últimos mensajes.
- `listar_borradores`: lista hasta 50 conversaciones web abiertas del usuario y emisor que contienen `pending_factura`.
- `obtener_borrador`: recupera una conversación elegida, validando titularidad, emisor, canal y usuario web.
- `mensaje`: reserva la interacción con `claim_chat_interaction`, procesa el mensaje y guarda los mensajes, el borrador y la respuesta mediante `complete_chat_interaction`.
- `confirmar`: rechaza la confirmación; el prototipo no emite ni solicita CAE.

## Modelo funcional actual

1. El borrador se almacena en `conversaciones.pending_factura`: hay un borrador vigente por conversación, no una entidad independiente de borradores.
2. La sección “Borradores” permite localizar y abrir conversaciones web abiertas con un borrador pendiente.
3. El historial consulta `facturas_emitidas` y no mezcla borradores con comprobantes registrados como emitidos.
4. La tabla persistente `clientes` ya existe en Supabase con RLS por titularidad del emisor. La UI de agenda está en PR #3 (draft) y no se publicó en producción. La auditoría encontró grants de tabla excesivos; las migraciones correctivas están pendientes.
5. Los mensajes del chat usan una clave UUID de interacción. El backend compara una huella del usuario, emisor, conversación y mensaje para rechazar la reutilización de una clave con otro contenido.
6. Una interacción completada conserva su respuesta para permitir reintentos sin duplicar mensajes. Los leases recuperan reservas abandonadas; la ventana actual es de 90 segundos y debe contrastarse con los timeouts operativos reales.

## Idempotencia del chat: estado de despliegue

La rama contiene:

- Migración aplicada `20261218170637_chat_interactions_idempotency.sql`.
- RPC `claim_chat_interaction`, `complete_chat_interaction` y `release_chat_interaction`.
- Integración de estas RPC en `chat-api`.
- Clave de interacción generada por el frontend y persistencia temporal de su identificador en `sessionStorage`.
- Pruebas SQL y de concurrencia ejecutadas sobre un PostgreSQL descartable en CI.

**Está activa en el proyecto Supabase remoto:** la migración `20261218170637` está registrada y `chat-api` v43 incluye las tres RPC. La CI valida los contratos SQL y concurrencia en PostgreSQL efímero; no reemplaza pruebas integradas de futuras modificaciones en un entorno aislado.

Orden obligatorio:
1. Verificar el esquema remoto en modo solo lectura.
2. Aplicar y probar la migración en un entorno aislado compatible.
3. Validar permisos, RLS, concurrencia, leases y recuperación.
4. Desplegar `chat-api` solo después de aplicar correctamente la migración en ese mismo entorno.
5. Probar manualmente el flujo con cuenta y emisor de prueba.

## Riesgos y trabajo pendiente

- La idempotencia de mensajes no equivale a idempotencia de emisión.
- No se implementó todavía el registro durable de operaciones de emisión, reservas serializadas de numeración ni reconciliación integral con ARCA.
- Las funciones de emisión y verificación requieren una revisión independiente antes de cualquier habilitación. La emisión permanece bloqueada.
- La agenda de clientes ya tiene tabla, propiedad por emisor, RLS, índices y validación local de CUIT. Pendiente aplicar la corrección de privilegios de tabla y de privilegios por defecto.
- La clave en `sessionStorage` no se comparte entre dispositivos y no sobrevive al cierre definitivo de la pestaña.

## Restricciones operativas

- Las correcciones actuales permanecen en ramas/PR; no se modificó Supabase ni el sitio publicado en Netlify durante esta auditoría.
- No ejecutar migraciones ni SQL automáticamente.
- No quitar el bloqueo hard-coded de `emitir-factura`; ninguna variable de entorno debe habilitar la emisión.
- No usar producción de ARCA ni emitir comprobantes reales durante el prototipo.

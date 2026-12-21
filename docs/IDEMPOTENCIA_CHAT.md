# Idempotencia durable de mensajes de Facturapp

## Objetivo

Evitar que un mismo envío web se procese o guarde dos veces cuando hay doble clic, reintento por timeout o pérdida de la respuesta HTTP. No es una autorización de emisión: el chat sigue preparando borradores y la emisión ante ARCA continúa deshabilitada.

## Implementación desplegada y verificada

- El navegador genera un UUID por envío y lo conserva en memoria y en `sessionStorage` mientras la respuesta sea incierta. En `sessionStorage` guarda solo el UUID y una huella SHA-256 del contexto (emisor, indicador de conversación nueva y mensaje); no guarda el texto ni datos fiscales. Si el usuario reenvía el mismo texto en la misma pestaña, incluso después de recargar, reutiliza esa clave.
- La Edge Function exige `interaction_id` UUID y calcula SHA-256 del usuario, emisor, conversación y mensaje.
- Antes de llamar al modelo, solicita una reserva transaccional en `claim_chat_interaction`.
- La clave es globalmente única. Si el primer intento creó una conversación pero la respuesta se perdió, la función encuentra la interacción y vuelve a esa conversación.
- Una interacción completada devuelve la respuesta previamente guardada, sin volver a llamar al modelo ni insertar mensajes, incluso si la conversación fue cerrada después de completarse. Las interacciones aún no completadas requieren que la conversación siga abierta.
- Una interacción activa devuelve estado de procesamiento. Una conversación no procesa dos mensajes distintos simultáneamente.
- `complete_chat_interaction` guarda los dos mensajes, actualiza el borrador y conserva la respuesta HTTP en una única transacción.
- Un fallo recuperable libera la reserva mediante `release_chat_interaction`. Si el proceso muere, el lease vence a los 90 segundos; un trabajador posterior puede reclamarla. El token de lease impide que un trabajador antiguo finalice una reserva que ya perdió.
- La tabla no es accesible para `anon` ni `authenticated`; RLS está habilitado y las funciones se conceden únicamente a `service_role`.

## Orden obligatorio de despliegue

1. La migración `20261218170637_chat_interactions_idempotency.sql` ya figura aplicada en Supabase.
2. La tabla `chat_interactions` y las tres RPC están presentes; se verificaron columnas, índices, funciones y permisos en modo solo lectura.
3. `chat-api` versión 43 está ACTIVE y contiene llamadas a `claim_chat_interaction`, `complete_chat_interaction` y `release_chat_interaction`.
4. La CI prueba replay, conflictos, concurrencia y recuperación en PostgreSQL efímero.
5. Cualquier cambio futuro de esta integración debe probarse primero en un entorno aislado y desplegarse solo después de verificar su migración correspondiente.

La idempotencia de turnos de chat está activa; esto no habilita ni implementa idempotencia de emisión ante ARCA.

## Pruebas obligatorias

- Repetir la misma clave y payload luego de una respuesta exitosa: debe devolver la misma respuesta y no insertar nuevos mensajes.
- Repetir la misma clave con payload distinto: debe responder conflicto.
- Dos solicitudes simultáneas con la misma clave: una procesa; la otra recibe estado en curso.
- Dos claves distintas simultáneas en la misma conversación: la segunda espera/reintenta; no procesa en paralelo.
- Perder la respuesta HTTP después del commit y reintentar: debe devolver el resultado persistido.
- Matar el proceso después de reclamar y antes de completar: tras vencer el lease, otra solicitud puede reclamar.
- El trabajador anterior no puede completar después de perder su lease.
- Error de Gemini: libera la reserva y permite reintentar la misma clave.
- Intentar leer/escribir la tabla o ejecutar RPC desde `anon` o `authenticated`: debe ser denegado.
- Repetir una solicitud de un emisor distinto con la misma clave: debe fallar sin revelar la respuesta original.

## Cobertura automatizada incorporada

`supabase/tests/chat_interactions_idempotency.sql` se ejecuta en un PostgreSQL efímero desde GitHub Actions. Cubre:
- primer claim, duplicado activo y conflicto de payload;
- bloqueo de claves distintas dentro de una conversación;
- recuperación de lease vencido;
- persistencia atómica de mensajes, borrador y respuesta;
- replay sin duplicar mensajes;
- fencing: un trabajador viejo no puede completar ni liberar la reserva de un trabajador nuevo;
- liberación recuperable y nuevo claim;
- RLS y permisos denegados a `anon` y `authenticated`.

El pipeline también ejecuta pruebas Vitest, build TypeScript/Vite, chequeo de tipos de Edge Functions y verificación de que no haya claves privadas en el frontend. La suite PostgreSQL usa fixtures con los tipos y columnas reales relevantes de Supabase en un servicio descartable; no toca el proyecto Supabase real.

## Estado verificado en Supabase (solo lectura, 21/12/2026)

- El historial remoto registra `20261218170637 chat_interactions_idempotency` y `20261218211726 agenda_clientes`.
- La tabla `chat_interactions`, sus tres RPC y los índices esperados existen. Los RPC son SECURITY DEFINER con `search_path` vacío y ejecución reservada a `service_role`.
- `chat-api` versión 43 está ACTIVE y contiene las tres llamadas RPC de idempotencia.
- `mensajes.id` es UUID con `gen_random_uuid()`; `conversaciones` exige `telefono`. Los fixtures de CI reflejan esos tipos.
- La tabla `clientes` existe con RLS y cuatro políticas de titularidad por emisor. La auditoría detectó grants excesivos de `TRUNCATE`, `REFERENCES` y `TRIGGER`; las migraciones correctivas `20261221142849` y `20261221142850` están versionadas, pero aún no aplicadas.
- El repositorio todavía no contiene el historial completo de las migraciones anteriores del proyecto. No usar este directorio como reconstrucción integral de una base vacía hasta recuperar ese historial.

La organización sigue en plan Free y no se creó una rama remota de Supabase ni se generó costo. Las pruebas SQL se ejecutan en PostgreSQL efímero de GitHub Actions. No se aplicaron migraciones ni se desplegaron funciones durante esta auditoría.

## Límites conocidos antes de producción

- La clave pendiente se conserva en `sessionStorage` de la pestaña y sobrevive a una recarga, pero no al cierre definitivo de la pestaña/navegador ni a otro dispositivo. Si el usuario reenvía un mensaje distinto, la clave pendiente anterior se reemplaza. El backend sigue siendo la autoridad de idempotencia.
- La retención de interacciones completadas debe definirse antes de producción. No eliminar registros mientras puedan existir reintentos válidos.
- La ventana de lease de 90 segundos debe superar el timeout máximo real de Gemini y ser ajustada con métricas.
- Este diseño cubre turnos de chat; no reemplaza la tabla durable de operaciones de emisión, reservas de numeración ni reconciliación con ARCA.

## Estado operativo

La idempotencia básica de turnos (`claim`/`complete`/`release`) está aplicada en Supabase y desplegada en `chat-api` v43. Sin embargo, el cierre y la creación de conversaciones siguen separados en llamadas REST; la atomicidad nueva todavía no está desplegada y la carrera conocida permanece en producción. La migración `20261222100000_atomic_web_conversation_claim.sql` está versionada en la rama y debe aplicarse antes de actualizar `chat-api`. Las dos migraciones correctivas de privilegios de agenda están solo en GitHub y no se aplicaron. La emisión real ante ARCA permanece bloqueada.

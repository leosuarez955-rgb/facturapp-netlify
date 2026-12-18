# Idempotencia durable de mensajes de Facturapp

## Objetivo

Evitar que un mismo envío web se procese o guarde dos veces cuando hay doble clic, reintento por timeout o pérdida de la respuesta HTTP. No es una autorización de emisión: el chat sigue preparando borradores y la emisión ante ARCA continúa deshabilitada.

## Implementación preparada en esta rama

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

1. Revisar y probar la migración en una rama de desarrollo desechable de Supabase.
2. Verificar grants, RLS, restricciones, concurrencia y recuperación de leases.
3. Desplegar `chat-api` solo después de que la migración esté aplicada en ese mismo entorno.
4. Publicar frontend y ejecutar pruebas manuales con cuenta y emisor de prueba.
5. Recién después evaluar el paso a producción con autorización explícita.

No desplegar la Edge Function antes de la migración: el código requiere `chat_interactions` y sus tres RPC nuevas. No ejecutar esta migración en producción desde este PR.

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

## Compatibilidad revisada contra Supabase (solo lectura)

En la revisión del proyecto remoto se confirmó:
- Las tablas `emisores`, `conversaciones` y `mensajes` existen y sus columnas usadas por los RPC coinciden con la migración.
- `mensajes.id` es UUID con `gen_random_uuid()`; el fixture de CI se ajustó para reflejarlo (antes era un bigint artificial).
- `conversaciones` exige `telefono`; el fixture ahora lo incluye.
- La función actual `guardar_turno_chat` inserta `role` y `content` en `mensajes`, igual que `complete_chat_interaction`.
- Las políticas RLS existentes permiten lectura de conversaciones/mensajes solo al titular del emisor; la nueva tabla permanece sin políticas de cliente y se reserva al backend.
- La migración `20261218090000_chat_interactions_idempotency` todavía no figura en el historial remoto y `chat_interactions` no existe allí.

La organización está en plan Free y no hay ramas de desarrollo de Supabase creadas. La documentación vigente de Supabase indica que las ramas de preview requieren Pro. Por eso no se creó una rama remota ni se generó un costo: la validación SQL se mantiene en PostgreSQL efímero de GitHub Actions. Antes de activar el cambio en el proyecto remoto hará falta un entorno aislado compatible; no se debe usar producción para la primera aplicación de la migración.

## Límites conocidos antes de producción

- La clave pendiente se conserva en `sessionStorage` de la pestaña y sobrevive a una recarga, pero no al cierre definitivo de la pestaña/navegador ni a otro dispositivo. Si el usuario reenvía un mensaje distinto, la clave pendiente anterior se reemplaza. El backend sigue siendo la autoridad de idempotencia.
- La retención de interacciones completadas debe definirse antes de producción. No eliminar registros mientras puedan existir reintentos válidos.
- La ventana de lease de 90 segundos debe superar el timeout máximo real de Gemini y ser ajustada con métricas.
- Este diseño cubre turnos de chat; no reemplaza la tabla durable de operaciones de emisión, reservas de numeración ni reconciliación con ARCA.

## Estado operativo

Los cambios de esta carpeta y de la Edge Function están solo en la rama GitHub. La migración no fue ejecutada, Supabase no fue modificado, la función desplegada no cambió y Netlify no fue desplegado. La emisión real permanece bloqueada.

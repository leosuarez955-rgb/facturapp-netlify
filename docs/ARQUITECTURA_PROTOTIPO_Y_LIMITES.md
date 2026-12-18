# Estado funcional y límites del prototipo

## Funciones que el backend de esta rama admite hoy

La Edge Function `chat-api` implementa estas acciones para una sesión autenticada:

- `listar_emisores`: lista emisores cuyo `owner_user_id` coincide con el usuario.
- `listar_facturas`: consulta los últimos 50 registros de `facturas_emitidas` del emisor autorizado.
- `obtener_ultima_conversacion`: recupera la última conversación web abierta del emisor y sus últimos 60 mensajes.
- `mensaje`: procesa una instrucción, valida los datos y guarda el turno mediante `guardar_turno_chat`.
- `confirmar`: rechaza expresamente la confirmación; el prototipo no emite ni solicita CAE.

## Límites comprobados

1. El borrador se almacena en `conversaciones.pending_factura`, un único campo JSON por conversación. No existe una colección de borradores independiente.
2. La interfaz recupera solo la última conversación abierta. Al iniciar otra conversación, los borradores anteriores no tienen una pantalla de consulta y selección.
3. No se encontró una acción de agenda de clientes ni una tabla de clientes en el contrato de la función revisada. No se debe simular una agenda persistente en el navegador.
4. El historial `listar_facturas` consulta `facturas_emitidas`; no incluye borradores conversacionales.
5. `guardar_turno_chat` recibe `p_interaction_id: null` en el flujo web revisado. Por tanto, no ofrece deduplicación durable de mensajes por interacción.
6. La interfaz puede mostrar un error de red aunque el servidor haya terminado de procesar una solicitud. Sin una clave de idempotencia validada y persistida por el backend, reintentar automáticamente sería inseguro.

## Próxima implementación recomendada

### Fase A: recuperar borradores existentes sin alterar el esquema

- Agregar una acción autenticada para listar conversaciones web del emisor que tengan `pending_factura` no nulo.
- Agregar recuperación de una conversación por identificador, siempre validando propietario, emisor, canal y usuario web.
- Mostrar una sección “Borradores” separada del historial de comprobantes.
- Permitir abrir y continuar un borrador existente sin confundirlo con un comprobante emitido.
- No permitir que un borrador se muestre como autorizado, numerado o con CAE.

### Fase B: agenda de clientes

Antes de crear la agenda persistente, definir tabla, claves de propiedad, RLS, índices y validaciones. La agenda debe pertenecer al emisor y no al navegador. Evitar almacenar CUIT/DNI innecesarios y validar los datos en servidor.

### Fase C: idempotencia y seguridad de emisión

La idempotencia durable, el registro de operaciones, el bloqueo de secuencias y la reconciliación con ARCA requieren el diseño de base de datos ya documentado en la auditoría. La emisión debe continuar bloqueada hasta completar pruebas de concurrencia y recuperación.

### Fase D: idempotencia de mensajes web

Se preparó en la rama una migración propuesta y una integración de Edge Function para reservar cada interacción, deduplicar reintentos, persistir la respuesta con los mensajes y recuperar solicitudes tras un timeout. Ver `docs/IDEMPOTENCIA_CHAT.md`.

**No está activa:** la migración no se ejecutó y la Edge Function no se desplegó. Se requieren pruebas de concurrencia, leases, permisos y recuperación en una rama Supabase de desarrollo antes de cualquier despliegue.

## Restricciones operativas

- Este documento y el código de esta rama no modifican el proyecto Supabase desplegado ni el sitio publicado en Netlify.
- No ejecutar migraciones ni SQL automáticamente.
- No habilitar `FACTURAPP_EMISSION_ENABLED`.
- No usar producción de ARCA ni emitir comprobantes reales durante el prototipo.

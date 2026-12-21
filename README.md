# Facturapp — prototipo de asistencia para facturación

Frontend React + Vite para ayudar a monotributistas, profesionales independientes y pequeños comercios a preparar borradores de comprobantes y comprender sus datos fiscales desde el celular.

## Alcance funcional

- Inicio de sesión con Supabase Auth y selección del emisor autorizado.
- Asistente conversacional para preparar borradores y señalar datos faltantes.
- Recuperación de conversaciones y borradores web.
- Historial de comprobantes registrados, separado de los borradores.
- Agenda de clientes por emisor: alta, edición, búsqueda y eliminación. Los datos fiscales se cargan manualmente; el CUIT se valida localmente por formato y módulo 11.
- **No emite comprobantes, no solicita CAE ni genera comprobantes fiscales válidos.**
- La vista previa es un borrador de trabajo, no acredita una operación fiscal.

## Configuración local

1. Instalar Node.js 20.19+ (LTS).
2. Copiar `.env.example` a `.env.local`.
3. Completar `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`. Nunca usar `service_role` ni claves secretas en el frontend.
4. Ejecutar `npm install` y `npm run dev`.
5. Validar con `npm test` y `npm run build`.

## Estado remoto verificado (21/12/2026)

- Supabase registra como aplicadas las migraciones `20261218170637_chat_interactions_idempotency` y `20261218211726_agenda_clientes`.
- La tabla `chat_interactions` y sus tres RPC están presentes. `chat-api` v43 está ACTIVE y utiliza la idempotencia durable de turnos.
- La tabla `clientes` existe con RLS y políticas por titularidad del emisor. La auditoría detectó permisos excesivos de `TRUNCATE`, `REFERENCES` y `TRIGGER`; las correcciones están versionadas en `20261221142849` y `20261221142850`, pero todavía no se aplicaron.
- `emitir-factura` v45 figura ACTIVE, pero está bloqueada por una condición fija que responde HTTP 423 antes de consultar emisores o servicios ARCA. No existe una variable de entorno que pueda habilitarla. No quitar ese bloqueo.
- `verificar-pendientes` v13 está ACTIVE y el cron se ejecuta cada 10 minutos. Al momento de la auditoría no hay comprobantes en estado `pendiente_verificacion`.
- La protección de Supabase Auth contra contraseñas filtradas está deshabilitada. La extensión `pg_net` está en `public`; no moverla sin revisar sus dependencias con `pg_cron`.

## Migraciones y reproducibilidad

Los archivos `20261218170637` y `20261218211726` reflejan versiones ya aplicadas. Las migraciones correctivas `20261221142849` y `20261221142850` están pendientes y no fueron ejecutadas en el proyecto remoto.

El repositorio todavía no contiene el historial completo de migraciones anteriores del proyecto Supabase. **No usar este directorio como reconstrucción integral de una base vacía ni ejecutar `db reset`** hasta recuperar y verificar el historial faltante.

## Estado de ramas y despliegues

- PR #3 (agenda) y PR #4 (facturar desde agenda) permanecen abiertos en Draft.
- La nueva normalización de Factura C y la validación estricta de CUIT del backend están en la rama de trabajo; todavía no están desplegadas en `chat-api`.
- No se fusionó ningún PR ni se publicó el frontend a producción durante esta auditoría.
- No se aplicaron migraciones correctivas ni se desplegaron Edge Functions durante esta auditoría.
- `src/lib/comprobantePdf.ts` no se modifica.

## Próximos pasos

1. Confirmar que el Deploy Preview corresponde al último commit y probar la agenda con una cuenta de prueba.
2. Revisar y aplicar las dos migraciones correctivas solo después de una validación controlada.
3. Probar la nueva regla de Factura C en un entorno de backend aislado antes de desplegar cualquier versión.
4. Habilitar la protección de contraseñas filtradas desde Supabase Auth.
5. Revisar la ubicación de `pg_net` sin interrumpir el cron.

La emisión ante ARCA permanece bloqueada. No retirar el bloqueo hard-coded de `emitir-factura`.

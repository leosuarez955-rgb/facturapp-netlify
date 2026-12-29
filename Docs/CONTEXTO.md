# CONTEXTO — Facturapp

Documento vivo. Cualquier herramienta que trabaje en este proyecto debe leerlo al empezar y actualizarlo al terminar si cambió algo. Lo que está marcado como **Por verificar** no está confirmado.

Última actualización: 2026-12-28

## 1. Qué es

Sistema de facturación electrónica integrado con ARCA. Hoy el canal es el sistema web. WhatsApp y Lovable ya no se usan.

## 2. Stack actual

- Hosting del frontend: Netlify. Sitio `factur4pp`, plan de equipo de desarrollo. Deploy Previews activados por PR.
- Backend: Supabase (Edge Functions y Postgres).
- Repositorio frontend: GitHub, `leosuarez955-rgb/facturapp-netlify`, público.
- Repositorio backend: GitHub, `leosuarez955-rgb/facturapp-api`, privado.
- CI: GitHub Actions. La PR #19 informa cuatro controles en verde; el estado combinado consultado para su último commit no devolvió checks.

## 3. Ramas y PRs

- `main`: producción. No tocar directamente. No fusionar PRs sin revisión.
- `feat/mobile-bottom-navigation`: rama base de la PR #19. La PR #18 usa esta rama como origen y generó un Deploy Preview el 2026-12-28 a las 11:12 (hora argentina).
- `fix/auth-session-loading-timeout`: rama de origen de la PR #19 («Fix auth startup loading timeout»). Corrige un loading infinito al iniciar sesión. Modifica únicamente `src/App.tsx`.
- PR #19: abierta, en borrador y sin fusionar. Origen `fix/auth-session-loading-timeout`; destino `feat/mobile-bottom-navigation`. Tiene dos commits.
- En la consulta de los cinco deploys más recientes de Netlify no apareció un Deploy Preview de la PR #19. La causa continúa sin confirmar.

### Hipótesis abierta sobre la PR #19

No está demostrado que el nombre de la rama destino sea la causa. El nombre exacto `feat/mobile-bottom-navigation` existe en GitHub y la PR #18 generó un Deploy Preview. Esto no prueba por sí solo la configuración de Branch deploys ni explica por qué no se generó el preview de la #19. Revisar eventos/builds de Netlify para el commit de la PR #19 y la configuración de Deploy Previews; no cambiar la rama destino ni fusionar para probar.

## 4. Estado del backend y de la emisión

- **Emisión fiscal deshabilitada:** confirmado en el código desplegado de `emitir-factura`. La función devuelve HTTP 423 de forma incondicional; el comentario indica que ninguna variable de entorno puede habilitar la emisión en este prototipo.
- Migraciones registradas: 28 en el proyecto Supabase de producción y 9 en `facturapp-staging`, según el historial consultado el 2026-12-28.
- **Por verificar:** si el esquema completo es reproducible desde SQL versionado. El historial de migraciones no lo demuestra. En el repositorio backend consultado no se encontró `supabase/migrations`; la raíz visible contiene el README. Se mantiene pendiente recuperar/versionar el SQL completo.
- Pendiente: `pg_dump` del esquema de producción versionado en el repo.
- Pendiente: hardening de permisos y RLS. Propuesto, no aplicado como conjunto completo.
- Pendiente: idempotencia durable de emisión (clave única por solicitud con restricción UNIQUE).
- Pendiente: caché del token WSAA con fecha de vencimiento.
- Pendiente: registro de cada llamada a ARCA con su respuesta completa.
- **Confirmado:** los Deploy Previews de las ramas `feat/mobile-bottom-navigation` y `fix/auth-session-loading-timeout` están preparados para usar `facturapp-staging`. En esas ramas, `src/lib/supabase.ts` selecciona las variables `VITE_SUPABASE_PREVIEW_URL` y `VITE_SUPABASE_PREVIEW_ANON_KEY` para hosts que no sean el host exacto de producción; `runtimeConfig.ts` valida que la URL corresponda al proyecto de staging y falla de forma cerrada si no coincide. Las variables de preview consultadas apuntan a staging. El host de producción usa las variables de producción. Esta verificación corresponde al código de esas ramas; no generalizarla a ramas antiguas que no incluyan ese selector.

## 5. Restricciones (no negociables)

- No tocar `main`.
- No fusionar PRs ni desplegar a producción sin autorización explícita.
- No habilitar la emisión fiscal real hasta cumplir el criterio de «listo para producción» (ver sección 7).
- Probar la integración con ARCA solo en homologación.
- Certificados y secretos nunca en el repo, en chats ni en variables visibles en previews. Guardarlos cifrados (Supabase Vault o equivalente).
- Ninguna herramienta debe pedir ni pegar valores secretos en conversaciones.

## 6. Decisiones tomadas

- Netlify como hosting del frontend y previews por PR.
- Supabase como backend (Edge Functions y Postgres).
- Ramas por feature con PR y CI antes de fusionar.
- La validación de datos fiscales (CUIT, IVA, importes, tipo de comprobante) se hace en código, no con IA. La IA, si se usa, solo propone; el usuario confirma antes de emitir.
- Un contador revisa el flujo fiscal antes de habilitar la emisión real.

## 7. Criterio de «listo para producción» (borrador, a definir)

- N emisiones exitosas en homologación de ARCA (N por definir).
- Cero duplicados en pruebas de reintento.
- Permisos y RLS verificados en desarrollo.
- Revisión fiscal por contador.

## 8. Próximos pasos sugeridos

1. Resolver por qué la PR #19 no genera preview, revisando eventos y configuración de Netlify sin cambiar la rama destino.
2. Recuperar y versionar el SQL completo de migraciones; demostrar una reconstrucción reproducible antes de considerar cerrado ese punto.
3. Hacer `pg_dump` del esquema y versionarlo.
4. Diseñar y probar la idempotencia durable de la emisión, sin habilitarla.
5. Aplicar hardening de RLS en desarrollo, probar y luego planificar su paso a producción.

## 9. Registro de cambios de este documento

- 2026-12-28: creación inicial a partir de la auditoría y de la revisión de Netlify y GitHub.
- 2026-12-28: verifiqué PR #19 y su rama destino; confirmé el bloqueo HTTP 423 de `emitir-factura`, los historiales de migraciones (28 producción / 9 staging) y la selección de Supabase staging en las ramas de preview revisadas. Dejé sin resolver la causa del preview ausente y la reproducibilidad completa del esquema. Corregí la extensión del archivo a `.md`.

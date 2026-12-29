CONTEXTO — Facturapp

Documento vivo. Cualquier herramienta que trabaje en este proyecto debe leerlo al empezar y actualizarlo al terminar si cambió algo. Lo que está marcado como Por verificar no está confirmado.

Última actualización: 2026-12-29

1. Qué es

Sistema de facturación electrónica integrado con ARCA. Hoy el canal es el sistema web. WhatsApp y Lovable ya no se usan.

2. Stack actual

• Hosting del frontend: Netlify. Sitio factur4pp, plan de equipo de desarrollo. Deploy previews activados por PR.
• Backend: Supabase (Edge Functions y Postgres).
• Repositorio: GitHub, leosuarez955-rgb/facturapp-netlify, público.
• CI: GitHub Actions (cuatro controles, en verde en la PR #19).

3. Ramas y PRs

• main: producción. No tocar directamente. No fusionar PRs sin revisión.
• feat/mobile-bottom-navigation: rama base de la PR #18 ("Add fixed mobile bottom navigation"). Habilitada como branch deploy en Netlify.
• fix/auth-session-loading-timeout: rama de la PR #19 ("Fix auth startup loading timeout"). Corrige un loading infinito al iniciar sesión. Modifica src/App.tsx.
• La PR #18 generó deploy preview el 2026-12-28.
• La PR #19, abierta contra feat/mobile-bottom-navigation, no generó deploy preview pese a reabrirla y a un push de retrigger. Causa no confirmada.

Hipótesis abierta sobre la PR #19

Netlify recibe eventos del repo, pero no creó deploy para la #19. La hipótesis principal es que Netlify no reconoce feat/mobile-bottom-navigation como branch deploy con ese nombre exacto. Verificar en Netlify → Project configuration → Build & deploy → Branches and deploy contexts. Alternativa: abrir una PR en borrador desde fix/auth-session-loading-timeout hacia main, sin fusionar.

4. Estado del backend y de la emisión

• Emisión fiscal deshabilitada. emitir-factura responde HTTP 423 (bloqueada). Hoy solo se generan borradores.
• Migraciones: 28 registradas en Supabase. Solo se recuperaron 2 SQL originales. Por verificar si el esquema es reproducible.
• Pendiente: pg_dump del esquema de producción versionado en el repo.
• Pendiente: hardening de permisos y RLS. Propuesto, no aplicado.
• Pendiente: idempotencia de emisión (clave única por solicitud con restricción UNIQUE).
• Pendiente: caché del token WSAA con fecha de vencimiento.
• Pendiente: registro de cada llamada a ARCA con su respuesta completa.
• Por verificar: a qué proyecto de Supabase apuntan las variables de los deploy previews de Netlify. Si apuntan a producción, cualquier prueba toca datos reales.

5. Restricciones (no negociables)

• No tocar main.
• No fusionar PRs ni desplegar a producción sin autorización explícita.
• No habilitar la emisión fiscal real hasta cumplir el criterio de "listo para producción" (ver sección 7).
• Probar la integración con ARCA solo en homologación.
• Certificados y secretos nunca en el repo, en chats ni en variables visibles en previews. Guardarlos cifrados (Supabase Vault o equivalente).
• Ninguna herramienta debe pedir ni pegar valores secretos en conversaciones.

6. Decisiones tomadas

• Netlify como hosting del frontend y previews por PR.
• Supabase como backend (Edge Functions y Postgres).
• Ramas por feature con PR y CI antes de fusionar.
• La validación de datos fiscales (CUIT, IVA, importes, tipo de comprobante) se hace en código, no con IA. La IA, si se usa, solo propone; el usuario confirma antes de emitir.
• Un contador revisa el flujo fiscal antes de habilitar la emisión real.

7. Criterio de "listo para producción" (borrador, a definir)

• N emisiones exitosas en homologación de ARCA (N por definir).
• Cero duplicados en pruebas de reintento.
• Permisos y RLS verificados en desarrollo.
• Revisión fiscal por contador.

8. Próximos pasos sugeridos

1. Resolver por qué la PR #19 no genera preview.
2. Confirmar qué base de datos usan los previews y separar entornos.
3. Hacer pg_dump del esquema y versionarlo.
4. Diseñar la idempotencia de la emisión.
5. Aplicar hardening de RLS en desarrollo, probar y luego pasar a producción.

9. Registro de cambios de este documento

• 2026-12-29: creación inicial a partir de la auditoría y de la revisión de Netlify y GitHub.

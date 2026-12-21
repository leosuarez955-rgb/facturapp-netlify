# Aislamiento de backend en Netlify Deploy Previews

## Riesgo corregido

Antes, el frontend podía usar variables globales de producción en un Deploy Preview. Aunque el guard de runtime bloqueaba el proyecto de producción en hosts no productivos, la configuración de variables debía separar los entornos sin tocar los valores productivos.

## Comportamiento

- El hostname exacto `factur4pp.netlify.app` lee únicamente `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`.
- Cualquier otro hostname lee únicamente `VITE_SUPABASE_PREVIEW_URL` y `VITE_SUPABASE_PREVIEW_ANON_KEY`.
- Las variables PREVIEW deben existir solo en el contexto Netlify **Deploy Preview**.
- No hay fallback entre los dos pares de variables.
- `resolveBackendConfig` rechaza el proyecto Supabase de producción en cualquier hostname distinto del dominio exacto de producción.
- Si faltan variables de preview, la URL efectiva es `https://configuration-required.invalid`, `CHAT_API_URL` queda vacío y las solicitudes se bloquean antes de enviar datos.
- La URL de `chat-api` se deriva del proyecto Supabase validado; no existe un endpoint de producción hardcodeado.
- La service-role key nunca debe configurarse en variables `VITE_*` ni en el frontend.

## Variables de Netlify

**Production context (ya existentes; no modificar):**
- `VITE_SUPABASE_URL=https://vjotksbiyfeuwgntxsww.supabase.co`
- `VITE_SUPABASE_ANON_KEY`: clave pública del proyecto de producción.

**Deploy Preview context (variables nuevas y separadas):**
- `VITE_SUPABASE_PREVIEW_URL=https://mqnsrtbqdeglikzkujho.supabase.co`
- `VITE_SUPABASE_PREVIEW_ANON_KEY`: clave pública del proyecto Supabase staging.

Las variables PREVIEW se consumen durante el build, por eso su scope de Netlify debe incluir **Builds**. No deben tener contexto Production ni All.

## Estado del staging

El proyecto Supabase staging tiene el esquema base parcial, pero aún no cuenta con Edge Functions, secretos ni validación completa de contratos. Configurar estas variables no significa que el preview esté listo para iniciar sesión o ejecutar operaciones.

El preview anterior a este aislamiento debe seguir considerándose inseguro y no debe usarse con datos reales.

## Límites

Esta configuración no cambia las variables productivas, no modifica `main`, no fusiona PRs, no despliega producción y no activa emisión ARCA.

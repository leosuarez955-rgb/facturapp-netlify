# Aislamiento de backend en Netlify Deploy Previews

## Riesgo corregido

Antes, el frontend podía reutilizar variables globales de producción en un Deploy Preview. El aislamiento ahora se aplica también en runtime: cada hostname selecciona un único par de variables y no existe fallback entre proyectos.

## Comportamiento

- El hostname exacto `factur4pp.netlify.app` lee únicamente `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`.
- Cualquier otro hostname lee únicamente `VITE_SUPABASE_PREVIEW_URL` y `VITE_SUPABASE_PREVIEW_ANON_KEY`.
- No hay fallback entre los dos pares de variables.
- `resolveBackendConfig` rechaza el proyecto Supabase de producción en cualquier hostname distinto del dominio exacto de producción.
- Si faltan variables de preview, la URL efectiva es `https://configuration-required.invalid`, `CHAT_API_URL` queda vacío y las solicitudes se bloquean antes de enviar datos.
- La URL de `chat-api` se deriva del proyecto Supabase validado; no existe un endpoint de producción hardcodeado.
- La service-role key nunca debe configurarse en variables `VITE_*` ni en el frontend.

## Variables de Netlify

**Production context (ya existentes; no modificar):**
- `VITE_SUPABASE_URL`: URL del proyecto Supabase de producción.
- `VITE_SUPABASE_ANON_KEY`: clave pública del proyecto de producción.

**Variables PREVIEW (valores de staging):**
- `VITE_SUPABASE_PREVIEW_URL=https://mqnsrtbqdeglikzkujho.supabase.co`
- `VITE_SUPABASE_PREVIEW_ANON_KEY`: clave pública del proyecto Supabase staging.

**Configuración efectiva verificada:** por la limitación del plan, las variables PREVIEW se encuentran en contexto `All` y con scopes generales. Esto no equivale a aislarlas por contexto en Netlify. La separación entre producción y preview depende del selector estricto por hostname del código; producción no lee las variables PREVIEW y los previews no leen las variables productivas. No almacenar secretos en estas variables públicas.

Las variables `VITE_*` se incorporan durante el build, por lo que el scope debe permitir **Builds**.

## Deploy Previews y ramas

- El proyecto Netlify es `factur4pp`.
- La PR #13 tiene como rama destino `feat/facturar-desde-agenda-rebased`.
- Para que Netlify construya Deploy Previews de PRs dirigidas a esa rama, esa rama debe estar habilitada en la configuración de Branch Deploys del proyecto.
- Habilitar Branch Deploys no reemplaza la validación del preview ni demuestra que el backend staging esté listo.

## Estado del staging

El proyecto Supabase staging tiene el esquema base parcial, pero aún no cuenta con Edge Functions ni secretos desplegados y validados. Configurar estas variables no significa que el preview esté listo para iniciar sesión o ejecutar operaciones.

El preview anterior a este aislamiento debe seguir considerándose inseguro y no debe usarse con datos reales. Solo probar cuando el deploy corresponda al commit de la PR #13 y se haya comprobado que utiliza exclusivamente staging.

## Límites

Esta configuración no cambia las variables productivas, no modifica `main`, no fusiona PRs, no despliega producción y no activa emisión ARCA.

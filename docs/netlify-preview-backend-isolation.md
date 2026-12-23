# Aislamiento de backend en Netlify Deploy Previews

## Riesgo corregido

El frontend selecciona el backend en runtime según el hostname. No existe fallback entre las credenciales productivas y las de staging.

## Comportamiento

- El hostname exacto `factur4pp.netlify.app` lee únicamente `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`.
- Los demás hostnames leen únicamente `VITE_SUPABASE_PREVIEW_URL` y `VITE_SUPABASE_PREVIEW_ANON_KEY`.
- `resolveBackendConfig` rechaza el proyecto Supabase de producción en cualquier hostname distinto del dominio exacto de producción.
- Si faltan variables de preview, la URL efectiva es `https://configuration-required.invalid`, `CHAT_API_URL` queda vacío y las solicitudes se bloquean antes de enviar datos.
- La URL de `chat-api` se deriva del proyecto Supabase validado; no hay un endpoint de producción hardcodeado en el cliente.
- La service-role key nunca debe configurarse en variables `VITE_*` ni incluirse en el frontend.
- CORS acepta el dominio productivo exacto y los aliases canónicos `deploy-preview-<número>--factur4pp.netlify.app`.

## Variables de Netlify

**Production context (no modificar):**
- `VITE_SUPABASE_URL`: URL del proyecto Supabase de producción.
- `VITE_SUPABASE_ANON_KEY`: clave pública del proyecto de producción.

**Preview (valores de staging):**
- `VITE_SUPABASE_PREVIEW_URL=https://mqnsrtbqdeglikzkujho.supabase.co`
- `VITE_SUPABASE_PREVIEW_ANON_KEY`: clave pública del proyecto Supabase staging.

Por la limitación del plan, las variables PREVIEW pueden estar configuradas en contexto `All`. La separación depende del selector estricto por hostname del código: producción no lee las variables PREVIEW y los previews no leen las variables productivas. Son claves públicas; nunca colocar secretos en ellas. Las variables `VITE_*` se incorporan durante el build y deben tener scope de Builds.

## Estado y validación del staging

- El proyecto Supabase staging es `mqnsrtbqdeglikzkujho`.
- `chat-api` fue desplegada en staging con JWT obligatorio (versión 2 según la verificación previa).
- Esto no acredita que todo el esquema de base de datos esté sincronizado con esta rama ni que el Deploy Preview esté funcional.
- La migración de agenda compartida del frontend debe mantenerse sincronizada con la migración equivalente del repositorio backend.
- Antes de usar el preview, verificar el deploy correspondiente a esta PR, confirmar que apunta exclusivamente a staging y completar pruebas funcionales con datos sintéticos.

## Pruebas funcionales pendientes

1. Iniciar sesión en el Deploy Preview y comprobar que no se conecta a producción.
2. Crear dos emisores en una misma cuenta y confirmar que ambos ven la misma agenda.
3. Crear un segundo usuario y confirmar que no puede ver, modificar ni eliminar los clientes del primero.
4. Cerrar sesión y volver a ingresar para comprobar persistencia.
5. Verificar que conversaciones, borradores e historial sigan separados por emisor.

No usar datos fiscales reales en estas pruebas.

## Límites

Esta configuración no cambia variables productivas, no modifica `main`, no fusiona PRs, no despliega producción, no aplica migraciones remotas y no activa emisión ARCA.

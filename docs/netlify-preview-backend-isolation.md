# Aislamiento de backend en Netlify Deploy Previews

## Riesgo corregido

Antes, `src/lib/supabase.ts` usaba la URL del proyecto de producción como fallback cuando faltaba `VITE_SUPABASE_URL`, y `src/lib/chat.ts` fijaba directamente la URL de la Edge Function `chat-api` de producción. Un Deploy Preview podía terminar apuntando al backend compartido aunque no tuviera una configuración de preview explícita.

## Comportamiento nuevo

`src/lib/runtimeConfig.ts` aplica estas reglas antes de crear el cliente Supabase:

- El proyecto de producción `vjotksbiyfeuwgntxsww` solo se acepta desde el hostname exacto `factur4pp.netlify.app`.
- Cualquier otro hostname (Deploy Preview, localhost u otro dominio) rechaza ese proyecto de producción.
- Un preview solo queda habilitado si recibe URL y anon key de un proyecto Supabase distinto.
- Si falta configuración, la URL efectiva se reemplaza por `https://configuration-required.invalid`, `CHAT_API_URL` queda vacío y la interfaz muestra un bloqueo explícito.
- La URL de `chat-api` se deriva del mismo proyecto Supabase validado; ya no existe un endpoint de producción hardcodeado en `chat.ts`.
- El guard de `post()` impide enviar mensajes si la configuración no está validada.

La función pura `resolveBackendConfig` tiene pruebas para producción exacta, preview con credenciales de producción, preview con proyecto aislado, ausencia de configuración, localhost y URLs/keys inválidas.

## Configuración necesaria en Netlify

**Production context**
- `VITE_SUPABASE_URL=https://vjotksbiyfeuwgntxsww.supabase.co`
- `VITE_SUPABASE_ANON_KEY`: anon key del proyecto de producción.

**Deploy Preview context**
- `VITE_SUPABASE_URL`: URL de un proyecto Supabase separado, de pruebas.
- `VITE_SUPABASE_ANON_KEY`: anon key de ese proyecto separado.
- Desplegar allí las Edge Functions y migraciones necesarias usando datos ficticios.

No configurar la service-role key en variables `VITE_*` ni en el frontend. No copiar la URL/anon key de producción al contexto Deploy Preview.

Si el contexto Deploy Preview hereda por error las variables de producción, el código bloquea el backend en runtime; el preview mostrará el aviso y no podrá iniciar sesión ni leer/escribir datos.

## Límites

- Esta corrección no cambia variables de Netlify ni crea un proyecto Supabase de staging.
- El preview publicado antes de esta corrección debe considerarse potencialmente conectado a producción y no debe usarse con datos reales.
- La producción actual no se modifica hasta una futura integración y despliegue coordinado.

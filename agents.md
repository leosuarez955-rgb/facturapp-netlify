# Instrucciones para agentes

## Proyecto
Facturapp: aplicación web/móvil conversacional de facturación electrónica argentina integrada con ARCA (WSAA/WSFEv1, RG 5616).
Frontend en React + Vite + TypeScript desplegado en Netlify. Backend en Supabase (PostgreSQL, Vault y Edge Functions).

## Estructura clave
- `src/App.tsx`: Pantalla de login, selector de emisor, chat de emisión y tarjeta de comprobante (`DraftCard`).
- `src/lib/chat.ts`: Cliente de la Edge Function `chat-api` (`listarEmisores`, `enviarMensaje`, `confirmarFactura`, tipos).
- `src/lib/supabase.ts`: Inicialización de Supabase Auth con variables `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`.
- `src/lib/comprobantePdf.ts`: Generador de comprobante A4 imprimible con código QR oficial de ARCA en Base64.
- `src/styles.css`: Hoja de estilos principal (estética bancaria clara, mobile-first).

## Comandos
- Instalar: `npm install` (usar `npm ci` si existe `package-lock.json`)
- Desarrollo: `npm run dev`
- Build: `npm run build` (incluye chequeo de tipos con `tsc`)

## Reglas
- Antes de abrir un PR, ejecutar `npm run build` (y `npm run test` si está configurado) y reportar cualquier error.
- Mantener la estética bancaria clara de `src/styles.css` y el diseño responsivo mobile-first (no volver a temas oscuros ni neón).
- No modificar la lógica fiscal ni el formato del payload QR de ARCA en `src/lib/comprobantePdf.ts` sin aprobación explícita.
- No agregar secretos, claves, certificados PEM ni tokens al repositorio.
- No modificar migraciones de base de datos existentes; crear nuevas si hace falta.
- Describir en el PR cualquier cambio que requiera actualizar o redesplegar Edge Functions en Supabase (`chat-api`, `emitir-factura`).

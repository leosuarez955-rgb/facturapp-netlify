import "jsr:@supabase/functions-js/edge-runtime.d.ts";

// WhatsApp quedó fuera del alcance de Facturapp.
// Se conserva el endpoint para responder de forma explícita sin procesar
// mensajes, consultar Gemini ni emitir comprobantes desde este canal.
Deno.serve((_req: Request) => {
  return new Response(
    JSON.stringify({
      error: "whatsapp_integration_disabled",
      message: "La integración de WhatsApp está desactivada. Usá Facturapp desde la web."
    }),
    {
      status: 410,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store"
      }
    }
  );
});

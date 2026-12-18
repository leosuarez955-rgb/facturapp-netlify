import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { XMLParser } from "npm:fast-xml-parser@4.5.0";
import { createClient } from "npm:@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const WSFE_URL: Record<string, string> = {
  homologacion: "https://wswhomo.afip.gov.ar/wsfev1/service.asmx",
  produccion: "https://servicios1.afip.gov.ar/wsfev1/service.asmx",
};
const ENTORNO = Deno.env.get("ARCA_ENTORNO") || "homologacion";
const WSFE_TIMEOUT_MS = 25_000;
const MAX_INTENTOS = 30;

const CBTE_TIPO: Record<string, Record<string, number>> = {
  factura: { A: 1, B: 6, C: 11 },
  nota_debito: { A: 2, B: 7, C: 12 },
  nota_credito: { A: 3, B: 8, C: 13 },
};

const parser = new XMLParser({ ignoreAttributes: false, removeNSPrefix: true, parseTagValue: false });

type LogLevel = "debug" | "info" | "warn" | "error";
function log(level: LogLevel, message: string, context: Record<string, unknown> = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    function: "verificar-pendientes",
    message,
    ...context,
  };
  const line = JSON.stringify(entry);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

function escapeXml(unsafe: unknown): string {
  return String(unsafe ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function fechaIsoArgentina(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function parseAfipDate(raw: unknown): string | null {
  const s = String(raw ?? "").trim();
  if (/^\d{8}$/.test(s)) {
    return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  }
  return null;
}

async function fetchConTimeout(url: string, options: RequestInit, timeoutMs = WSFE_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function obtenerToken(emisorId: string) {
  const resp = await fetch(
    `${SUPABASE_URL}/functions/v1/wsaa-token?emisor_id=${encodeURIComponent(emisorId)}&service=wsfe`,
    { headers: { Authorization: `Bearer ${SERVICE_ROLE_KEY}` } }
  );
  if (!resp.ok) throw new Error("No se pudo obtener el token WSAA");
  return resp.json();
}

async function consultarComprobante(auth: any, cuit: string, ptoVta: number, cbteTipo: number, cbteNro: number) {
  const soap = `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ar="http://ar.gov.afip.dif.FEV1/">
  <soap:Body>
    <ar:FECompConsultar>
      <ar:Auth><ar:Token>${escapeXml(auth.token)}</ar:Token><ar:Sign>${escapeXml(auth.sign)}</ar:Sign><ar:Cuit>${escapeXml(cuit)}</ar:Cuit></ar:Auth>
      <ar:FeCompConsReq>
        <ar:CbteTipo>${Number(cbteTipo)}</ar:CbteTipo>
        <ar:CbteNro>${Number(cbteNro)}</ar:CbteNro>
        <ar:PtoVta>${Number(ptoVta)}</ar:PtoVta>
      </ar:FeCompConsReq>
    </ar:FECompConsultar>
  </soap:Body>
</soap:Envelope>`;

  const resp = await fetchConTimeout(WSFE_URL[ENTORNO], {
    method: "POST",
    headers: {
      "Content-Type": "text/xml; charset=utf-8",
      SOAPAction: "http://ar.gov.afip.dif.FEV1/FECompConsultar",
    },
    body: soap,
  });
  const data = await resp.text();
  if (!resp.ok) {
    throw new Error(`FECompConsultar devolvió HTTP ${resp.status}; resultado indeterminado`);
  }
  const parsed = parser.parse(data);

  const fault = parsed.Envelope?.Body?.Fault;
  if (fault) {
    throw new Error("FECompConsultar devolvió SOAP Fault; resultado indeterminado");
  }

  const result = parsed.Envelope?.Body?.FECompConsultarResponse?.FECompConsultarResult;
  const resultGet = result?.ResultGet;
  if (!resultGet || !resultGet.CodAutorizacion) {
    throw new Error("FECompConsultar no devolvió un CAE verificable; resultado indeterminado");
  }

  return {
    encontrado: true,
    cae: String(resultGet.CodAutorizacion),
    caeFchVto: resultGet.FchVto ? String(resultGet.FchVto) : null,
    cbteFch: parseAfipDate(resultGet.CbteFch),
  };
}

async function verificarSecretoCron(req: Request): Promise<boolean> {
  const recibido = req.headers.get("x-cron-secret");
  if (!recibido) return false;
  const { data, error } = await supabase.rpc("read_secret", { secret_ref: "cron_verificar_pendientes_secret" });
  if (error || !data) {
    log("error", "No se pudo leer el secreto del cron desde Vault", { error: error?.message });
    return false;
  }
  return recibido === data;
}

Deno.serve(async (req: Request) => {
  if (!(await verificarSecretoCron(req))) {
    return new Response("forbidden", { status: 403 });
  }

  const { data: pendientes, error } = await supabase
    .from("facturas_emitidas")
    .select("id, emisor_id, tipo_operacion, tipo_comprobante, punto_venta, numero_comprobante, intentos_verificacion, emisores(cuit)")
    .eq("estado", "pendiente_verificacion")
    .lt("intentos_verificacion", MAX_INTENTOS)
    .or("ultima_verificacion.is.null,ultima_verificacion.lt." + new Date(Date.now() - 9 * 60 * 1000).toISOString());

  if (error) {
    log("error", "Error buscando comprobantes pendientes", { error: error.message });
    return new Response(JSON.stringify({ error: error.message }), { status: 500 });
  }

  const resultados: any[] = [];

  for (const factura of pendientes || []) {
    const cbteTipo = CBTE_TIPO[factura.tipo_operacion || "factura"][factura.tipo_comprobante];
    const cuit = (factura as any).emisores?.cuit;
    try {
      const auth = await obtenerToken(factura.emisor_id);
      const consulta = await consultarComprobante(auth, cuit, factura.punto_venta, cbteTipo, factura.numero_comprobante);

      if (consulta.encontrado) {
        await supabase.from("facturas_emitidas").update({
          estado: "emitida",
          cae: consulta.cae,
          cae_vencimiento: consulta.caeFchVto,
          fecha_emision: consulta.cbteFch || fechaIsoArgentina(),
          ultima_verificacion: new Date().toISOString(),
        }).eq("id", factura.id);
        resultados.push({ id: factura.id, resultado: "recuperado_emitida" });
      } else {
        throw new Error("ARCA no confirmó de forma explícita el estado del comprobante");
      }
    } catch (err) {
      log("warn", "Verificación diferida falló de nuevo", {
        factura_id: factura.id, error: (err as Error).message,
      });
      await supabase.from("facturas_emitidas").update({
        ultima_verificacion: new Date().toISOString(),
        intentos_verificacion: factura.intentos_verificacion + 1,
      }).eq("id", factura.id);
      resultados.push({ id: factura.id, resultado: "sigue_pendiente" });
    }
  }

  return new Response(JSON.stringify({ procesados: resultados.length, resultados }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
});

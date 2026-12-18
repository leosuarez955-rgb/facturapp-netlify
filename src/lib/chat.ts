import { supabase } from "./supabase";

export const CHAT_API_URL = "https://vjotksbiyfeuwgntxsww.supabase.co/functions/v1/chat-api";

export type Emisor = {
  id: string;
  cuit?: string | null;
  razon_social?: string | null;
  condicion_iva?: string | null;
  punto_venta?: number | string | null;
  activo?: boolean;
};

export type ResultadoChat = {
  accion?: string;
  tipo_operacion?: string | null;
  mensaje_para_usuario?: string | null;
  concepto?: string | null;
  tipo_concepto?: "productos" | "servicios" | "productos_y_servicios" | null;
  tratamiento_iva?: "gravado" | "tasa_cero" | "exento" | "no_gravado" | null;
  fecha_emision?: string | null;
  fecha_servicio_desde?: string | null;
  fecha_servicio_hasta?: string | null;
  fecha_vencimiento_pago?: string | null;
  moneda?: "PES" | "USD" | "EUR" | "OTRA" | null;
  importe_neto?: number | null;
  alicuota_iva?: number | null;
  importe_iva?: number | null;
  importe_total?: number | null;
  tipo_comprobante?: string | null;
  receptor?: { cuit?: string | null; dni?: string | null; razon_social?: string | null; condicion_iva?: string | null } | null;
  campos_faltantes?: unknown;
  supuestos?: unknown;
  requiere_confirmacion?: boolean;
  resumen_confirmacion?: string | null;
};

export type FacturaEmitida = {
  id?: string;
  tipo_comprobante?: string;
  punto_venta?: number;
  numero_comprobante?: number;
  estado?: string;
  cae?: string | null;
  cae_vencimiento?: string | null;
  fecha_emision?: string | null;
};

export type RespuestaChat = {
  ok?: boolean;
  conversacion_id?: string;
  resultado?: ResultadoChat;
  estado?: string;
  operation_id?: string;
  factura?: FacturaEmitida | null;
  mensaje?: string;
  error?: string;
  aviso?: string;
  capacidades?: { borrador?: boolean; confirmacion?: boolean; emision?: boolean };
};

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

async function post(body: Record<string, unknown>, allowAccepted202 = false, allowRejected422 = false): Promise<Record<string, unknown>> {
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !session?.access_token) throw new Error("Tu sesión venció. Volvé a iniciar sesión.");
  let response: Response;
  try {
    response = await fetch(CHAT_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: (import.meta.env.VITE_SUPABASE_ANON_KEY as string) || "",
        Authorization: `Bearer ${session.access_token}`
      },
      body: JSON.stringify(body)
    });
  } catch {
    throw new Error(navigator.onLine
      ? "No pudimos conectar con el servicio. Puede que el dominio de Netlify aún no esté autorizado en Supabase."
      : "No hay conexión a internet.");
  }

  let payload: unknown;
  try { payload = await response.json(); } catch { payload = null; }
  const record = asRecord(payload);
  const statusOk = response.ok || (allowAccepted202 && response.status === 202) || (allowRejected422 && response.status === 422);
  if (!statusOk || !record || (typeof record.error === "string" && response.status !== 422)) {
    const message = record && typeof record.error === "string" ? record.error : "";
    if (response.status === 401) throw new Error("Tu sesión venció. Volvé a iniciar sesión.");
    if (response.status === 403) throw new Error(message || "El sitio no está autorizado para comunicarse con el servicio.");
    if (response.status === 429) throw new Error(message || "Llegaste al límite temporal. Esperá un minuto.");
    throw new Error(message || `El servicio respondió con un error (${response.status || "respuesta inválida"}).`);
  }
  return record;
}

export async function listarEmisores(): Promise<Emisor[]> {
  const data = await post({ action: "listar_emisores" });
  if (!Array.isArray(data.emisores)) throw new Error("El servicio devolvió una lista de emisores inesperada.");
  return data.emisores.filter((e): e is Emisor => {
    const r = asRecord(e);
    return Boolean(r && typeof r.id === "string" && r.id.length > 0);
  });
}

export async function enviarMensaje(emisorId: string, mensaje: string, conversacionId?: string): Promise<RespuestaChat> {
  const data = await post({
    action: "mensaje",
    emisor_id: emisorId,
    mensaje,
    ...(conversacionId ? { conversacion_id: conversacionId } : {})
  }) as RespuestaChat;

  // Un nuevo borrador tiene una nueva identidad de confirmación.
  if (data.resultado?.accion === "emitir_factura" && data.conversacion_id) {
    try {
      localStorage.removeItem(confirmationStorageKey(emisorId, data.conversacion_id));
    } catch {
      // La limpieza es auxiliar; la confirmación seguirá fallando de forma cerrada si no puede persistir su clave.
    }
  }
  return data;
}

function confirmationStorageKey(emisorId: string, conversacionId: string): string {
  return `facturapp:confirmacion:${emisorId}:${conversacionId}`;
}

function newIdempotencyKey(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export async function confirmarFactura(emisorId: string, conversacionId: string): Promise<RespuestaChat> {
  const storageKey = confirmationStorageKey(emisorId, conversacionId);
  let idempotencyKey = "";
  try {
    idempotencyKey = localStorage.getItem(storageKey) || "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idempotencyKey)) {
      idempotencyKey = newIdempotencyKey();
      localStorage.setItem(storageKey, idempotencyKey);
    }
  } catch {
    throw new Error("No se pudo guardar la clave segura de confirmación. Habilitá el almacenamiento del navegador y volvé a intentar.");
  }

  const data = await post({
    action: "confirmar",
    emisor_id: emisorId,
    conversacion_id: conversacionId,
    idempotency_key: idempotencyKey,
  }, true, true) as RespuestaChat;

  if (data.estado === "emitida" || data.estado === "rechazada") {
    try { localStorage.removeItem(storageKey); } catch { /* almacenamiento opcional */ }
  }
  return data;
}

export function textoSeguro(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

export function numeroARS(value: unknown): string {
  return typeof value === "number" && Number.isFinite(value)
    ? new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" }).format(value)
    : "A confirmar";
}

import { CHAT_API_URL, configReady, supabase, SUPABASE_PUBLIC_KEY } from "./supabase";
export { CHAT_API_URL };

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
  importe_neto?: number | null;
  alicuota_iva?: number | null;
  importe_iva?: number | null;
  importe_total?: number | string | null;
  tipo_comprobante?: string | null;
  receptor?: { cuit?: string | null; dni?: string | null; razon_social?: string | null; condicion_iva?: string | null } | null;
  campos_faltantes?: unknown;
  supuestos?: unknown;
  requiere_confirmacion?: boolean;
  resumen_confirmacion?: string | null;
};

export type FacturaEmitida = {
  id?: string;
  tipo_operacion?: string;
  tipo_comprobante?: string;
  punto_venta?: number;
  numero_comprobante?: number;
  estado?: string;
  cae?: string | null;
  cae_vencimiento?: string | null;
  fecha_emision?: string | null;
  receptor_razon_social?: string | null;
  receptor_cuit?: string | null;
  receptor_dni?: string | null;
  concepto?: string | null;
  importe_total?: number | string | null;
  created_at?: string | null;
};

export type MensajeGuardado = {
  id: string;
  role: "user" | "assistant" | string;
  content: string;
  created_at?: string;
};

export type BorradorGuardado = {
  id: string;
  created_at?: string;
  pending_factura: ResultadoChat;
};

export type ConversacionRecuperada = {
  id: string;
  pending_factura: ResultadoChat | null;
  mensajes: MensajeGuardado[];
};

export class ChatRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "ChatRequestError";
  }
}

export type RespuestaChat = {
  ok?: boolean;
  conversacion_id?: string;
  resultado?: ResultadoChat;
  estado?: string;
  mensaje?: string;
  error?: string;
  aviso?: string;
  capacidades?: { borrador?: boolean; confirmacion?: boolean; emision?: boolean };
};

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

async function post(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!configReady || !CHAT_API_URL) {
    throw new Error("Este entorno no tiene un backend Supabase aislado configurado. No se enviaron datos.");
  }
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !session?.access_token) throw new Error("Tu sesión venció. Volvé a iniciar sesión.");
  let response: Response;
  try {
    response = await fetch(CHAT_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: SUPABASE_PUBLIC_KEY,
        Authorization: `Bearer ${session.access_token}`
      },
      body: JSON.stringify(body)
    });
  } catch {
    const isOffline = typeof navigator !== "undefined" && navigator.onLine === false;
    throw new Error(isOffline
      ? "No hay conexión a internet. Revisá tu conexión e intentá nuevamente."
      : "No se pudo establecer conexión con el servicio. Puede deberse a un problema de red, una restricción CORS o una indisponibilidad temporal de Supabase. Este error no confirma que el dominio esté bloqueado. Si persiste, revisaremos la configuración y los registros del servicio.");
  }

  let payload: unknown;
  try { payload = await response.json(); } catch { payload = null; }
  const record = asRecord(payload);
  const statusOk = response.ok;
  if (!statusOk || !record || typeof record.error === "string") {
    const message = record && typeof record.error === "string" ? record.error : "";
    if (response.status === 401) throw new ChatRequestError("Tu sesión venció. Volvé a iniciar sesión.", response.status);
    if (response.status === 403) throw new ChatRequestError(message || "El servicio rechazó la solicitud por permisos o configuración (403). Esto no demuestra por sí solo un problema de CORS.", response.status);
    if (response.status === 404) throw new ChatRequestError(message || "No se encontró la función solicitada (404). Puede que el backend todavía no tenga esta versión desplegada.", response.status);
    if (response.status === 429) throw new ChatRequestError(message || "Llegaste al límite temporal. Esperá un minuto.", response.status);
    if (response.status >= 500) throw new ChatRequestError(message || "El servicio tuvo un problema interno. Intentá nuevamente más tarde.", response.status);
    throw new ChatRequestError(message || `El servicio respondió con un error (${response.status || "respuesta inválida"}).`, response.status);
  }
  return record;
}

export async function crearEmisor(input: { cuit: string; razon_social: string; condicion_iva: string; punto_venta: number }): Promise<Emisor> {
  const data = await post({ action: "crear_emisor", ...input });
  const record = asRecord(data.emisor);
  if (!record || typeof record.id !== "string") throw new Error("El servicio no devolvió el perfil fiscal creado.");
  return record as unknown as Emisor;
}

export async function listarEmisores(): Promise<Emisor[]> {
  const data = await post({ action: "listar_emisores" });
  if (!Array.isArray(data.emisores)) throw new Error("El servicio devolvió una lista de emisores inesperada.");
  return data.emisores.filter((e): e is Emisor => {
    const r = asRecord(e);
    return Boolean(r && typeof r.id === "string" && r.id.length > 0);
  });
}

export async function listarFacturas(emisorId: string): Promise<FacturaEmitida[]> {
  const data = await post({ action: "listar_facturas", emisor_id: emisorId });
  if (!Array.isArray(data.facturas)) {
    throw new Error("El servicio devolvió un historial de comprobantes inesperado.");
  }
  return data.facturas.filter((item): item is FacturaEmitida => {
    const record = asRecord(item);
    return Boolean(record && typeof record.id === "string" && record.id.length > 0);
  });
}

export async function listarBorradores(emisorId: string): Promise<BorradorGuardado[]> {
  const data = await post({ action: "listar_borradores", emisor_id: emisorId });
  if (!Array.isArray(data.borradores)) throw new Error("El servicio devolvió una lista de borradores inesperada.");
  return data.borradores.flatMap((item): BorradorGuardado[] => {
    const record = asRecord(item);
    const pending = asRecord(record?.pending_factura);
    if (!record || typeof record.id !== "string" || !pending) return [];
    return [{ id: record.id, created_at: typeof record.created_at === "string" ? record.created_at : undefined, pending_factura: pending as ResultadoChat }];
  });
}

export async function eliminarBorrador(emisorId: string, conversacionId: string): Promise<void> {
  await post({ action: "eliminar_borrador", emisor_id: emisorId, conversacion_id: conversacionId });
}

export async function obtenerBorrador(emisorId: string, conversacionId: string): Promise<ConversacionRecuperada> {
  const data = await post({ action: "obtener_borrador", emisor_id: emisorId, conversacion_id: conversacionId });
  const conversation = asRecord(data.conversacion);
  if (!conversation || typeof conversation.id !== "string" || !Array.isArray(conversation.mensajes)) {
    throw new Error("El servicio devolvió un borrador inesperado.");
  }
  const pending = asRecord(conversation.pending_factura);
  if (!pending) throw new Error("El borrador ya no está disponible.");
  const mensajes = conversation.mensajes.flatMap((item): MensajeGuardado[] => {
    const message = asRecord(item);
    if (!message || typeof message.id !== "string" || typeof message.role !== "string" || typeof message.content !== "string") return [];
    return [{ id: message.id, role: message.role, content: message.content, created_at: typeof message.created_at === "string" ? message.created_at : undefined }];
  });
  return { id: conversation.id, pending_factura: pending as ResultadoChat, mensajes };
}

export async function obtenerUltimaConversacion(emisorId: string): Promise<ConversacionRecuperada | null> {
  const data = await post({ action: "obtener_ultima_conversacion", emisor_id: emisorId });
  if (data.conversacion == null) return null;
  const conversation = asRecord(data.conversacion);
  if (!conversation || typeof conversation.id !== "string" || !Array.isArray(conversation.mensajes)) {
    throw new Error("El servicio devolvió una conversación inesperada.");
  }
  const pending = asRecord(conversation.pending_factura);
  const mensajes = conversation.mensajes.flatMap((item): MensajeGuardado[] => {
    const message = asRecord(item);
    if (!message || typeof message.id !== "string" || typeof message.role !== "string" || typeof message.content !== "string") {
      return [];
    }
    return [{
      id: message.id,
      role: message.role,
      content: message.content,
      created_at: typeof message.created_at === "string" ? message.created_at : undefined
    }];
  });
  return {
    id: conversation.id,
    pending_factura: pending as ResultadoChat | null,
    mensajes
  };
}

export async function enviarMensaje(
  emisorId: string,
  mensaje: string,
  interactionId: string,
  conversacionId?: string,
  nuevaConversacion = false
): Promise<RespuestaChat> {
  const data = await post({
    action: "mensaje",
    emisor_id: emisorId,
    mensaje,
    interaction_id: interactionId,
    ...(conversacionId ? { conversacion_id: conversacionId } : {}),
    ...(nuevaConversacion ? { nueva_conversacion: true } : {})
  });
  return data as RespuestaChat;
}

export function textoSeguro(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

const ETIQUETAS_CAMPOS_FALTANTES: Record<string, string> = {
  "receptor.razon_social": "Nombre o razón social del receptor",
  "receptor.condicion_iva": "Condición frente al IVA del receptor",
  "receptor.cuit": "CUIT del receptor",
  "receptor.dni": "DNI del receptor",
  "razon_social": "Nombre o razón social",
  "condicion_iva": "Condición frente al IVA",
  "cuit": "CUIT",
  "dni": "DNI",
  "concepto": "Descripción concreta del servicio o bien",
  "importes": "Importe total",
  "importe_total": "Importe total",
  "importe_neto": "Importe neto",
  "importe_iva": "Importe de IVA",
  "tipo_comprobante": "Tipo de comprobante",
  "tipo_operacion": "Tipo de operación",
};

export function etiquetaCampoFaltante(value: string): string {
  const normalized = value.trim();
  if (!normalized) return "Dato pendiente";
  const known = ETIQUETAS_CAMPOS_FALTANTES[normalized];
  if (known) return known;

  const readable = normalized
    .split(".")
    .map((part) => part.replace(/_/g, " "))
    .join(" · ");
  return readable.charAt(0).toLocaleUpperCase("es-AR") + readable.slice(1);
}

export function mensajeModoBorrador(value: unknown, fallback = ""): string {
  return textoSeguro(value, fallback).replace(
    /\bpara poder emitir (?:una )?(factura|nota de crédito|nota de débito|comprobante)\b/gi,
    (match, tipo: string) => {
      const replacement = `para poder preparar el borrador de ${tipo}`;
      return match[0] === match[0].toUpperCase()
        ? replacement[0].toUpperCase() + replacement.slice(1)
        : replacement;
    }
  );
}

export function numeroARS(value: unknown): string {
  const amount = typeof value === "number"
    ? value
    : typeof value === "string" && value.trim() !== ""
    ? Number(value)
    : Number.NaN;
  return Number.isFinite(amount)
    ? new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" }).format(amount)
    : "A confirmar";
}

import { supabase } from "../../lib/supabase";
import { listarFacturas } from "../../lib/chat";
import { adaptarFacturasInternas } from "./misComprobantesInternalAdapter";

export type MonotributoIngreso = {
  id: string;
  emisor_id: string;
  fecha: string;
  importe_computable: number | string;
  descripcion: string | null;
  origen: "manual";
  created_at: string;
};

export type MonotributoEscala = {
  categoria: string;
  tope_ingresos: number | string;
  vigencia_desde: string;
  vigencia_hasta: string | null;
  estado: "pendiente_revision" | "activa" | "inactiva";
};

function normalizarErrorMonotributo(error: { code?: string; message?: string }): Error {
  if (error.code === "PGRST205" || error.code === "42P01") {
    return new Error("La base de datos de este entorno todavía no tiene aplicada la migración de Mi Monotributo. Podés revisar la pantalla, pero el registro se habilitará cuando se prepare la base.");
  }
  return new Error(error.message || "No se pudo acceder a los datos de Mi Monotributo.");
}

export type MonotributoMovimiento = {
  fecha: string;
  importe_computable: number | string;
  estado: "valido" | "pendiente_revision" | "conflicto";
};

export type MonotributoData = {
  categoria: string | null;
  ingresos: MonotributoIngreso[];
  escalas: MonotributoEscala[];
  movimientosCalculo: MonotributoMovimiento[];
  historialInternoCompleto: boolean;
  requiereConciliacionManual: boolean;
};

export async function cargarMonotributo(emisorId: string, cuitEmisor: string): Promise<MonotributoData> {
  const [configResult, ingresosResult, escalasResult, facturasResult] = await Promise.allSettled([
    supabase.from("monotributo_configuracion").select("categoria").eq("emisor_id", emisorId).maybeSingle(),
    supabase.from("monotributo_ingresos")
      .select("id,emisor_id,fecha,importe_computable,descripcion,origen,created_at")
      .eq("emisor_id", emisorId)
      .order("fecha", { ascending: false }),
    supabase.from("monotributo_escalas")
      .select("categoria,tope_ingresos,vigencia_desde,vigencia_hasta,estado")
      .eq("estado", "activa")
      .order("vigencia_desde", { ascending: false }),
    listarFacturas(emisorId),
  ]);

  const [configSettled, ingresosSettled, escalasSettled, facturasSettled] = [configResult, ingresosResult, escalasResult, facturasResult];
  if (configSettled.status === "rejected") throw configSettled.reason;
  if (ingresosSettled.status === "rejected") throw ingresosSettled.reason;
  if (escalasSettled.status === "rejected") throw escalasSettled.reason;
  if (configSettled.value.error) throw normalizarErrorMonotributo(configSettled.value.error);
  if (ingresosSettled.value.error) throw normalizarErrorMonotributo(ingresosSettled.value.error);
  if (escalasSettled.value.error) throw normalizarErrorMonotributo(escalasSettled.value.error);

  const ingresos = (ingresosSettled.value.data ?? []) as MonotributoIngreso[];
  const internos = facturasSettled.status === "fulfilled"
    ? adaptarFacturasInternas(facturasSettled.value, cuitEmisor)
    : { comprobantes: [], completa: false };
  const movimientosCalculo: MonotributoMovimiento[] = [
    ...ingresos.map((item) => ({ fecha: item.fecha, importe_computable: item.importe_computable, estado: "valido" as const })),
    ...internos.comprobantes
      .filter((item) => item.estado === "emitida")
      .map((item) => ({ fecha: item.fecha, importe_computable: item.importeComputable, estado: "valido" as const })),
  ];

  return {
    categoria: configSettled.value.data?.categoria ?? null,
    ingresos,
    escalas: (escalasSettled.value.data ?? []) as MonotributoEscala[],
    movimientosCalculo,
    historialInternoCompleto: facturasSettled.status === "fulfilled" && internos.completa,
    // Do not publish a combined total when manual declarations and internal
    // invoices coexist: no fiscal link exists yet to rule out double counting.
    requiereConciliacionManual: ingresos.length > 0 && internos.comprobantes.some((item) => item.estado === "emitida"),
  };
}

export async function guardarCategoriaMonotributo(
  emisorId: string,
  userId: string,
  categoria: string,
): Promise<void> {
  const { error } = await supabase.from("monotributo_configuracion").upsert({
    emisor_id: emisorId,
    owner_user_id: userId,
    categoria,
    updated_at: new Date().toISOString(),
  }, { onConflict: "emisor_id" });
  if (error) throw error;
}

export async function registrarIngresoMonotributo(input: {
  emisorId: string;
  userId: string;
  fecha: string;
  importeComputable: number;
  descripcion: string;
}): Promise<void> {
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  if (input.fecha > todayKey) throw new Error("La fecha del ingreso no puede ser futura.");
  const { error } = await supabase.from("monotributo_ingresos").insert({
    emisor_id: input.emisorId,
    owner_user_id: input.userId,
    fecha: input.fecha,
    importe_computable: input.importeComputable,
    descripcion: input.descripcion.trim() || null,
    origen: "manual",
  });
  if (error) throw error;
}

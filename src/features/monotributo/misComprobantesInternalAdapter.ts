import type { FacturaEmitida } from "../../lib/chat";
import type { ComprobanteInternoConciliacion } from "./misComprobantesReconciliation";

export type ResultadoAdaptacionInterna = {
  comprobantes: ComprobanteInternoConciliacion[];
  completa: boolean;
};

function tipoARCA(value: string | undefined): 11 | 12 | 13 | null {
  const normalized = (value ?? "").trim().toLocaleLowerCase("es-AR");
  if (normalized === "11" || normalized === "factura c") return 11;
  if (normalized === "12" || normalized === "nota de débito c" || normalized === "nota de debito c") return 12;
  if (normalized === "13" || normalized === "nota de crédito c" || normalized === "nota de credito c") return 13;
  return null;
}

function fechaISO(value: string | null | undefined): string | null {
  if (!value) return null;
  const candidate = value.trim();
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(candidate)) return null;
  const parsed = new Date(`${candidate}T12:00:00Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== candidate
    ? null
    : candidate;
}

function importeNumerico(value: number | string | null | undefined): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = Number(value.trim());
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Converts records only when every returned history row has an unambiguous
 * fiscal identity. A partial conversion must never make unmatched imports look
 * new, because an unsupported internal record could be the same invoice.
 */
export function adaptarFacturasInternas(
  facturas: FacturaEmitida[],
  cuitEmisor: string,
): ResultadoAdaptacionInterna {
  const cuit = cuitEmisor.replace(/\\D/g, "");
  if (!/^\\d{11}$/.test(cuit)) return { comprobantes: [], completa: false };

  const comprobantes: ComprobanteInternoConciliacion[] = [];
  let completa = true;

  for (const factura of facturas) {
    const tipo = tipoARCA(factura.tipo_comprobante);
    const fecha = fechaISO(factura.fecha_emision);
    const importe = importeNumerico(factura.importe_total);
    const pv = factura.punto_venta;
    const numero = factura.numero_comprobante;
    if (
      !tipo ||
      !fecha ||
      !Number.isInteger(pv) || (pv ?? 0) <= 0 ||
      !Number.isInteger(numero) || (numero ?? 0) <= 0 ||
      importe === null || importe <= 0
    ) {
      completa = false;
      continue;
    }

    const estado = factura.estado?.trim().toLocaleLowerCase("es-AR");
    const estadoConciliacion = estado === "emitida"
      ? "emitida"
      : estado === "pendiente_verificacion"
        ? "pendiente_verificacion"
        : "otro";

    comprobantes.push({
      claveFiscal: `${cuit}|${pv}|${tipo}|${numero}`,
      fecha,
      tipoComprobante: tipo,
      importeComputable: importe,
      estado: estadoConciliacion,
    });
  }

  return { comprobantes, completa };
}

import type { FacturaEmitida } from "../../lib/chat";
import type { ComprobanteInternoConciliacion } from "./misComprobantesReconciliation";

export type ResultadoAdaptacionInterna = {
  comprobantes: ComprobanteInternoConciliacion[];
  completa: boolean;
};

function tipoARCA(factura: FacturaEmitida): 11 | 12 | 13 | null {
  const tipo = (factura.tipo_comprobante ?? "").trim().toLocaleLowerCase("es-AR");
  const operacion = (factura.tipo_operacion ?? "").trim().toLocaleLowerCase("es-AR");

  if (tipo === "c") {
    if (operacion === "factura") return 11;
    if (operacion === "nota_debito") return 12;
    if (operacion === "nota_credito") return 13;
    return null;
  }

  if (tipo === "11" || tipo === "factura c") return 11;
  if (tipo === "12" || tipo === "nota de débito c" || tipo === "nota de debito c") return 12;
  if (tipo === "13" || tipo === "nota de crédito c" || tipo === "nota de credito c") return 13;
  return null;
}

function fechaISO(value: string | null | undefined): string | null {
  if (!value) return null;
  const candidate = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(candidate)) return null;
  const parsed = new Date(candidate + "T12:00:00Z");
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
 * fiscal identity. The API paginates internally up to 5,000 rows; reaching
 * that safety cap means the history may be truncated and cannot certify coverage.
 */
export function adaptarFacturasInternas(
  facturas: FacturaEmitida[],
  cuitEmisor: string,
): ResultadoAdaptacionInterna {
  const cuit = cuitEmisor.replace(/\D/g, "");
  if (!/^\d{11}$/.test(cuit)) return { comprobantes: [], completa: false };

  const comprobantes: ComprobanteInternoConciliacion[] = [];
  let completa = facturas.length < 5000;

  for (const factura of facturas) {
    const tipo = tipoARCA(factura);
    const fecha = fechaISO(factura.fecha_emision);
    const importe = importeNumerico(factura.importe_total);
    const pv = factura.punto_venta;
    const numero = factura.numero_comprobante;
    if (
      !tipo ||
      !fecha ||
      !Number.isInteger(pv) || (pv ?? 0) <= 0 ||
      !Number.isInteger(numero) || (numero ?? 0) <= 0 ||
      importe === null || importe <= 0 ||
      Math.abs(importe * 100 - Math.round(importe * 100)) > 1e-7 ||
      !Number.isSafeInteger(Math.round(importe * 100))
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
      claveFiscal: cuit + "|" + pv + "|" + tipo + "|" + numero,
      fecha,
      tipoComprobante: tipo,
      // Internal credit notes must use the same negative sign as validated
      // imported credit notes, otherwise a confirmed NC would be counted twice.
      importeComputable: tipo === 13 ? -Math.abs(importe) : Math.abs(importe),
      estado: estadoConciliacion,
    });
  }

  return { comprobantes, completa };
}

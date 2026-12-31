export type MisComprobantesFila = {
  cuitEmisor: string;
  fecha: string;
  tipoComprobante: number;
  puntoVenta: number;
  numeroDesde: number;
  numeroHasta: number;
  moneda: string;
  importeTotal: number;
};

export type MisComprobantesNormalizado = {
  claveFiscal: string | null;
  fecha: string | null;
  tipoComprobante: 11 | 12 | 13 | null;
  importeOriginal: number | null;
  importeComputable: number | null;
  estado: "valido" | "pendiente_revision";
  observaciones: string[];
};

function normalizarFechaAR(value: string): string | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Normalizes one already-parsed row from ARCA's "Mis Comprobantes Emitidos".
 * XLSX column extraction is handled by the separate local workbook reader.
 */
export function normalizarFilaMisComprobantes(
  fila: MisComprobantesFila,
  hoy = new Date(),
): MisComprobantesNormalizado {
  const observaciones: string[] = [];
  const fecha = normalizarFechaAR(fila.fecha);
  const tipo = [11, 12, 13].includes(fila.tipoComprobante)
    ? fila.tipoComprobante as 11 | 12 | 13
    : null;

  if (!/^\d{11}$/.test(fila.cuitEmisor)) observaciones.push("CUIT emisor inválido.");
  if (!fecha) observaciones.push("Fecha de emisión inválida.");
  else {
    const hoyISO = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}-${String(hoy.getDate()).padStart(2, "0")}`;
    if (fecha > hoyISO) observaciones.push("La fecha de emisión es futura.");
  }
  if (!tipo) observaciones.push("Tipo de comprobante no admitido para esta importación.");
  if (!Number.isInteger(fila.puntoVenta) || fila.puntoVenta <= 0) observaciones.push("Punto de venta inválido.");
  if (!Number.isInteger(fila.numeroDesde) || fila.numeroDesde <= 0) observaciones.push("Número de comprobante inválido.");
  if (fila.numeroDesde !== fila.numeroHasta) observaciones.push("El comprobante contiene un rango de números y requiere revisión.");
  if (fila.moneda !== "$") observaciones.push("La moneda no es pesos argentinos.");
  if (!Number.isFinite(fila.importeTotal) || fila.importeTotal === 0) observaciones.push("El importe total es inválido o igual a cero.");
  else if (Math.abs(fila.importeTotal * 100 - Math.round(fila.importeTotal * 100)) > 1e-7) {
    observaciones.push("El importe tiene más de dos decimales y requiere revisión.");
  } else if (!Number.isSafeInteger(Math.round(fila.importeTotal * 100))) {
    observaciones.push("El importe excede el rango de precisión segura y requiere revisión.");
  }
  if ((tipo === 11 || tipo === 12) && fila.importeTotal < 0) {
    observaciones.push("Factura o nota de débito con importe de origen negativo; requiere revisión.");
  }

  const identidadValida =
    /^\d{11}$/.test(fila.cuitEmisor) &&
    tipo !== null &&
    Number.isInteger(fila.puntoVenta) && fila.puntoVenta > 0 &&
    Number.isInteger(fila.numeroDesde) && fila.numeroDesde > 0 &&
    fila.numeroDesde === fila.numeroHasta;

  const importeOriginal = Number.isFinite(fila.importeTotal) ? fila.importeTotal : null;
  // A credit note must not reduce the income total until its original invoice(s)
  // and the cumulative credited amount have been checked in the preview.
  if (tipo === 13) observaciones.push("Nota de crédito pendiente: requiere asociar el comprobante original y validar el importe acumulado.");
  const importeComputable = observaciones.length === 0 && tipo !== null
    ? Math.abs(fila.importeTotal)
    : null;

  return {
    claveFiscal: identidadValida
      ? `${fila.cuitEmisor}|${fila.puntoVenta}|${tipo}|${fila.numeroDesde}`
      : null,
    fecha,
    tipoComprobante: tipo,
    importeOriginal,
    importeComputable,
    estado: observaciones.length === 0 ? "valido" : "pendiente_revision",
    observaciones,
  };
}

export type IngresoManualConciliacion = {
  id: string;
  importeComputable: number | string;
};

export type ComprobantePositivoConciliacion = {
  claveFiscal: string;
  importeComputable: number | string;
  estado: "emitida" | "valido" | "pendiente_verificacion" | "conflicto";
};

export type VinculoIngresoComprobante = {
  ingresoManualId: string;
  claveFiscal: string;
  importeReemplazado: number | string;
};

export type ResultadoConciliacionManual = {
  valida: boolean;
  motivos: string[];
  residualesPorIngreso: Map<string, number>;
};

/** Validate explicit user-confirmed allocations and calculate the manual residual.
 * Fiscal movements remain whole; only the linked portion of a manual declaration
 * is removed. All limits are checked in integer cents.
 */
export function conciliarIngresosManuales(
  ingresos: IngresoManualConciliacion[],
  comprobantes: ComprobantePositivoConciliacion[],
  vinculos: VinculoIngresoComprobante[],
): ResultadoConciliacionManual {
  const motivos: string[] = [];
  const aCentavos = (value: number | string): number | null => {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return null;
    const cents = Math.round(n * 100);
    return Number.isSafeInteger(cents) && Math.abs(n * 100 - cents) < 1e-7 ? cents : null;
  };
  const manualPorId = new Map<string, number>();
  for (const ingreso of ingresos) {
    const cents = aCentavos(ingreso.importeComputable);
    if (!ingreso.id || cents === null || manualPorId.has(ingreso.id)) {
      motivos.push("Hay ingresos manuales con identidad duplicada o importe inválido.");
      continue;
    }
    manualPorId.set(ingreso.id, cents);
  }
  const fiscalPorClave = new Map<string, number>();
  for (const comprobante of comprobantes) {
    const cents = aCentavos(comprobante.importeComputable);
    if (!comprobante.claveFiscal || cents === null ||
        (comprobante.estado !== "emitida" && comprobante.estado !== "valido") ||
        fiscalPorClave.has(comprobante.claveFiscal)) {
      motivos.push("Hay comprobantes fiscales no confirmados, duplicados o con importe inválido para vincular.");
      continue;
    }
    fiscalPorClave.set(comprobante.claveFiscal, cents);
  }

  const usadoManual = new Map<string, number>();
  const usadoFiscal = new Map<string, number>();
  const pares = new Set<string>();
  for (const vinculo of vinculos) {
    const cents = aCentavos(vinculo.importeReemplazado);
    const pair = vinculo.ingresoManualId + "|" + vinculo.claveFiscal;
    if (cents === null || !manualPorId.has(vinculo.ingresoManualId) ||
        !fiscalPorClave.has(vinculo.claveFiscal) || pares.has(pair)) {
      motivos.push("Existe un vínculo inválido, repetido o que apunta a un registro inexistente.");
      continue;
    }
    pares.add(pair);
    const manualAcumulado = (usadoManual.get(vinculo.ingresoManualId) ?? 0) + cents;
    const fiscalAcumulado = (usadoFiscal.get(vinculo.claveFiscal) ?? 0) + cents;
    if (!Number.isSafeInteger(manualAcumulado) || !Number.isSafeInteger(fiscalAcumulado)) {
      motivos.push("La suma de vínculos excede el rango numérico seguro.");
      continue;
    }
    usadoManual.set(vinculo.ingresoManualId, manualAcumulado);
    usadoFiscal.set(vinculo.claveFiscal, fiscalAcumulado);
  }

  for (const [id, usado] of usadoManual) {
    if (usado > (manualPorId.get(id) ?? 0)) motivos.push("Los vínculos superan el importe de una carga manual.");
  }
  for (const [clave, usado] of usadoFiscal) {
    if (usado > (fiscalPorClave.get(clave) ?? 0)) motivos.push("Los vínculos superan el importe del comprobante fiscal.");
  }

  const residualesPorIngreso = new Map<string, number>();
  for (const [id, total] of manualPorId) {
    const residual = total - (usadoManual.get(id) ?? 0);
    residualesPorIngreso.set(id, residual >= 0 ? residual / 100 : 0);
  }
  return { valida: motivos.length === 0, motivos: [...new Set(motivos)], residualesPorIngreso };
}

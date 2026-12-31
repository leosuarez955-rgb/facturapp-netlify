import type { MisComprobantesNormalizado } from "./misComprobantesNormalization";

export type ComprobanteInternoConciliacion = {
  claveFiscal: string;
  fecha: string;
  tipoComprobante: 11 | 12 | 13;
  importeComputable: number;
  estado: "emitida" | "pendiente_verificacion" | "otro";
};

export type ResultadoConciliacion =
  | "nuevo"
  | "duplicado_en_archivo"
  | "coincide_facturapp"
  | "pendiente_facturapp"
  | "conflicto"
  | "pendiente_revision";

export type FilaConciliada = {
  movimiento: MisComprobantesNormalizado;
  resultado: ResultadoConciliacion;
  observaciones: string[];
};

function mismoContenido(
  a: MisComprobantesNormalizado,
  b: { fecha: string; tipoComprobante: 11 | 12 | 13; importeComputable: number },
): boolean {
  return a.fecha === b.fecha &&
    a.tipoComprobante === b.tipoComprobante &&
    a.importeComputable === b.importeComputable;
}

function esComputable(
  movimiento: MisComprobantesNormalizado,
): movimiento is MisComprobantesNormalizado & {
  claveFiscal: string;
  fecha: string;
  tipoComprobante: 11 | 12 | 13;
  importeComputable: number;
} {
  return movimiento.estado === "valido" &&
    movimiento.claveFiscal !== null &&
    movimiento.fecha !== null &&
    movimiento.tipoComprobante !== null &&
    movimiento.importeComputable !== null;
}

/**
 * Deduplicates parsed rows in memory and reconciles them with internal invoices.
 * Only confirmed internal invoices can be treated as a definitive match.
 * This function performs no I/O and never changes the normalized input.
 */
export function conciliarComprobantesImportados(
  movimientos: MisComprobantesNormalizado[],
  internos: ComprobanteInternoConciliacion[] = [],
): FilaConciliada[] {
  const grupos = new Map<string, typeof movimientos>();
  const internosPorClave = new Map<string, ComprobanteInternoConciliacion[]>();

  // Include rows pending review when grouping by fiscal identity. Otherwise a
  // valid row could be imported even though the same identity also appears in
  // the file with invalid currency, amount, or other conflicting content.
  for (const movimiento of movimientos) {
    if (!movimiento.claveFiscal) continue;
    const grupo = grupos.get(movimiento.claveFiscal) ?? [];
    grupo.push(movimiento);
    grupos.set(movimiento.claveFiscal, grupo);
  }

  for (const interno of internos) {
    const existentes = internosPorClave.get(interno.claveFiscal) ?? [];
    existentes.push(interno);
    internosPorClave.set(interno.claveFiscal, existentes);
  }

  const procesados = new Set<string>();

  return movimientos.map((movimiento) => {
    const observaciones = [...movimiento.observaciones];
    if (!esComputable(movimiento)) {
      const repetida = movimiento.claveFiscal !== null &&
        (grupos.get(movimiento.claveFiscal)?.length ?? 0) > 1;
      return { movimiento, resultado: repetida ? "conflicto" : "pendiente_revision", observaciones };
    }

    const grupo = grupos.get(movimiento.claveFiscal) ?? [];
    const grupoInconsistente = grupo.some((otro) =>
      !esComputable(otro) || !mismoContenido(movimiento, otro)
    );
    if (grupoInconsistente) {
      observaciones.push("La misma identidad fiscal aparece con datos diferentes dentro del archivo; todas sus filas requieren revisión.");
      return { movimiento, resultado: "conflicto", observaciones };
    }

    if (procesados.has(movimiento.claveFiscal)) {
      observaciones.push("Comprobante repetido dentro del archivo; no debe sumarse nuevamente.");
      return { movimiento, resultado: "duplicado_en_archivo", observaciones };
    }
    procesados.add(movimiento.claveFiscal);

    const coincidencias = internosPorClave.get(movimiento.claveFiscal) ?? [];
    if (coincidencias.length > 1) {
      observaciones.push("Hay más de un registro interno con la misma identidad fiscal; requiere conciliación manual.");
      return { movimiento, resultado: "conflicto", observaciones };
    }

    const interno = coincidencias[0];
    if (!interno) return { movimiento, resultado: "nuevo", observaciones };

    if (!mismoContenido(movimiento, interno)) {
      observaciones.push("La identidad coincide con FacturApp, pero difieren fecha, tipo o importe.");
      return { movimiento, resultado: "conflicto", observaciones };
    }

    if (interno.estado === "emitida") {
      observaciones.push("El comprobante ya está registrado como emitido en FacturApp; no debe sumarse nuevamente.");
      return { movimiento, resultado: "coincide_facturapp", observaciones };
    }

    if (interno.estado === "pendiente_verificacion") {
      observaciones.push("Existe un registro interno pendiente de verificación; no se considera una coincidencia fiscal confirmada.");
      return { movimiento, resultado: "pendiente_facturapp", observaciones };
    }

    observaciones.push("Existe un registro interno no confirmado como emitido; requiere revisión.");
    return { movimiento, resultado: "conflicto", observaciones };
  });
}

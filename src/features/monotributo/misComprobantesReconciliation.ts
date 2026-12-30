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
  | "conflicto";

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

/**
 * Deduplicates parsed rows in memory and reconciles them with internal invoices.
 * Only confirmed internal invoices can be treated as a definitive match.
 * This function performs no I/O and never changes the normalized input.
 */
export function conciliarComprobantesImportados(
  movimientos: MisComprobantesNormalizado[],
  internos: ComprobanteInternoConciliacion[] = [],
): FilaConciliada[] {
  const vistos = new Map<string, MisComprobantesNormalizado>();
  const internosPorClave = new Map<string, ComprobanteInternoConciliacion[]>();

  for (const interno of internos) {
    const existentes = internosPorClave.get(interno.claveFiscal) ?? [];
    existentes.push(interno);
    internosPorClave.set(interno.claveFiscal, existentes);
  }

  return movimientos.map((movimiento) => {
    const observaciones = [...movimiento.observaciones];
    const clave = movimiento.claveFiscal;

    if (movimiento.estado !== "valido" || !clave || movimiento.fecha === null ||
        movimiento.tipoComprobante === null || movimiento.importeComputable === null) {
      return { movimiento, resultado: "conflicto", observaciones };
    }

    const previo = vistos.get(clave);
    if (previo) {
      const igual = mismoContenido(movimiento, {
        fecha: previo.fecha!,
        tipoComprobante: previo.tipoComprobante!,
        importeComputable: previo.importeComputable!,
      });
      if (igual) {
        observaciones.push("Comprobante repetido dentro del archivo; no debe sumarse nuevamente.");
        return { movimiento, resultado: "duplicado_en_archivo", observaciones };
      }
      observaciones.push("La misma identidad fiscal aparece con datos diferentes dentro del archivo.");
      return { movimiento, resultado: "conflicto", observaciones };
    }
    vistos.set(clave, movimiento);

    const coincidencias = internosPorClave.get(clave) ?? [];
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

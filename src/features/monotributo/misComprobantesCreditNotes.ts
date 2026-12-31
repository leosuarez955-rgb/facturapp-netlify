import type { MisComprobantesNormalizado } from "./misComprobantesNormalization";

export type AsociacionNotaCredito = {
  claveNotaCredito: string;
  claveComprobanteOriginal: string;
  importeAplicadoCentavos: number;
};

const OBSERVACION_ASOCIACION = "Nota de crédito pendiente: requiere asociar el comprobante original y validar el importe acumulado.";

function centavos(value: number): number {
  return Math.round((value + Number.EPSILON) * 100);
}

function agregarObservacion(
  movimiento: MisComprobantesNormalizado,
  observacion: string,
): MisComprobantesNormalizado {
  return {
    ...movimiento,
    estado: "pendiente_revision",
    importeComputable: null,
    observaciones: [...movimiento.observaciones.filter((item) => item !== OBSERVACION_ASOCIACION), observacion],
  };
}

/**
 * Applies explicit, user-reviewed allocations from credit notes to original
 * invoices. It never guesses associations from row order or matching amounts.
 *
 * The export does not expose the associated-document relation in the columns
 * currently supported by the XLSX reader. Therefore the preview must supply
 * associations and confirm full 12-month coverage before a credit note can
 * become computable.
 */
export function validarAsociacionesNotasCredito(
  movimientos: MisComprobantesNormalizado[],
  asociaciones: AsociacionNotaCredito[],
  coberturaCompleta: boolean,
): MisComprobantesNormalizado[] {
  const notas = movimientos.filter((item) => item.tipoComprobante === 13);
  if (notas.length === 0) return movimientos;

  if (!coberturaCompleta) {
    return movimientos.map((item) => item.tipoComprobante === 13
      ? agregarObservacion(item, "Nota de crédito pendiente: primero debe confirmarse que el archivo cubre todo el período necesario para controlar los importes ya acreditados.")
      : item);
  }

  const porClave = new Map<string, MisComprobantesNormalizado[]>();
  for (const movimiento of movimientos) {
    if (!movimiento.claveFiscal) continue;
    const grupo = porClave.get(movimiento.claveFiscal) ?? [];
    grupo.push(movimiento);
    porClave.set(movimiento.claveFiscal, grupo);
  }

  const asociacionesPorNota = new Map<string, AsociacionNotaCredito[]>();
  for (const asociacion of asociaciones) {
    const grupo = asociacionesPorNota.get(asociacion.claveNotaCredito) ?? [];
    grupo.push(asociacion);
    asociacionesPorNota.set(asociacion.claveNotaCredito, grupo);
  }

  // A missing association could hide another credit against the same invoice.
  // Do not validate any note until every note in this file has been associated.
  if (notas.some((nota) => !nota.claveFiscal || !(asociacionesPorNota.get(nota.claveFiscal)?.length))) {
    return movimientos.map((item) => item.tipoComprobante === 13
      ? agregarObservacion(item, "Todas las notas de crédito del archivo deben tener sus comprobantes asociados antes de validar cualquiera de ellas.")
      : item);
  }

  const errores = new Map<string, string[]>();
  const totalPorFactura = new Map<string, number>();
  const pares = new Set<string>();

  const error = (clave: string, mensaje: string) => {
    const lista = errores.get(clave) ?? [];
    lista.push(mensaje);
    errores.set(clave, lista);
  };

  for (const nota of notas) {
    const claveNota = nota.claveFiscal!;
    const filasNota = porClave.get(claveNota) ?? [];
    if (filasNota.length !== 1) {
      error(claveNota, "La identidad de la nota de crédito no es única dentro del archivo.");
      continue;
    }
    if (!nota.fecha || nota.importeOriginal === null || !Number.isFinite(nota.importeOriginal) ||
        nota.observaciones.some((item) => item !== OBSERVACION_ASOCIACION)) {
      error(claveNota, "La nota de crédito tiene otros datos inválidos y no puede computarse.");
      continue;
    }

    const asignaciones = asociacionesPorNota.get(claveNota) ?? [];
    let totalNota = 0;
    for (const asignacion of asignaciones) {
      const clavePar = `${claveNota}|${asignacion.claveComprobanteOriginal}`;
      if (pares.has(clavePar)) {
        error(claveNota, "La misma factura fue asociada más de una vez a esta nota de crédito.");
        continue;
      }
      pares.add(clavePar);

      if (!Number.isSafeInteger(asignacion.importeAplicadoCentavos) || asignacion.importeAplicadoCentavos <= 0) {
        error(claveNota, "El importe asignado a una factura debe ser un número entero positivo de centavos.");
        continue;
      }

      const originales = porClave.get(asignacion.claveComprobanteOriginal) ?? [];
      if (originales.length !== 1) {
        error(claveNota, "No se encontró una única factura original dentro del archivo completo.");
        continue;
      }
      const original = originales[0];
      if (
        !original.claveFiscal ||
        (original.tipoComprobante !== 11 && original.tipoComprobante !== 12) ||
        original.estado !== "valido" ||
        original.importeComputable === null ||
        original.importeComputable <= 0 ||
        !original.fecha ||
        original.fecha > nota.fecha ||
        original.claveFiscal.split("|")[0] !== claveNota.split("|")[0]
      ) {
        error(claveNota, "El comprobante asociado no es una factura o nota de débito válida del mismo emisor y anterior a la nota de crédito.");
        continue;
      }

      totalNota += asignacion.importeAplicadoCentavos;
      totalPorFactura.set(
        asignacion.claveComprobanteOriginal,
        (totalPorFactura.get(asignacion.claveComprobanteOriginal) ?? 0) + asignacion.importeAplicadoCentavos,
      );
    }

    if (totalNota !== centavos(Math.abs(nota.importeOriginal))) {
      error(claveNota, "La suma de las asignaciones debe coincidir exactamente con el importe total de la nota de crédito.");
    }
  }

  for (const [claveFactura, totalAcreditado] of totalPorFactura) {
    const original = porClave.get(claveFactura)?.[0];
    if (!original || original.importeComputable === null) continue;
    if (totalAcreditado > centavos(original.importeComputable)) {
      for (const nota of notas) {
        if (asociacionesPorNota.get(nota.claveFiscal ?? "")?.some((item) => item.claveComprobanteOriginal === claveFactura)) {
          error(nota.claveFiscal!, "El total de notas de crédito asociadas supera el importe de la factura original.");
        }
      }
    }
  }

  return movimientos.map((movimiento) => {
    if (movimiento.tipoComprobante !== 13) return movimiento;
    const clave = movimiento.claveFiscal;
    if (!clave) return agregarObservacion(movimiento, "La nota de crédito no tiene una identidad fiscal válida.");
    const fallas = errores.get(clave) ?? [];
    if (fallas.length > 0) return agregarObservacion(movimiento, [...new Set(fallas)].join(" "));
    return {
      ...movimiento,
      estado: "valido" as const,
      importeComputable: -Math.abs(movimiento.importeOriginal ?? 0),
      observaciones: movimiento.observaciones.filter((item) => item !== OBSERVACION_ASOCIACION),
    };
  });
}

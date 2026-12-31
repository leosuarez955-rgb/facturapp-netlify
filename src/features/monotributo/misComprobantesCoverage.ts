import type { MisComprobantesNormalizado } from "./misComprobantesNormalization";

export type RangoFechas = { desde: string; hasta: string };

export type ResultadoCobertura = {
  completa: boolean;
  rangoDeclarado: RangoFechas | null;
  rangoRequerido: RangoFechas;
  rangoObservado: RangoFechas | null;
  observaciones: string[];
};

function fechaISOValida(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const fecha = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(fecha.getTime()) && fecha.toISOString().slice(0, 10) === value;
}

/**
 * Compares the date range the user says they selected in ARCA with the range
 * required by the calculation. Observed transaction dates are only a cross-check:
 * they must never be used to infer the downloaded range, because empty months
 * can legitimately contain no issued vouchers.
 */
export function evaluarCoberturaMisComprobantes(
  rangoDeclarado: RangoFechas | null,
  rangoRequerido: RangoFechas,
  movimientos: MisComprobantesNormalizado[],
  hoy = new Date(),
): ResultadoCobertura {
  const fechasObservadas = movimientos
    .map((item) => item.fecha)
    .filter((fecha): fecha is string => fecha !== null && fechaISOValida(fecha))
    .sort();
  const rangoObservado = fechasObservadas.length
    ? { desde: fechasObservadas[0], hasta: fechasObservadas[fechasObservadas.length - 1] }
    : null;
  const observaciones: string[] = [];
  const rangoRequeridoValido = fechaISOValida(rangoRequerido.desde) &&
    fechaISOValida(rangoRequerido.hasta) && rangoRequerido.desde <= rangoRequerido.hasta;
  if (!rangoRequeridoValido) observaciones.push("El período requerido para el cálculo es inválido.");

  if (movimientos.some((item) => !item.fecha || !fechaISOValida(item.fecha))) {
    observaciones.push("Hay filas sin fecha válida; no se puede verificar la cobertura completa del archivo.");
  }
  if (!rangoDeclarado) {
    observaciones.push("Falta informar el período exacto seleccionado al descargar el archivo de ARCA. Las fechas de los comprobantes solo muestran cobertura observada.");
  } else if (
    !fechaISOValida(rangoDeclarado.desde) ||
    !fechaISOValida(rangoDeclarado.hasta) ||
    rangoDeclarado.desde > rangoDeclarado.hasta
  ) {
    observaciones.push("El período declarado es inválido.");
  } else {
    const hoyISO = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}-${String(hoy.getDate()).padStart(2, "0")}`;
    if (rangoDeclarado.hasta > hoyISO) {
      observaciones.push("El período declarado termina en una fecha futura.");
    }
    if (rangoRequeridoValido && (rangoDeclarado.desde > rangoRequerido.desde || rangoDeclarado.hasta < rangoRequerido.hasta)) {
      observaciones.push("El período descargado no cubre todo el período requerido para el cálculo.");
    }
    if (rangoObservado && (
      rangoObservado.desde < rangoDeclarado.desde ||
      rangoObservado.hasta > rangoDeclarado.hasta
    )) {
      observaciones.push("Hay comprobantes fuera del período declarado; revisá las fechas seleccionadas o el archivo.");
    }
  }

  return {
    completa: observaciones.length === 0 && rangoDeclarado !== null,
    rangoDeclarado,
    rangoRequerido,
    rangoObservado,
    observaciones,
  };
}

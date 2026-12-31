import type { MonotributoEscala, MonotributoIngreso } from "./monotributoApi";

export type MonotributoMovimientoCalculo = Pick<
  MonotributoIngreso,
  "fecha" | "importe_computable"
> & {
  estado?: "valido" | "pendiente_revision" | "conflicto";
};

export type MonotributoResumen = {
  tope: number | null;
  acumulado12Meses: number;
  acumuladoAnual: number;
  restante: number | null;
  porcentaje: number | null;
  alerta: "limite" | "atencion" | null;
  meses: { clave: string; etiqueta: string; total: number }[];
};

// Keep arithmetic in integer cents; database amounts are stored with two decimals.
function aCentavos(value: number | string): number {
  const importe = Number(value);
  return Number.isFinite(importe) ? Math.round((importe + Number.EPSILON) * 100) : 0;
}

export type ProximaRecategorizacion = {
  fecha: string;
  mes: "febrero" | "agosto";
  diasRestantes: number;
};

function fechaLocal(fecha: Date): string {
  const year = fecha.getFullYear();
  const month = String(fecha.getMonth() + 1).padStart(2, "0");
  const day = String(fecha.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export type Periodo = { desde: string; hasta: string };

/** Margin control: the 12 months ending today, today included (Ley 24.977, anexo, art. 20). */
export function periodoMargen(ahora = new Date()): Periodo {
  const year = ahora.getFullYear() - 1;
  // Clamp 29 February to the end of February before moving to the next day.
  const ultimoDia = new Date(year, ahora.getMonth() + 1, 0).getDate();
  const inicio = new Date(year, ahora.getMonth(), Math.min(ahora.getDate(), ultimoDia) + 1);
  return { desde: fechaLocal(inicio), hasta: fechaLocal(ahora) };
}

/**
 * Period for the semiannual recategorization: January-December or July-June.
 * Until the 5th of February/August the just-closed period is still the one being filed.
 * ARCA can move that due date.
 */
export function periodoRecategorizacion(ahora = new Date()): Periodo {
  const year = ahora.getFullYear();
  const mesDia = (ahora.getMonth() + 1) * 100 + ahora.getDate();
  if (mesDia <= 205) return { desde: `${year - 1}-01-01`, hasta: `${year - 1}-12-31` };
  if (mesDia <= 805) return { desde: `${year - 1}-07-01`, hasta: `${year}-06-30` };
  return { desde: `${year}-01-01`, hasta: `${year}-12-31` };
}

export function obtenerProximaRecategorizacion(ahora = new Date()): ProximaRecategorizacion {
  const hoy = fechaLocal(ahora);
  const anio = ahora.getFullYear();
  const fechas = [
    { fecha: `${anio}-02-05`, mes: "febrero" as const },
    { fecha: `${anio}-08-05`, mes: "agosto" as const },
    { fecha: `${anio + 1}-02-05`, mes: "febrero" as const },
  ];
  const proxima = fechas.find((item) => item.fecha >= hoy) ?? fechas[2];
  const [year, month, day] = proxima.fecha.split("-").map(Number);
  const [todayYear, todayMonth, todayDay] = hoy.split("-").map(Number);
  const fechaUTC = Date.UTC(year, month - 1, day);
  const hoyUTC = Date.UTC(todayYear, todayMonth - 1, todayDay);

  return {
    ...proxima,
    diasRestantes: Math.round((fechaUTC - hoyUTC) / 86_400_000),
  };
}

export function calcularResumenMonotributo(
  ingresos: MonotributoMovimientoCalculo[],
  categoria: string | null,
  escalas: MonotributoEscala[],
  ahora = new Date(),
): MonotributoResumen {
  const hoy = fechaLocal(ahora);
  const desde12 = periodoMargen(ahora).desde;
  const inicioAnio = `${ahora.getFullYear()}-01-01`;

  const valores = ingresos.map((ingreso) => ({
    fecha: ingreso.fecha,
    importeCentavos: aCentavos(ingreso.importe_computable),
    estado: ingreso.estado ?? "valido",
  })).filter((ingreso) =>
    // Negative amounts are credit notes and must be subtracted.
    ingreso.importeCentavos !== 0 && ingreso.fecha <= hoy && ingreso.estado === "valido"
  );

  const acumulado12Centavos = valores
    .filter((ingreso) => ingreso.fecha >= desde12)
    .reduce((total, ingreso) => total + ingreso.importeCentavos, 0);
  const acumuladoAnualCentavos = valores
    .filter((ingreso) => ingreso.fecha >= inicioAnio)
    .reduce((total, ingreso) => total + ingreso.importeCentavos, 0);
  const acumulado12Meses = acumulado12Centavos / 100;
  const acumuladoAnual = acumuladoAnualCentavos / 100;

  const escala = escalas.find((item) =>
    item.categoria === categoria &&
    item.vigencia_desde <= hoy &&
    (!item.vigencia_hasta || item.vigencia_hasta >= hoy)
  );
  const tope = escala ? Number(escala.tope_ingresos) : null;
  const topeCentavos = tope !== null ? aCentavos(tope) : 0;
  const porcentaje = topeCentavos > 0 ? (acumulado12Centavos / topeCentavos) * 100 : null;
  const restante = topeCentavos > 0
    ? Math.max(0, topeCentavos - acumulado12Centavos) / 100
    : null;

  const meses = Array.from({ length: 12 }, (_, index) => {
    const fecha = new Date(ahora.getFullYear(), ahora.getMonth() - (11 - index), 1);
    const clave = `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, "0")}`;
    const totalCentavos = valores
      .filter((ingreso) => ingreso.fecha.startsWith(clave))
      .reduce((sum, ingreso) => sum + ingreso.importeCentavos, 0);
    const total = totalCentavos / 100;
    return {
      clave,
      etiqueta: fecha.toLocaleDateString("es-AR", { month: "short", year: "2-digit" }),
      total,
    };
  });

  return {
    tope,
    acumulado12Meses,
    acumuladoAnual,
    restante,
    porcentaje: porcentaje === null ? null : Math.max(0, Math.min(100, porcentaje)),
    alerta: porcentaje !== null && porcentaje >= 100
      ? "limite"
      : porcentaje !== null && porcentaje >= 80
        ? "atencion"
        : null,
    meses,
  };
}

export function formatearARS(value: number): string {
  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    maximumFractionDigits: 2,
  }).format(value);
}

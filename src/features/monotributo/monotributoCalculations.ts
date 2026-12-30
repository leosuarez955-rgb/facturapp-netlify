import type { MonotributoEscala, MonotributoIngreso } from "./monotributoApi";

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

function fechaLocal(fecha: Date): string {
  const year = fecha.getFullYear();
  const month = String(fecha.getMonth() + 1).padStart(2, "0");
  const day = String(fecha.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function calcularResumenMonotributo(
  ingresos: MonotributoIngreso[],
  categoria: string | null,
  escalas: MonotributoEscala[],
  ahora = new Date(),
): MonotributoResumen {
  const hoy = fechaLocal(ahora);
  const inicio12 = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate());
  inicio12.setFullYear(inicio12.getFullYear() - 1);
  const desde12 = fechaLocal(inicio12);
  const inicioAnio = `${ahora.getFullYear()}-01-01`;

  const valores = ingresos.map((ingreso) => ({
    fecha: ingreso.fecha,
    importeCentavos: aCentavos(ingreso.importe_computable),
  })).filter((ingreso) =>
    ingreso.importeCentavos > 0 &&
    ingreso.fecha <= hoy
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
      .filter((ingreso) => ingreso.fecha.startsWith(clave) && ingreso.fecha >= desde12)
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
    porcentaje: porcentaje === null ? null : Math.min(100, porcentaje),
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

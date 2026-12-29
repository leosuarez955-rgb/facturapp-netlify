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
    importe: Number(ingreso.importe_computable),
  })).filter((ingreso) =>
    Number.isFinite(ingreso.importe) && ingreso.importe > 0 &&
    ingreso.fecha <= hoy
  );

  const acumulado12Meses = valores
    .filter((ingreso) => ingreso.fecha >= desde12)
    .reduce((total, ingreso) => total + ingreso.importe, 0);
  const acumuladoAnual = valores
    .filter((ingreso) => ingreso.fecha >= inicioAnio)
    .reduce((total, ingreso) => total + ingreso.importe, 0);

  const escala = escalas.find((item) =>
    item.categoria === categoria &&
    item.vigencia_desde <= hoy &&
    (!item.vigencia_hasta || item.vigencia_hasta >= hoy)
  );
  const tope = escala ? Number(escala.tope_ingresos) : null;
  const porcentaje = tope && Number.isFinite(tope) ? (acumulado12Meses / tope) * 100 : null;
  const restante = tope && Number.isFinite(tope) ? Math.max(0, tope - acumulado12Meses) : null;

  const meses = Array.from({ length: 12 }, (_, index) => {
    const fecha = new Date(ahora.getFullYear(), ahora.getMonth() - (11 - index), 1);
    const clave = `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, "0")}`;
    const total = valores
      .filter((ingreso) => ingreso.fecha.startsWith(clave) && ingreso.fecha >= desde12)
      .reduce((sum, ingreso) => sum + ingreso.importe, 0);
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

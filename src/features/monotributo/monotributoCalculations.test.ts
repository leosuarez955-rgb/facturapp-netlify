import { describe, expect, it } from "vitest";
import { calcularResumenMonotributo, obtenerProximaRecategorizacion, type MonotributoMovimientoCalculo } from "./monotributoCalculations";
import type { MonotributoEscala, MonotributoIngreso } from "./monotributoApi";

const escala: MonotributoEscala[] = [{
  categoria: "A",
  tope_ingresos: 1000,
  vigencia_desde: "2026-08-01",
  vigencia_hasta: null,
  estado: "activa",
}];

function ingreso(id: string, fecha: string, importe: number): MonotributoIngreso {
  return {
    id,
    emisor_id: "emisor-test",
    fecha,
    importe_computable: importe,
    descripcion: null,
    origen: "manual",
    created_at: fecha,
  };
}

describe("calcularResumenMonotributo", () => {
  const ahora = new Date(2026, 11, 29, 12);

  it("calcula saldo y alerta al alcanzar el 80 % del tope", () => {
    const resumen = calcularResumenMonotributo([
      ingreso("1", "2026-12-10", 500),
      ingreso("2", "2026-10-10", 300),
      ingreso("3", "2025-12-28", 150),
    ], "A", escala, ahora);

    expect(resumen.acumulado12Meses).toBe(800);
    expect(resumen.restante).toBe(200);
    expect(resumen.porcentaje).toBe(80);
    expect(resumen.alerta).toBe("atencion");
    expect(resumen.meses.reduce((sum, mes) => sum + mes.total, 0)).toBe(800);
  });

  it("no incluye ingresos anteriores a la ventana móvil ni fechas futuras", () => {
    const resumen = calcularResumenMonotributo([
      ingreso("1", "2026-12-10", 300),
      ingreso("2", "2025-12-28", 400),
      ingreso("3", "2027-01-02", 200),
    ], "A", escala, ahora);

    expect(resumen.acumulado12Meses).toBe(300);
    expect(resumen.acumuladoAnual).toBe(300);
  });

  it("cuenta los 12 meses hasta hoy; el gráfico muestra 12 meses calendario", () => {
    const resumen = calcularResumenMonotributo([
      ingreso("1", "2026-01-01", 100),
      ingreso("2", "2025-12-31", 900),
      ingreso("3", "2025-12-29", 500),
    ], "A", escala, ahora);

    expect(resumen.acumulado12Meses).toBe(1000);
    expect(resumen.meses).toHaveLength(12);
    expect(resumen.meses.reduce((sum, mes) => sum + mes.total, 0)).toBe(100);
    expect(resumen.meses[0].clave).toBe("2026-01");
    expect(resumen.meses[11].clave).toBe("2026-12");
  });

  it("usa el tope de la categoría guardada y alerta al llegar al 100 %", () => {
    const resumen = calcularResumenMonotributo([
      ingreso("1", "2026-12-10", 1000),
      ingreso("2", "2026-12-20", 50),
    ], "A", escala, ahora);

    expect(resumen.tope).toBe(1000);
    expect(resumen.restante).toBe(0);
    expect(resumen.porcentaje).toBe(100);
    expect(resumen.alerta).toBe("limite");
  });

  it("suma importes en centavos sin errores de precisión decimal", () => {
    const resumen = calcularResumenMonotributo([
      ingreso("1", "2026-12-10", 0.1),
      ingreso("2", "2026-12-11", 0.2),
    ], "A", [{
      ...escala[0],
      tope_ingresos: 0.3,
    }], ahora);

    expect(resumen.acumulado12Meses).toBe(0.3);
    expect(resumen.acumuladoAnual).toBe(0.3);
    expect(resumen.restante).toBe(0);
    expect(resumen.porcentaje).toBe(100);
    expect(resumen.meses.reduce((sum, mes) => sum + mes.total, 0)).toBe(0.3);
  });

  it("no calcula un tope si no hay categoría o escala vigente", () => {
    const sinCategoria = calcularResumenMonotributo([], null, escala, ahora);
    const sinVigencia = calcularResumenMonotributo([], "A", [{
      ...escala[0],
      vigencia_desde: "2027-01-01",
    }], ahora);

    expect(sinCategoria.tope).toBeNull();
    expect(sinVigencia.tope).toBeNull();
  });
});


describe("movimientos firmados de importación", () => {
  const ahora = new Date(2026, 11, 29, 12);

  function movimiento(
    fecha: string,
    importe: number,
    estado: MonotributoMovimientoCalculo["estado"] = "valido",
  ): MonotributoMovimientoCalculo {
    return { fecha, importe_computable: importe, estado };
  }

  it("suma facturas y notas de débito y resta notas de crédito", () => {
    const resumen = calcularResumenMonotributo([
      movimiento("2026-12-02", 100000),
      movimiento("2026-12-05", 20000),
      movimiento("2026-12-08", -15000),
    ], "A", escala, ahora);

    expect(resumen.acumulado12Meses).toBe(105000);
    expect(resumen.acumuladoAnual).toBe(105000);
    expect(resumen.meses.reduce((sum, mes) => sum + mes.total, 0)).toBe(105000);
  });

  it("excluye movimientos pendientes y conflictos del acumulado", () => {
    const resumen = calcularResumenMonotributo([
      movimiento("2026-12-02", 100000),
      movimiento("2026-12-05", -20000, "pendiente_revision"),
      movimiento("2026-12-08", 50000, "conflicto"),
    ], "A", escala, ahora);

    expect(resumen.acumulado12Meses).toBe(100000);
  });

  it("no altera el comportamiento de los ingresos manuales positivos", () => {
    const resumen = calcularResumenMonotributo([
      ingreso("manual-1", "2026-12-02", 100000),
    ], "A", escala, ahora);

    expect(resumen.acumulado12Meses).toBe(100000);
  });
});

describe("obtenerProximaRecategorizacion", () => {
  it("calcula el próximo vencimiento de febrero desde diciembre", () => {
    expect(obtenerProximaRecategorizacion(new Date(2026, 11, 29, 12))).toEqual({
      fecha: "2027-02-05",
      mes: "febrero",
      diasRestantes: 38,
    });
  });

  it("considera el propio día 5 como fecha límite", () => {
    expect(obtenerProximaRecategorizacion(new Date(2027, 1, 5, 12))).toEqual({
      fecha: "2027-02-05",
      mes: "febrero",
      diasRestantes: 0,
    });
  });

  it("pasa al período de agosto después del vencimiento de febrero", () => {
    expect(obtenerProximaRecategorizacion(new Date(2027, 1, 6, 12))).toEqual({
      fecha: "2027-08-05",
      mes: "agosto",
      diasRestantes: 180,
    });
  });

  it("pasa a febrero del año siguiente después del vencimiento de agosto", () => {
    expect(obtenerProximaRecategorizacion(new Date(2027, 7, 6, 12))).toEqual({
      fecha: "2028-02-05",
      mes: "febrero",
      diasRestantes: 183,
    });
  });
});

import { describe, expect, it } from "vitest";
import { calcularResumenMonotributo, periodoMargen, periodoRecategorizacion } from "./monotributoCalculations";

const dia = (y: number, m: number, d: number) => new Date(y, m - 1, d);

describe("periodo de margen", () => {
  it("cuenta 12 meses hasta hoy", () => {
    expect(periodoMargen(dia(2027, 1, 5))).toEqual({ desde: "2026-01-06", hasta: "2027-01-05" });
    expect(periodoMargen(dia(2028, 2, 29)).desde).toBe("2027-03-01");
  });
  it("incluye el primer dia, excluye el anterior y resta notas de credito", () => {
    const r = calcularResumenMonotributo([
      { fecha: "2026-01-05", importe_computable: 999 },
      { fecha: "2026-01-06", importe_computable: 100.10 },
      { fecha: "2026-12-01", importe_computable: -0.10 },
    ], "A", [], dia(2027, 1, 5));
    expect(r.acumulado12Meses).toBe(100);
  });
});

describe("periodo de recategorizacion", () => {
  it.each([
    [dia(2026, 12, 30), "2026-01-01", "2026-12-31"],
    [dia(2027, 2, 5), "2026-01-01", "2026-12-31"],
    [dia(2027, 2, 6), "2026-07-01", "2027-06-30"],
    [dia(2027, 8, 5), "2026-07-01", "2027-06-30"],
    [dia(2027, 8, 6), "2027-01-01", "2027-12-31"],
  ])("%s", (hoy, desde, hasta) => {
    expect(periodoRecategorizacion(hoy)).toEqual({ desde, hasta });
  });
});


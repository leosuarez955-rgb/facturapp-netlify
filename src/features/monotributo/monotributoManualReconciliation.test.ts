import { describe, expect, it } from "vitest";
import { conciliarIngresosManuales } from "./monotributoManualReconciliation";

const manual = [{ id: "m1", importeComputable: 100000 }];
const fiscal = [{ claveFiscal: "cuit|1|11|1", importeComputable: 80000, estado: "emitida" as const }];

describe("conciliarIngresosManuales", () => {
  it("resta del manual solo el importe explícitamente vinculado", () => {
    const result = conciliarIngresosManuales(manual, fiscal, [
      { ingresoManualId: "m1", claveFiscal: "cuit|1|11|1", importeReemplazado: 80000 },
    ]);
    expect(result.valida).toBe(true);
    expect(result.residualesPorIngreso.get("m1")).toBe(20000);
  });

  it("permite repartir una carga manual entre varios comprobantes", () => {
    const result = conciliarIngresosManuales(manual, [
      fiscal[0],
      { claveFiscal: "cuit|1|11|2", importeComputable: 30000, estado: "valido" },
    ], [
      { ingresoManualId: "m1", claveFiscal: "cuit|1|11|1", importeReemplazado: 60000 },
      { ingresoManualId: "m1", claveFiscal: "cuit|1|11|2", importeReemplazado: 40000 },
    ]);
    expect(result.valida).toBe(true);
    expect(result.residualesPorIngreso.get("m1")).toBe(0);
  });

  it("rechaza vínculos que superan el ingreso manual", () => {
    const result = conciliarIngresosManuales(manual, fiscal, [
      { ingresoManualId: "m1", claveFiscal: "cuit|1|11|1", importeReemplazado: 100000.01 },
    ]);
    expect(result.valida).toBe(false);
    expect(result.motivos).toContain("Los vínculos superan el importe de una carga manual.");
  });

  it("rechaza vínculos que superan el comprobante fiscal", () => {
    const result = conciliarIngresosManuales(
      [{ id: "m1", importeComputable: 120000 }],
      fiscal,
      [{ ingresoManualId: "m1", claveFiscal: "cuit|1|11|1", importeReemplazado: 100000 }],
    );
    expect(result.valida).toBe(false);
    expect(result.motivos).toContain("Los vínculos superan el importe del comprobante fiscal.");
  });

  it("rechaza comprobantes pendientes y vínculos duplicados", () => {
    const pending = [{ ...fiscal[0], estado: "pendiente_verificacion" as const }];
    const result = conciliarIngresosManuales(manual, pending, [
      { ingresoManualId: "m1", claveFiscal: "cuit|1|11|1", importeReemplazado: 100 },
      { ingresoManualId: "m1", claveFiscal: "cuit|1|11|1", importeReemplazado: 100 },
    ]);
    expect(result.valida).toBe(false);
    expect(result.motivos).toContain("Hay comprobantes fiscales no confirmados, duplicados o con importe inválido para vincular.");
  });

  it("rechaza acumulaciones de vínculos que exceden el rango numérico seguro", () => {
    const importe = "999999999999.99";
    const ingresos = Array.from({ length: 100 }, (_, index) => ({
      id: `m${index}`,
      importeComputable: importe,
    }));
    const result = conciliarIngresosManuales(ingresos, [
      { claveFiscal: "cuit|1|11|1", importeComputable: importe, estado: "emitida" },
    ], ingresos.map((item) => ({
      ingresoManualId: item.id,
      claveFiscal: "cuit|1|11|1",
      importeReemplazado: importe,
    })));
    expect(result.valida).toBe(false);
    expect(result.motivos).toContain("La suma de vínculos excede el rango numérico seguro.");
  });

  it("rechaza importes con precisión superior a dos decimales", () => {
    const result = conciliarIngresosManuales(
      [{ id: "m1", importeComputable: 100.123 }],
      fiscal,
      [],
    );
    expect(result.valida).toBe(false);
    expect(result.residualesPorIngreso.size).toBe(0);
  });
});

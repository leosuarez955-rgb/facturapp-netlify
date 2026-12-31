import { describe, expect, it } from "vitest";
import type { FacturaEmitida } from "../../lib/chat";
import { adaptarFacturasInternas } from "./misComprobantesInternalAdapter";

const base: FacturaEmitida = {
  tipo_comprobante: "11",
  punto_venta: 1,
  numero_comprobante: 25,
  fecha_emision: "2026-12-10",
  importe_total: "100000.00",
  estado: "emitida",
};

describe("adaptarFacturasInternas", () => {
  it("construye la clave fiscal y conserva una emisión confirmada", () => {
    expect(adaptarFacturasInternas([base], "20-12345678-9")).toEqual({
      completa: true,
      comprobantes: [{
        claveFiscal: "20123456789|1|11|25",
        fecha: "2026-12-10",
        tipoComprobante: 11,
        importeComputable: 100000,
        estado: "emitida",
      }],
    });
  });

  it("reconoce etiquetas explícitas de comprobantes C", () => {
    const result = adaptarFacturasInternas([
      { ...base, tipo_comprobante: "Nota de Débito C", numero_comprobante: 26 },
      { ...base, tipo_comprobante: "Nota de Crédito C", numero_comprobante: 27 },
    ], "20123456789");
    expect(result.completa).toBe(true);
    expect(result.comprobantes.map((item) => item.tipoComprobante)).toEqual([12, 13]);
  });

  it("no eleva estados desconocidos a emisión confirmada", () => {
    const result = adaptarFacturasInternas([{ ...base, estado: "procesando" }], "20123456789");
    expect(result.comprobantes[0].estado).toBe("otro");
  });

  it("conserva el estado pendiente de verificación", () => {
    const result = adaptarFacturasInternas([{ ...base, estado: "pendiente_verificacion" }], "20123456789");
    expect(result.comprobantes[0].estado).toBe("pendiente_verificacion");
  });

  it("excluye registros con identidad o importes ambiguos", () => {
    const result = adaptarFacturasInternas([
      { ...base, tipo_comprobante: "Factura A" },
      { ...base, fecha_emision: "10/12/2026" },
      { ...base, punto_venta: 0 },
      { ...base, importe_total: "100.000,00" },
    ], "20123456789");
    expect(result.comprobantes).toEqual([]);
    expect(result.completa).toBe(false);
  });

  it("no adapta registros si el CUIT del emisor no es válido", () => {
    expect(adaptarFacturasInternas([base], "123")).toEqual({ comprobantes: [], completa: false });
  });

  it("marca incompleto el historial si encuentra un tipo interno no reconocido", () => {
    const result = adaptarFacturasInternas([
      base,
      { ...base, tipo_comprobante: "Factura A", numero_comprobante: 26 },
    ], "20123456789");
    expect(result.comprobantes).toHaveLength(1);
    expect(result.completa).toBe(false);
  });
});

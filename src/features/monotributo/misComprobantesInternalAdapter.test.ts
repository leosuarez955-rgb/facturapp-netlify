import { describe, expect, it } from "vitest";
import type { FacturaEmitida } from "../../lib/chat";
import { adaptarFacturasInternas } from "./misComprobantesInternalAdapter";
import { conciliarComprobantesImportados } from "./misComprobantesReconciliation";

const base: FacturaEmitida = {
  tipo_operacion: "factura",
  tipo_comprobante: "C",
  punto_venta: 1,
  numero_comprobante: 25,
  fecha_emision: "2026-12-10",
  importe_total: "100000.00",
  estado: "emitida",
};

describe("adaptarFacturasInternas", () => {
  it("interpreta el contrato real de chat-api para una Factura C", () => {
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

  it("mapea notas de débito y crédito C usando tipo_operacion", () => {
    const result = adaptarFacturasInternas([
      { ...base, tipo_operacion: "nota_debito", numero_comprobante: 26 },
      { ...base, tipo_operacion: "nota_credito", numero_comprobante: 27 },
    ], "20123456789");
    expect(result.completa).toBe(true);
    expect(result.comprobantes.map((item) => item.tipoComprobante)).toEqual([12, 13]);
    expect(result.comprobantes.map((item) => item.importeComputable)).toEqual([100000, -100000]);
  });

  it("mantiene compatibilidad con códigos ARCA y etiquetas explícitas", () => {
    const result = adaptarFacturasInternas([
      { ...base, tipo_comprobante: "12", numero_comprobante: 26 },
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
      { ...base, tipo_comprobante: "A" },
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

  it("marca incompleto el historial si encuentra un tipo u operación no reconocidos", () => {
    const result = adaptarFacturasInternas([
      base,
      { ...base, tipo_comprobante: "A", numero_comprobante: 26 },
      { ...base, tipo_operacion: "otro", numero_comprobante: 27 },
    ], "20123456789");
    expect(result.comprobantes).toHaveLength(1);
    expect(result.completa).toBe(false);
  });

  it("considera completo un historial paginado que no alcanza el tope de seguridad", () => {
    const result = adaptarFacturasInternas(
      Array.from({ length: 4999 }, (_, index) => ({ ...base, numero_comprobante: index + 1 })),
      "20123456789",
    );
    expect(result.comprobantes).toHaveLength(4999);
    expect(result.completa).toBe(true);
  });

  it("no considera completo un historial que alcanza el tope de 5.000 filas", () => {
    const result = adaptarFacturasInternas(
      Array.from({ length: 5000 }, (_, index) => ({ ...base, numero_comprobante: index + 1 })),
      "20123456789",
    );
    expect(result.comprobantes).toHaveLength(5000);
    expect(result.completa).toBe(false);
  });

  it("no adapta importes internos con precisión insegura o más de dos decimales", () => {
    const result = adaptarFacturasInternas([
      { ...base, importe_total: "90071992547410.00" },
      { ...base, numero_comprobante: 26, importe_total: "100.123" },
    ], "20123456789");
    expect(result.comprobantes).toEqual([]);
    expect(result.completa).toBe(false);
  });

  it("reconcilia una Nota de Crédito C interna con importe negativo", () => {
    const notaInterna = adaptarFacturasInternas([
      { ...base, tipo_operacion: "nota_credito", numero_comprobante: 27 },
    ], "20123456789");
    const notaImportada = {
      claveFiscal: "20123456789|1|13|27",
      fecha: "2026-12-10",
      tipoComprobante: 13 as const,
      importeOriginal: 100000,
      importeComputable: -100000,
      estado: "valido" as const,
      observaciones: [],
    };
    const resultado = conciliarComprobantesImportados([notaImportada], notaInterna.comprobantes);
    expect(resultado[0].resultado).toBe("coincide_facturapp");
  });

  it("no vuelve a computar una Factura C ya confirmada en FacturApp", () => {
    const historial = adaptarFacturasInternas([base], "20123456789");
    const filas = [{
      claveFiscal: "20123456789|1|11|25",
      fecha: "2026-12-10",
      tipoComprobante: 11 as const,
      importeOriginal: 100000,
      importeComputable: 100000,
      estado: "valido" as const,
      observaciones: [],
    }];
    const resultado = conciliarComprobantesImportados(filas, historial.comprobantes);
    expect(resultado[0].resultado).toBe("coincide_facturapp");
  });
});

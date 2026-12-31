import { describe, expect, it } from "vitest";
import { normalizarFilaMisComprobantes, type MisComprobantesFila } from "./misComprobantesNormalization";
import { conciliarComprobantesImportados } from "./misComprobantesReconciliation";

const base: MisComprobantesFila = {
  cuitEmisor: "20123456789",
  fecha: "10/12/2026",
  tipoComprobante: 11,
  puntoVenta: 1,
  numeroDesde: 25,
  numeroHasta: 25,
  moneda: "$",
  importeTotal: 100000,
};

const normalizar = (cambios: Partial<MisComprobantesFila> = {}) =>
  normalizarFilaMisComprobantes({ ...base, ...cambios }, new Date(2026, 11, 30, 12));

describe("conciliarComprobantesImportados", () => {
  it("clasifica una fila nueva y una repetición idéntica del archivo", () => {
    const result = conciliarComprobantesImportados([normalizar(), normalizar()]);
    expect(result.map((item) => item.resultado)).toEqual(["nuevo", "duplicado_en_archivo"]);
  });

  it("marca todas las filas de una identidad inconsistente, incluida la primera", () => {
    const result = conciliarComprobantesImportados([
      normalizar(),
      normalizar({ importeTotal: 110000 }),
    ]);
    expect(result.map((item) => item.resultado)).toEqual(["conflicto", "conflicto"]);
  });

  it("marca también la fila válida si otra fila de la misma identidad requiere revisión", () => {
    const result = conciliarComprobantesImportados([
      normalizar(),
      normalizar({ moneda: "USD" }),
    ]);
    expect(result.map((item) => item.resultado)).toEqual(["conflicto", "conflicto"]);
  });

  it("reconoce una coincidencia interna emitida sin duplicar", () => {
    const movimiento = normalizar();
    const result = conciliarComprobantesImportados([movimiento], [{
      claveFiscal: movimiento.claveFiscal!,
      fecha: movimiento.fecha!,
      tipoComprobante: 11,
      importeComputable: 100000,
      estado: "emitida",
    }]);
    expect(result[0].resultado).toBe("coincide_facturapp");
  });

  it("no trata una coincidencia pendiente como emisión confirmada", () => {
    const movimiento = normalizar();
    const result = conciliarComprobantesImportados([movimiento], [{
      claveFiscal: movimiento.claveFiscal!,
      fecha: movimiento.fecha!,
      tipoComprobante: 11,
      importeComputable: 100000,
      estado: "pendiente_verificacion",
    }]);
    expect(result[0].resultado).toBe("pendiente_facturapp");
  });

  it("marca conflicto ante diferencias con el registro interno", () => {
    const movimiento = normalizar();
    const result = conciliarComprobantesImportados([movimiento], [{
      claveFiscal: movimiento.claveFiscal!,
      fecha: movimiento.fecha!,
      tipoComprobante: 11,
      importeComputable: 99000,
      estado: "emitida",
    }]);
    expect(result[0].resultado).toBe("conflicto");
  });

  it("excluye filas que ya requieren revisión", () => {
    const movimiento = normalizar({ moneda: "USD" });
    const result = conciliarComprobantesImportados([movimiento]);
    expect(result[0].resultado).toBe("pendiente_revision");
  });
});

import { describe, expect, it } from "vitest";
import { normalizarFilaMisComprobantes, type MisComprobantesFila } from "./misComprobantesNormalization";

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

describe("normalizarFilaMisComprobantes", () => {
  const hoy = new Date(2026, 11, 30, 12);

  it("normaliza Factura C y Nota de Débito C como importes positivos", () => {
    const factura = normalizarFilaMisComprobantes(base, hoy);
    const debito = normalizarFilaMisComprobantes({
      ...base,
      tipoComprobante: 12,
      numeroDesde: 26,
      numeroHasta: 26,
      importeTotal: 20000,
    }, hoy);

    expect(factura.estado).toBe("valido");
    expect(factura.importeComputable).toBe(100000);
    expect(debito.importeComputable).toBe(20000);
  });

  it("deja las Notas de Crédito C pendientes hasta validar su comprobante asociado", () => {
    const notaCreditoPositiva = normalizarFilaMisComprobantes({
      ...base,
      tipoComprobante: 13,
      importeTotal: 15000,
    }, hoy);
    const notaCreditoNegativa = normalizarFilaMisComprobantes({
      ...base,
      tipoComprobante: 13,
      importeTotal: -15000,
    }, hoy);

    expect(notaCreditoPositiva.estado).toBe("pendiente_revision");
    expect(notaCreditoPositiva.importeComputable).toBeNull();
    expect(notaCreditoNegativa.estado).toBe("pendiente_revision");
    expect(notaCreditoNegativa.importeComputable).toBeNull();
    expect(notaCreditoPositiva.observaciones[0]).toContain("requiere asociar");
  });

  it("marca para revisión rangos, moneda extranjera e importes negativos de factura", () => {
    const rango = normalizarFilaMisComprobantes({ ...base, numeroHasta: 26 }, hoy);
    const moneda = normalizarFilaMisComprobantes({ ...base, moneda: "USD" }, hoy);
    const importeNegativo = normalizarFilaMisComprobantes({ ...base, importeTotal: -1000 }, hoy);

    expect(rango.estado).toBe("pendiente_revision");
    expect(rango.importeComputable).toBeNull();
    expect(moneda.estado).toBe("pendiente_revision");
    expect(moneda.importeComputable).toBeNull();
    expect(importeNegativo.estado).toBe("pendiente_revision");
  });

  it("deja para revisión importes con más de dos decimales", () => {
    const result = normalizarFilaMisComprobantes({ ...base, importeTotal: 100.123 }, hoy);
    expect(result.estado).toBe("pendiente_revision");
    expect(result.importeComputable).toBeNull();
    expect(result.observaciones).toContain("El importe tiene más de dos decimales y requiere revisión.");
  });

  it("rechaza importes que exceden la precisión segura en centavos", () => {
    const result = normalizarFilaMisComprobantes({
      ...base,
      importeTotal: Number.MAX_SAFE_INTEGER,
    }, hoy);
    expect(result.estado).toBe("pendiente_revision");
    expect(result.importeComputable).toBeNull();
    expect(result.observaciones).toContain("El importe excede el rango de precisión segura y requiere revisión.");
  });

  it("rechaza fechas imposibles, futuras e identidades incompletas", () => {
    const fechaImposible = normalizarFilaMisComprobantes({ ...base, fecha: "31/02/2026" }, hoy);
    const fechaFutura = normalizarFilaMisComprobantes({ ...base, fecha: "31/12/2026" }, hoy);
    const cuitInvalido = normalizarFilaMisComprobantes({ ...base, cuitEmisor: "123" }, hoy);

    expect(fechaImposible.fecha).toBeNull();
    expect(fechaFutura.estado).toBe("pendiente_revision");
    expect(cuitInvalido.claveFiscal).toBeNull();
  });

  it("genera identidad con CUIT, punto de venta, código ARCA y número", () => {
    const result = normalizarFilaMisComprobantes(base, hoy);
    expect(result.claveFiscal).toBe("20123456789|1|11|25");
  });
});

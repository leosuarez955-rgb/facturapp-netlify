import { describe, expect, it } from "vitest";
import { normalizarFilaMisComprobantes, type MisComprobantesFila } from "./misComprobantesNormalization";
import { validarAsociacionesNotasCredito } from "./misComprobantesCreditNotes";

const base: MisComprobantesFila = {
  cuitEmisor: "20123456789",
  fecha: "10/12/2026",
  tipoComprobante: 11,
  puntoVenta: 1,
  numeroDesde: 25,
  numeroHasta: 25,
  moneda: "$",
  importeTotal: 100,
};

const normalizar = (cambios: Partial<MisComprobantesFila> = {}) =>
  normalizarFilaMisComprobantes({ ...base, ...cambios }, new Date(2026, 11, 30, 12));

const claveFactura = "20123456789|1|11|25";
const claveNota1 = "20123456789|1|13|26";
const claveNota2 = "20123456789|1|13|27";

describe("validarAsociacionesNotasCredito", () => {
  it("no computa notas de crédito si no se confirmó cobertura completa", () => {
    const factura = normalizar();
    const nota = normalizar({ tipoComprobante: 13, numeroDesde: 26, numeroHasta: 26, importeTotal: 30 });
    const result = validarAsociacionesNotasCredito([factura, nota], [{
      claveNotaCredito: claveNota1,
      claveComprobanteOriginal: claveFactura,
      importeAplicadoCentavos: 3000,
    }], false);

    expect(result[1].estado).toBe("pendiente_revision");
    expect(result[1].importeComputable).toBeNull();
  });

  it("habilita una NC cuando está asociada a una factura anterior y el importe coincide", () => {
    const factura = normalizar();
    const nota = normalizar({ tipoComprobante: 13, numeroDesde: 26, numeroHasta: 26, importeTotal: 30 });
    const result = validarAsociacionesNotasCredito([factura, nota], [{
      claveNotaCredito: claveNota1,
      claveComprobanteOriginal: claveFactura,
      importeAplicadoCentavos: 3000,
    }], true);

    expect(result[1].estado).toBe("valido");
    expect(result[1].importeComputable).toBe(-30);
  });

  it("no permite que las notas de crédito acumuladas superen la factura original", () => {
    const factura = normalizar();
    const nota1 = normalizar({ tipoComprobante: 13, numeroDesde: 26, numeroHasta: 26, importeTotal: 60 });
    const nota2 = normalizar({ tipoComprobante: 13, numeroDesde: 27, numeroHasta: 27, importeTotal: 50 });
    const result = validarAsociacionesNotasCredito([factura, nota1, nota2], [
      { claveNotaCredito: claveNota1, claveComprobanteOriginal: claveFactura, importeAplicadoCentavos: 6000 },
      { claveNotaCredito: claveNota2, claveComprobanteOriginal: claveFactura, importeAplicadoCentavos: 5000 },
    ], true);

    expect(result[1].estado).toBe("pendiente_revision");
    expect(result[2].estado).toBe("pendiente_revision");
    expect(result[1].observaciones.join(" ")).toContain("supera el importe");
    expect(result[2].observaciones.join(" ")).toContain("supera el importe");
  });

  it("exige que la suma asignada coincida con el total de la NC", () => {
    const factura = normalizar();
    const nota = normalizar({ tipoComprobante: 13, numeroDesde: 26, numeroHasta: 26, importeTotal: 30 });
    const result = validarAsociacionesNotasCredito([factura, nota], [{
      claveNotaCredito: claveNota1,
      claveComprobanteOriginal: claveFactura,
      importeAplicadoCentavos: 2900,
    }], true);

    expect(result[1].estado).toBe("pendiente_revision");
    expect(result[1].importeComputable).toBeNull();
    expect(result[1].observaciones.join(" ")).toContain("coincidir exactamente");
  });

  it("exige que todas las NC del archivo estén asociadas antes de validar cualquiera", () => {
    const factura = normalizar();
    const nota1 = normalizar({ tipoComprobante: 13, numeroDesde: 26, numeroHasta: 26, importeTotal: 20 });
    const nota2 = normalizar({ tipoComprobante: 13, numeroDesde: 27, numeroHasta: 27, importeTotal: 10 });
    const result = validarAsociacionesNotasCredito([factura, nota1, nota2], [{
      claveNotaCredito: claveNota1,
      claveComprobanteOriginal: claveFactura,
      importeAplicadoCentavos: 2000,
    }], true);

    expect(result[1].estado).toBe("pendiente_revision");
    expect(result[2].estado).toBe("pendiente_revision");
    expect(result[1].importeComputable).toBeNull();
  });

  it("permite distribuir una NC entre dos originales cuando la suma coincide", () => {
    const factura1 = normalizar();
    const factura2 = normalizar({ numeroDesde: 24, importeTotal: 80 });
    const nota = normalizar({ tipoComprobante: 13, numeroDesde: 26, numeroHasta: 26, importeTotal: 70 });
    const result = validarAsociacionesNotasCredito([factura1, factura2, nota], [
      { claveNotaCredito: claveNota1, claveComprobanteOriginal: claveFactura, importeAplicadoCentavos: 3000 },
      { claveNotaCredito: claveNota1, claveComprobanteOriginal: "20123456789|1|11|24", importeAplicadoCentavos: 4000 },
    ], true);

    expect(result[2].estado).toBe("valido");
    expect(result[2].importeComputable).toBe(-70);
  });

  it("rechaza asignar dos veces la misma factura a una misma NC", () => {
    const factura = normalizar();
    const nota = normalizar({ tipoComprobante: 13, numeroDesde: 26, numeroHasta: 26, importeTotal: 60 });
    const result = validarAsociacionesNotasCredito([factura, nota], [
      { claveNotaCredito: claveNota1, claveComprobanteOriginal: claveFactura, importeAplicadoCentavos: 3000 },
      { claveNotaCredito: claveNota1, claveComprobanteOriginal: claveFactura, importeAplicadoCentavos: 3000 },
    ], true);

    expect(result[1].estado).toBe("pendiente_revision");
    expect(result[1].observaciones.join(" ")).toContain("más de una vez");
  });

  it("rechaza asociaciones con un emisor distinto o con una factura posterior", () => {
    const factura = normalizar();
    const nota = normalizar({ tipoComprobante: 13, numeroDesde: 26, numeroHasta: 26, importeTotal: 30 });
    const otroEmisor = normalizar({ cuitEmisor: "20987654321", numeroDesde: 28, numeroHasta: 28 });
    const posterior = normalizar({ fecha: "11/12/2026", numeroDesde: 29, numeroHasta: 29 });
    const result = validarAsociacionesNotasCredito([factura, nota, otroEmisor, posterior], [
      { claveNotaCredito: claveNota1, claveComprobanteOriginal: otroEmisor.claveFiscal!, importeAplicadoCentavos: 1500 },
      { claveNotaCredito: claveNota1, claveComprobanteOriginal: posterior.claveFiscal!, importeAplicadoCentavos: 1500 },
    ], true);

    expect(result[1].estado).toBe("pendiente_revision");
    expect(result[1].importeComputable).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { normalizarFilaMisComprobantes, type MisComprobantesFila } from "./misComprobantesNormalization";
import { evaluarCoberturaMisComprobantes } from "./misComprobantesCoverage";
import { validarAsociacionesNotasCredito } from "./misComprobantesCreditNotes";
import { conciliarComprobantesImportados } from "./misComprobantesReconciliation";
import type { ComprobanteInternoConciliacion } from "./misComprobantesReconciliation";

const hoy = new Date(2026, 11, 30, 12);
const rango = { desde: "2026-01-01", hasta: "2026-12-30" };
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

function fila(cambios: Partial<MisComprobantesFila> = {}) {
  return normalizarFilaMisComprobantes({ ...base, ...cambios }, hoy);
}

const claveFactura = "20123456789|1|11|25";
const claveDebito = "20123456789|1|12|26";
const claveCredito = "20123456789|1|13|27";

function candidatos(movimientos: ReturnType<typeof fila>[], internos: ComprobanteInternoConciliacion[] = []) {
  const cobertura = evaluarCoberturaMisComprobantes(rango, rango, movimientos, hoy);
  const validados = validarAsociacionesNotasCredito(movimientos, [{
    claveNotaCredito: claveCredito,
    claveComprobanteOriginal: claveFactura,
    importeAplicadoCentavos: 1500000,
  }], cobertura.completa);
  const conciliacion = conciliarComprobantesImportados(validados, internos);
  return {
    cobertura,
    conciliacion,
    total: conciliacion
      .filter((item) => item.resultado === "nuevo" && item.movimiento.estado === "valido")
      .reduce((sum, item) => sum + (item.movimiento.importeComputable ?? 0), 0),
  };
}

describe("pipeline sintético de importación de Mis Comprobantes", () => {
  const movimientos = [
    fila(),
    fila({ tipoComprobante: 12, numeroDesde: 26, numeroHasta: 26, importeTotal: 20000 }),
    fila({ tipoComprobante: 13, numeroDesde: 27, numeroHasta: 27, importeTotal: 15000 }),
  ];

  it("integra cobertura, asociación NC, conciliación y neto candidato", () => {
    const result = candidatos(movimientos);
    expect(result.cobertura.completa).toBe(true);
    expect(result.conciliacion.map((item) => item.resultado)).toEqual(["nuevo", "nuevo", "nuevo"]);
    expect(result.conciliacion[2].movimiento.importeComputable).toBe(-15000);
    expect(result.total).toBe(105000);
  });

  it("no resta NC cuando el período declarado no cubre el requerido", () => {
    const parcial = movimientos.map((item) => item);
    const cobertura = evaluarCoberturaMisComprobantes(
      { desde: "2026-07-01", hasta: "2026-12-30" },
      rango,
      parcial,
      hoy,
    );
    const validados = validarAsociacionesNotasCredito(parcial, [{
      claveNotaCredito: claveCredito,
      claveComprobanteOriginal: claveFactura,
      importeAplicadoCentavos: 1500000,
    }], cobertura.completa);
    const conciliacion = conciliarComprobantesImportados(validados);
    const total = conciliacion
      .filter((item) => item.resultado === "nuevo" && item.movimiento.estado === "valido")
      .reduce((sum, item) => sum + (item.movimiento.importeComputable ?? 0), 0);

    expect(cobertura.completa).toBe(false);
    expect(conciliacion[2].resultado).toBe("pendiente_revision");
    expect(total).toBe(120000);
  });

  it("no resta una NC cuyo importe excede el comprobante original", () => {
    const factura = fila();
    const nota = fila({ tipoComprobante: 13, numeroDesde: 27, numeroHasta: 27, importeTotal: 110000 });
    const cobertura = evaluarCoberturaMisComprobantes(rango, rango, [factura, nota], hoy);
    const validados = validarAsociacionesNotasCredito([factura, nota], [{
      claveNotaCredito: claveCredito,
      claveComprobanteOriginal: claveFactura,
      importeAplicadoCentavos: 11000000,
    }], cobertura.completa);
    const conciliacion = conciliarComprobantesImportados(validados);
    expect(conciliacion[1].resultado).toBe("pendiente_revision");
    expect(conciliacion[1].movimiento.importeComputable).toBeNull();
    expect(conciliacion[0].movimiento.importeComputable).toBe(100000);
  });

  it("no vuelve a sumar la factura interna coincidente, pero sí computa la NC nueva", () => {
    const internos: ComprobanteInternoConciliacion[] = [{
      claveFiscal: claveFactura,
      fecha: "2026-12-10",
      tipoComprobante: 11,
      importeComputable: 100000,
      estado: "emitida",
    }];
    const result = candidatos(movimientos, internos);
    expect(result.conciliacion.map((item) => item.resultado)).toEqual([
      "coincide_facturapp",
      "nuevo",
      "nuevo",
    ]);
    expect(result.total).toBe(5000);
  });
});

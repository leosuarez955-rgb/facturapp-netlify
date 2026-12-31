import { describe, expect, it } from "vitest";
import { normalizarFilaMisComprobantes, type MisComprobantesFila } from "./misComprobantesNormalization";
import { evaluarCoberturaMisComprobantes } from "./misComprobantesCoverage";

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

const requerido = { desde: "2025-12-31", hasta: "2026-12-30" };
const hoy = new Date(2026, 11, 30, 12);

describe("evaluarCoberturaMisComprobantes", () => {
  it("no infiere cobertura completa a partir de las fechas observadas", () => {
    const result = evaluarCoberturaMisComprobantes(null, requerido, [
      normalizar({ fecha: "31/12/2025" }),
      normalizar({ fecha: "30/12/2026", numeroDesde: 26, numeroHasta: 26 }),
    ], hoy);

    expect(result.completa).toBe(false);
    expect(result.rangoObservado).toEqual(requerido);
    expect(result.observaciones.join(" ")).toContain("Falta informar el período exacto");
  });

  it("acepta un período declarado que cubre todo el rango requerido", () => {
    const result = evaluarCoberturaMisComprobantes(requerido, requerido, [
      normalizar({ fecha: "31/12/2025" }),
      normalizar({ fecha: "30/12/2026", numeroDesde: 26, numeroHasta: 26 }),
    ], hoy);

    expect(result.completa).toBe(true);
    expect(result.observaciones).toEqual([]);
  });

  it("marca cobertura parcial si el rango declarado empieza o termina tarde", () => {
    const result = evaluarCoberturaMisComprobantes(
      { desde: "2026-01-01", hasta: "2026-12-30" },
      requerido,
      [normalizar()],
      hoy,
    );

    expect(result.completa).toBe(false);
    expect(result.observaciones.join(" ")).toContain("no cubre todo el período requerido");
  });

  it("considera completa la descarga sin comprobantes si el rango declarado cubre el período", () => {
    const result = evaluarCoberturaMisComprobantes(requerido, requerido, [], hoy);

    expect(result.completa).toBe(true);
    expect(result.rangoObservado).toBeNull();
  });

  it("rechaza filas con fecha inválida porque impiden comprobar cobertura", () => {
    const result = evaluarCoberturaMisComprobantes(requerido, requerido, [
      normalizar({ fecha: "31/02/2026" }),
    ], hoy);

    expect(result.completa).toBe(false);
    expect(result.observaciones.join(" ")).toContain("filas sin fecha válida");
  });

  it("detecta comprobantes fuera del rango declarado y fechas futuras", () => {
    const fuera = evaluarCoberturaMisComprobantes(
      requerido,
      requerido,
      [normalizar({ fecha: "31/12/2026" })],
      hoy,
    );
    const futuro = evaluarCoberturaMisComprobantes(
      { desde: requerido.desde, hasta: "2027-01-01" },
      requerido,
      [],
      hoy,
    );

    expect(fuera.completa).toBe(false);
    expect(fuera.observaciones.join(" ")).toContain("fuera del período declarado");
    expect(futuro.completa).toBe(false);
    expect(futuro.observaciones.join(" ")).toContain("fecha futura");
  });

  it("rechaza rangos declarados con fechas imposibles o invertidas", () => {
    const imposible = evaluarCoberturaMisComprobantes(
      { desde: "2026-02-31", hasta: "2026-12-30" },
      requerido,
      [],
      hoy,
    );
    const invertido = evaluarCoberturaMisComprobantes(
      { desde: "2026-12-30", hasta: "2026-01-01" },
      requerido,
      [],
      hoy,
    );

    expect(imposible.completa).toBe(false);
    expect(invertido.completa).toBe(false);
  });
});

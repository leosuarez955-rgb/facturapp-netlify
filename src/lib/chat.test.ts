import { describe, expect, it } from "vitest";
import { mensajeModoBorrador, numeroARS, textoSeguro } from "./chat";
import * as chatApi from "./chat";

describe("normalización defensiva de datos del chat", () => {
  it("no convierte objetos inesperados en texto", () => {
    expect(textoSeguro({ error: "x" }, "Respuesta inválida")).toBe("Respuesta inválida");
    expect(textoSeguro(null, "")).toBe("");
    expect(textoSeguro("Listo")).toBe("Listo");
    expect(mensajeModoBorrador("Para poder emitir una factura C, falta el CUIT."))
      .toBe("Para poder preparar el borrador de factura C, falta el CUIT.");
    expect(mensajeModoBorrador("El borrador está listo.")).toBe("El borrador está listo.");
  });
  it("formatea importes finitos y rechaza valores inválidos", () => {
    expect(numeroARS(1250)).toContain("1.250");
    expect(numeroARS("1250")).toContain("1.250");
    expect(numeroARS(null)).toBe("A confirmar");
    expect(numeroARS(Number.NaN)).toBe("A confirmar");
  });
});
describe("alcance del prototipo", () => {
  it("no expone una acción cliente para confirmar o emitir comprobantes", () => {
    expect("confirmarFactura" in chatApi).toBe(false);
  });
});

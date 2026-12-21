import { describe, expect, it } from "vitest";
import { camposFaltantesUnicos, mensajeEstadoBorrador } from "./draftStatus";

describe("mensaje coherente con el estado del borrador", () => {
  it("no permite que un mensaje del modelo diga que preparó un borrador incompleto", () => {
    const message = mensajeEstadoBorrador(
      "Hola che, acá te armé el borrador del comprobante.",
      { accion: "info_faltante", campos_faltantes: ["receptor.cuit", "importe_total"] }
    );
    expect(message).toBe(
      "Todavía no preparé el borrador. Para continuar, completá o corregí: CUIT del receptor; Importe total. No se envía a ARCA."
    );
    expect(message).not.toMatch(/armé el borrador/i);
  });

  it("usa un aviso seguro si la operación está incompleta pero no informa campos", () => {
    expect(mensajeEstadoBorrador("Ya está listo.", { accion: "info_faltante" }))
      .toContain("Todavía no preparé el borrador.");
  });

  it("conserva el mensaje de una respuesta preparada", () => {
    expect(mensajeEstadoBorrador(
      "Preparé el borrador. No se envía a ARCA.",
      { accion: "emitir_factura" }
    )).toBe("Preparé el borrador. No se envía a ARCA.");
  });
});

describe("deduplicación semántica de campos faltantes", () => {
  it("elimina duplicados de importe total", () => {
    expect(camposFaltantesUnicos(["importe_total", "importes", "importe_total"]))
      .toEqual(["Importe total"]);
  });

  it("no muestra CUIT y DNI como requisitos separados", () => {
    expect(camposFaltantesUnicos([
      "receptor.cuit", "CUIT o DNI del receptor", "receptor.dni",
    ])).toEqual(["CUIT del receptor"]);
  });

  it("conserva una sola lista de requisitos distintos", () => {
    expect(camposFaltantesUnicos([
      "receptor.cuit", "receptor.condicion_iva", "concepto", "importe_total",
      "tipo_comprobante", "importe_total", "CUIT o DNI del receptor",
    ])).toEqual([
      "CUIT del receptor",
      "Condición frente al IVA del receptor",
      "Descripción concreta del servicio o bien",
      "Importe total",
    ]);
  });

  it("no presenta el tipo de comprobante ni la operación como datos que deba completar el usuario", () => {
    expect(camposFaltantesUnicos([
      "tipo_comprobante", "tipo de comprobante", "tipo_operacion", "tipo de operación",
      "receptor.cuit", "concepto", "importe_total",
    ])).toEqual([
      "CUIT del receptor",
      "Descripción concreta del servicio o bien",
      "Importe total",
    ]);
  });

  it("mantiene el requisito genérico si no hay CUIT específico", () => {
    expect(camposFaltantesUnicos(["CUIT o DNI del receptor"]))
      .toEqual(["CUIT o DNI del receptor"]);
  });

  it("arma un único mensaje sin repetir importe ni identificación", () => {
    const message = mensajeEstadoBorrador("", {
      accion: "info_faltante",
      campos_faltantes: ["importe_total", "importes", "receptor.cuit", "CUIT o DNI del receptor"],
    });
    expect(message).toContain("Importe total");
    expect(message).toContain("CUIT del receptor");
    expect(message.match(/Importe total/g)).toHaveLength(1);
    expect(message.match(/CUIT del receptor/g)).toHaveLength(1);
    expect(message).toContain("Todavía no preparé el borrador");
    expect(message).toContain("No se envía a ARCA");
  });
});

import { describe, expect, it } from "vitest";
import { mensajeEstadoBorrador } from "./draftStatus";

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

import { esPersonaJuridica } from "./recipientRules.ts";

Deno.test("detecta formas societarias con y sin puntuación", () => {
  for (const name of [
    "Empresa SA",
    "Empresa S.A.",
    "Empresa SRL",
    "Empresa S.R.L.",
    "Empresa SAS",
    "Empresa S.A.S.",
    "Empresa SCA",
    "Empresa S.C.A.",
  ]) {
    if (!esPersonaJuridica("", name)) {
      throw new Error("No detectó persona jurídica: " + name);
    }
  }
});

Deno.test("detecta persona jurídica por contexto explícito", () => {
  if (!esPersonaJuridica("El receptor es una persona jurídica", "Empresa del Centro")) {
    throw new Error("No detectó persona jurídica por contexto");
  }
});

Deno.test("no clasifica nombres comunes por terminar en letras similares", () => {
  for (const name of ["Casa", "Masa", "Santiago", "Servicios del Sur"]) {
    if (esPersonaJuridica("", name)) {
      throw new Error("Falso positivo para: " + name);
    }
  }
});


Deno.test("fuerza Factura C para monotributistas aunque el modelo sugiera A o B", async () => {
  const { normalizarTipoComprobanteFactura } = await import("./recipientRules.ts");
  for (const suggested of ["A", "B", "C", null]) {
    if (normalizarTipoComprobanteFactura("Monotributista", "factura", suggested) !== "C") {
      throw new Error("No normalizó a C desde: " + String(suggested));
    }
  }
});

Deno.test("fuerza Factura C para emisores exentos", async () => {
  const { normalizarTipoComprobanteFactura } = await import("./recipientRules.ts");
  if (normalizarTipoComprobanteFactura("Sujeto Exento", "factura", "A") !== "C") {
    throw new Error("No normalizó a C para emisor exento");
  }
});

Deno.test("no altera tipos de otras condiciones u operaciones", async () => {
  const { normalizarTipoComprobanteFactura } = await import("./recipientRules.ts");
  if (normalizarTipoComprobanteFactura("Responsable Inscripto", "factura", "A") !== "A") {
    throw new Error("Alteró el tipo A de un Responsable Inscripto");
  }
  if (normalizarTipoComprobanteFactura("Monotributista", "nota_credito", "A") !== "A") {
    throw new Error("Alteró el tipo de una nota de crédito");
  }
});

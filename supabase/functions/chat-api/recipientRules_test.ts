import { esPersonaJuridica, normalizarTipoComprobanteFactura, normalizarCuit, validarCuitModulo11 } from "./recipientRules.ts";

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


Deno.test("fuerza Factura C para monotributistas aunque el modelo sugiera A o B", () => {
  for (const suggested of ["A", "B", "C", null]) {
    if (normalizarTipoComprobanteFactura("Monotributista", "factura", suggested) !== "C") {
      throw new Error("No normalizó a C desde: " + String(suggested));
    }
  }
});

Deno.test("fuerza Factura C para emisores exentos", () => {
  if (normalizarTipoComprobanteFactura("Sujeto Exento", "factura", "A") !== "C") {
    throw new Error("No normalizó a C para emisor exento");
  }
});

Deno.test("no altera tipos de otras condiciones u operaciones", () => {
  if (normalizarTipoComprobanteFactura("Responsable Inscripto", "factura", "A") !== "A") {
    throw new Error("Alteró el tipo A de un Responsable Inscripto");
  }
  if (normalizarTipoComprobanteFactura("Monotributista", "nota_credito", "A") !== "A") {
    throw new Error("Alteró el tipo de una nota de crédito");
  }
});

Deno.test("normaliza CUIT con separadores habituales y valida el módulo 11", () => {
  if (normalizarCuit("20-12345678-6") !== "20123456786") {
    throw new Error("No normalizó el CUIT con guiones");
  }
  if (!validarCuitModulo11("20-12345678-6")) {
    throw new Error("Rechazó un CUIT con dígito verificador válido");
  }
});

Deno.test("rechaza letras y símbolos inesperados en CUIT", () => {
  for (const value of ["20A-12345678-6", "20/12345678/6", "20-37841878-5"]) {
    if (validarCuitModulo11(value)) {
      throw new Error("Aceptó un CUIT inválido: " + value);
    }
  }
});

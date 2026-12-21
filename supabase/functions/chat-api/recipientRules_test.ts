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

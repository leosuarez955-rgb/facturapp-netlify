import { describe, expect, it } from "vitest";
import { normalizarCuit, validarCuit } from "./cuit";

describe("CUIT", () => {
  it("normaliza espacios, puntos y guiones habituales", () => {
    expect(normalizarCuit("20-12345678-6")).toBe("20123456786");
    expect(normalizarCuit("20.123 45678-6")).toBe("20123456786");
  });

  it("acepta un CUIT con dígito verificador correcto", () => {
    expect(validarCuit("20-12345678-6")).toBe(true);
  });

  it("rechaza un dígito verificador incorrecto", () => {
    expect(validarCuit("20-37841878-5")).toBe(false);
  });

  it("no elimina letras ni símbolos inesperados para hacer pasar el CUIT", () => {
    expect(normalizarCuit("20A-12345678-6")).toBe("20A123456786");
    expect(validarCuit("20A-12345678-6")).toBe(false);
    expect(validarCuit("20/12345678/6")).toBe(false);
  });

  it("rechaza CUIT con cantidad de dígitos incorrecta", () => {
    expect(validarCuit("2012345678")).toBe(false);
    expect(validarCuit("201234567860")).toBe(false);
  });
});

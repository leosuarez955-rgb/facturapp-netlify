export function esPersonaJuridica(contexto: string, razonSocial: unknown): boolean {
  const normalize = (value: unknown) => String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es-AR")
    .replace(/\./g, "")
    .replace(/\s+/g, " ")
    .trim();

  const contextoNormalizado = normalize(contexto);
  const nombreNormalizado = normalize(razonSocial);

  if (/persona juridica|sociedad de responsabilidad limitada/.test(contextoNormalizado)) {
    return true;
  }

  // Normaliza S.A., S.R.L., S.A.S. y S.C.A. a SA, SRL, SAS y SCA.
  return /(?:^|\s)(?:srl|sas|sca|sa)$/.test(nombreNormalizado);
}

 
/**
 * La condición fiscal del emisor prevalece sobre el tipo sugerido por el modelo.
 * Para facturas de monotributistas y exentos, el comprobante debe ser tipo C.
 */
export function normalizarTipoComprobanteFactura(
  condicionEmisor: unknown,
  tipoOperacion: unknown,
  tipoSugerido: unknown,
): "A" | "B" | "C" | null {
  const condicion = String(condicionEmisor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es-AR");

  if (
    tipoOperacion === "factura" &&
    (condicion.includes("monotribut") || condicion.includes("exent"))
  ) {
    return "C";
  }

  return tipoSugerido === "A" || tipoSugerido === "B" || tipoSugerido === "C"
    ? tipoSugerido
    : null;
}

/**
 * Normalize only common CUIT presentation separators. Unexpected characters
 * remain so they fail validation instead of being silently discarded.
 */
export function normalizarCuit(cuitRaw: unknown): string {
  return Array.from(String(cuitRaw ?? "").trim())
    .filter((character) => character.trim() !== "" && character !== "." && character !== "-")
    .join("");
}

export function validarCuitModulo11(cuitRaw: unknown): boolean {
  const cuit = normalizarCuit(cuitRaw);
  if (!/^[0-9]{11}$/.test(cuit)) return false;

  const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const sum = weights.reduce((total, weight, index) => total + Number(cuit[index]) * weight, 0);
  const remainder = 11 - (sum % 11);
  const expectedDigit = remainder === 11 ? 0 : remainder === 10 ? 9 : remainder;

  return expectedDigit === Number(cuit[10]);
}

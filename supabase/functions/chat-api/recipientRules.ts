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
    .replace(/[\\u0300-\\u036f]/g, "")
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

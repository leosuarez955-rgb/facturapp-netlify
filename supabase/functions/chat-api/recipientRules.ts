export function esPersonaJuridica(contexto: string, razonSocial: unknown): boolean {
  const normalize = (value: unknown) => String(value ?? "")
    .normalize("NFD")
    .replace(/[\\u0300-\\u036f]/g, "")
    .toLocaleLowerCase("es-AR")
    .replace(/\\./g, "")
    .replace(/\\s+/g, " ")
    .trim();

  const contextoNormalizado = normalize(contexto);
  const nombreNormalizado = normalize(razonSocial);

  if (/persona juridica|sociedad de responsabilidad limitada/.test(contextoNormalizado)) {
    return true;
  }

  // Normaliza S.A., S.R.L., S.A.S. y S.C.A. a SA, SRL, SAS y SCA.
  return /(?:^|\\s)(?:srl|sas|sca|sa)$/.test(nombreNormalizado);
}

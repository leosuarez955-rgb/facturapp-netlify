import { etiquetaCampoFaltante, mensajeModoBorrador } from "./chat";
import type { ResultadoChat } from "./chat";

function normalizarClave(value: string): string {
  return value.normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es-AR")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Presenta los faltantes sin duplicados textuales ni semánticos. */
export function camposFaltantesUnicos(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const campos = value.filter(
    (item): item is string => typeof item === "string" && item.trim().length > 0
  );
  const hayCuit = campos.some((item) => {
    const key = normalizarClave(item);
    return key === "receptor cuit" || key === "cuit" || key.includes("cuit del receptor");
  });
  const hayIdentificacionAlternativa = campos.some((item) => {
    const key = normalizarClave(item);
    return key.includes("cuit o dni") || key.includes("cuit dni");
  });

  const etiquetas: string[] = [];
  const vistas = new Set<string>();
  for (const campo of campos) {
    const key = normalizarClave(campo);

    // Son metadatos internos del comprobante; no se solicitan como datos al usuario.
    if (key === "tipo de comprobante" || key === "tipo comprobante" ||
        key === "tipo de operacion" || key === "tipo operacion") continue;

    // CUIT y DNI son alternativas de identificación, no dos requisitos.
    if (hayCuit && (
      key === "receptor dni" || key === "dni" || key.includes("dni del receptor") ||
      key.includes("cuit o dni") || key.includes("cuit dni")
    )) continue;

    const etiqueta = hayIdentificacionAlternativa && !hayCuit &&
      (key.includes("cuit o dni") || key.includes("cuit dni"))
      ? "CUIT o DNI del receptor"
      : etiquetaCampoFaltante(campo);
    const etiquetaKey = normalizarClave(etiqueta);
    if (!etiquetaKey || vistas.has(etiquetaKey)) continue;
    vistas.add(etiquetaKey);
    etiquetas.push(etiqueta);
  }
  return etiquetas;
}

export function mensajeEstadoBorrador(
  value: unknown,
  resultado: ResultadoChat | null | undefined,
  fallback = "Recibí la respuesta, pero no contiene un mensaje legible."
): string {
  if (resultado?.accion !== "info_faltante") {
    return mensajeModoBorrador(value, fallback);
  }

  const faltantes = camposFaltantesUnicos(resultado.campos_faltantes);
  const detalle = faltantes.length
    ? `Para continuar, completá o corregí: ${faltantes.slice(0, 8).join("; ")}.`
    : "La operación todavía no superó las validaciones. Revisá los datos pendientes que aparecen en la tarjeta.";

  return `Todavía no preparé el borrador. ${detalle} No se envía a ARCA.`;
}

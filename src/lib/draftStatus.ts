import { etiquetaCampoFaltante, mensajeModoBorrador } from "./chat";
import type { ResultadoChat } from "./chat";

export function mensajeEstadoBorrador(
  value: unknown,
  resultado: ResultadoChat | null | undefined,
  fallback = "Recibí la respuesta, pero no contiene un mensaje legible."
): string {
  if (resultado?.accion !== "info_faltante") {
    return mensajeModoBorrador(value, fallback);
  }

  const faltantes = Array.isArray(resultado.campos_faltantes)
    ? [...new Set(resultado.campos_faltantes.filter(
        (item): item is string => typeof item === "string" && item.trim().length > 0
      ))]
    : [];
  const detalle = faltantes.length
    ? `Para continuar, completá o corregí: ${faltantes.slice(0, 8).map(etiquetaCampoFaltante).join("; ")}.`
    : "La operación todavía no superó las validaciones. Revisá los datos pendientes que aparecen en la tarjeta.";

  return `Todavía no preparé el borrador. ${detalle} No se envía a ARCA.`;
}

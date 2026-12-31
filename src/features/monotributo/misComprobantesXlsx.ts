import { strFromU8, unzipSync } from "fflate";
import {
  normalizarFilaMisComprobantes,
  type MisComprobantesNormalizado,
} from "./misComprobantesNormalization";

export type MisComprobantesXlsxResult = {
  cuitEmisor: string;
  cantidadFilas: number;
  fechaDesde: string | null;
  fechaHasta: string | null;
  rangoObservado: { desde: string | null; hasta: string | null };
  movimientos: MisComprobantesNormalizado[];
};

const REQUIRED_HEADERS = [
  "Fecha",
  "Tipo",
  "Punto de Venta",
  "Número Desde",
  "Número Hasta",
  "Moneda",
  "Imp. Total",
] as const;

function decodeXml(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([\da-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)));
}

function attribute(xml: string, name: string): string | null {
  const match = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(xml);
  return match ? decodeXml(match[1]) : null;
}

function columnIndex(cellReference: string): number {
  const letters = /^[A-Z]+/i.exec(cellReference)?.[0].toUpperCase();
  if (!letters) return -1;
  let result = 0;
  for (const letter of letters) result = result * 26 + letter.charCodeAt(0) - 64;
  return result - 1;
}

function textNodes(xml: string): string {
  return [...xml.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)]
    .map((match) => decodeXml(match[1]))
    .join("");
}

function parseSharedStrings(xml: string | undefined): string[] {
  if (!xml) return [];
  return [...xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)]
    .map((match) => textNodes(match[1]));
}

function parseCellValue(cellXml: string, sharedStrings: string[]): string {
  const type = attribute(cellXml, "t");
  const value = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(cellXml)?.[1];
  if (type === "inlineStr") return textNodes(cellXml);
  if (type === "s" && value !== undefined) {
    const shared = sharedStrings[Number(value)];
    if (shared === undefined) throw new Error("El XLSX contiene una referencia de texto compartido inválida.");
    return shared;
  }
  return value === undefined ? "" : decodeXml(value).trim();
}

function parseRows(sheetXml: string, sharedStrings: string[]): Map<number, string>[] {
  const rows: Map<number, string>[] = [];
  for (const rowMatch of sheetXml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = new Map<number, string>();
    for (const cellMatch of rowMatch[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const reference = attribute(cellMatch[1], "r");
      if (!reference) continue;
      row.set(
        columnIndex(reference),
        parseCellValue(cellMatch[0], sharedStrings),
      );
    }
    rows.push(row);
  }
  return rows;
}

function resolveFirstWorksheetPath(files: Record<string, Uint8Array>): string {
  const workbookBytes = files["xl/workbook.xml"];
  const relationshipsBytes = files["xl/_rels/workbook.xml.rels"];
  if (!workbookBytes || !relationshipsBytes) {
    throw new Error("El archivo no contiene la estructura de un libro XLSX válido.");
  }

  const workbook = strFromU8(workbookBytes);
  const relationships = strFromU8(relationshipsBytes);
  const firstSheet = /<sheet\b([^>]*)\/?\s*>/.exec(workbook)?.[1];
  const relationshipId = firstSheet ? attribute(firstSheet, "r:id") : null;
  if (!relationshipId) throw new Error("No se encontró la primera hoja del XLSX.");

  for (const match of relationships.matchAll(/<Relationship\b([^>]*)\/?\s*>/g)) {
    const attrs = match[1];
    if (attribute(attrs, "Id") !== relationshipId) continue;
    const target = attribute(attrs, "Target");
    if (!target) break;
    const normalized = target.startsWith("/")
      ? target.slice(1)
      : `xl/${target.replace(/^\.\//, "")}`;
    const parts: string[] = [];
    for (const part of normalized.split("/")) {
      if (part === "..") parts.pop();
      else if (part !== ".") parts.push(part);
    }
    return parts.join("/");
  }
  throw new Error("No se pudo resolver la ruta de la primera hoja del XLSX.");
}

function requiredColumn(headers: Map<number, string>, name: string): number {
  for (const [index, value] of headers) {
    if (value.trim() === name) return index;
  }
  throw new Error(`Falta la columna obligatoria "${name}" en el XLSX.`);
}

function numericCell(row: Map<number, string>, index: number): number {
  const raw = row.get(index)?.trim() ?? "";
  if (!raw) return Number.NaN;
  const value = Number(raw);
  return Number.isFinite(value) ? value : Number.NaN;
}

/**
 * Reads the first worksheet of ARCA's "Mis Comprobantes Emitidos" XLSX.
 * The CUIT in the title must match the selected issuer before any row is returned.
 */
export async function leerMisComprobantesXlsx(
  file: Blob,
  cuitEmisorSeleccionado: string,
  hoy = new Date(),
): Promise<MisComprobantesXlsxResult> {
  if (!/^\d{11}$/.test(cuitEmisorSeleccionado)) {
    throw new Error("El CUIT del emisor seleccionado no es válido.");
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error("El archivo supera el tamaño máximo permitido de 15 MB.");
  }

  let files: Record<string, Uint8Array>;
  let entradasZip = 0;
  let bytesDescomprimidos = 0;
  try {
    files = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: (entry) => {
        entradasZip += 1;
        bytesDescomprimidos += entry.originalSize;
        return entradasZip <= 256 &&
          entry.originalSize <= 20 * 1024 * 1024 &&
          bytesDescomprimidos <= 40 * 1024 * 1024;
      },
    });
  } catch {
    throw new Error("No se pudo abrir el archivo. Verificá que sea un XLSX válido.");
  }
  if (entradasZip > 256 || bytesDescomprimidos > 40 * 1024 * 1024) {
    throw new Error("El XLSX supera los límites de estructura o tamaño descomprimido permitidos.");
  }

  const sheetPath = resolveFirstWorksheetPath(files);
  const sheetBytes = files[sheetPath];
  if (!sheetBytes) throw new Error("No se pudo leer la primera hoja del XLSX.");

  const sharedStrings = files["xl/sharedStrings.xml"]
    ? parseSharedStrings(strFromU8(files["xl/sharedStrings.xml"]))
    : [];
  const rows = parseRows(strFromU8(sheetBytes), sharedStrings);
  const title = rows[0] ? [...rows[0].values()].join(" ") : "";
  const cuitArchivo = /CUIT\s*[:\-]?\s*(\d{11})/i.exec(title)?.[1];
  if (!cuitArchivo) throw new Error("No se encontró un CUIT válido en el título del archivo.");
  if (cuitArchivo !== cuitEmisorSeleccionado) {
    throw new Error("El CUIT del archivo no coincide con el emisor seleccionado.");
  }

  const headers = rows[1];
  if (!headers) throw new Error("No se encontró la fila de encabezados (fila 2).");
  const columns = Object.fromEntries(
    REQUIRED_HEADERS.map((name) => [name, requiredColumn(headers, name)]),
  ) as Record<(typeof REQUIRED_HEADERS)[number], number>;

  const movimientos: MisComprobantesNormalizado[] = [];
  for (const row of rows.slice(2)) {
    if (![...row.values()].some((value) => value.trim() !== "")) continue;
    const typeMatch = /^\s*(\d+)\s*-/.exec(row.get(columns.Tipo) ?? "");
    const tipoComprobante = typeMatch ? Number(typeMatch[1]) : Number.NaN;
    movimientos.push(normalizarFilaMisComprobantes({
      cuitEmisor: cuitArchivo,
      fecha: row.get(columns.Fecha) ?? "",
      tipoComprobante,
      puntoVenta: numericCell(row, columns["Punto de Venta"]),
      numeroDesde: numericCell(row, columns["Número Desde"]),
      numeroHasta: numericCell(row, columns["Número Hasta"]),
      moneda: row.get(columns.Moneda)?.trim() ?? "",
      importeTotal: numericCell(row, columns["Imp. Total"]),
    }, hoy));
  }

  const fechas = movimientos
    .map((movimiento) => movimiento.fecha)
    .filter((fecha): fecha is string => typeof fecha === "string")
    .sort();

  return {
    cuitEmisor: cuitArchivo,
    cantidadFilas: movimientos.length,
    fechaDesde: fechas[0] ?? null,
    fechaHasta: fechas[fechas.length - 1] ?? null,
    rangoObservado: { desde: fechas[0] ?? null, hasta: fechas[fechas.length - 1] ?? null },
    movimientos,
  };
}

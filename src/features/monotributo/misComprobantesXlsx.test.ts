import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { leerMisComprobantesXlsx } from "./misComprobantesXlsx";

const CUIT = "20123456789";

function columnLetters(index: number): string {
  let value = index + 1;
  let result = "";
  while (value > 0) {
    const remainder = (value - 1) % 26;
    result = String.fromCharCode(65 + remainder) + result;
    value = Math.floor((value - 1) / 26);
  }
  return result;
}

function makeXlsx(titleCuit = CUIT): Blob {
  const headers = [
    "Fecha", "Tipo", "Punto de Venta", "Número Desde", "Número Hasta",
    "Cód. Autorización", "Tipo Doc. Receptor", "Nro. Doc. Receptor",
    "Denominación Receptor", "Tipo Cambio", "Moneda", "Neto Grav. IVA 0%",
    "IVA 2,5%", "Neto Grav. IVA 2,5%", "IVA 5%", "Neto Grav. IVA 5%",
    "IVA 10,5%", "Neto Grav. IVA 10,5%", "IVA 21%", "Neto Grav. IVA 21%",
    "IVA 27%", "Neto Grav. IVA 27%", "Neto Gravado Total",
    "Neto No Gravado", "Op. Exentas", "Otros Tributos", "Total IVA", "Imp. Total",
  ];
  const cells = (row: number, values: Array<string | number | null>) =>
    values.map((value, index) => {
      if (value === null) return "";
      const col = columnLetters(index);
      return typeof value === "number"
        ? `<c r="${col}${row}"><v>${value}</v></c>`
        : `<c r="${col}${row}" t="inlineStr"><is><t>${value}</t></is></c>`;
    }).join("");
  const rows = [
    `<row r="1">${cells(1, [`Mis Comprobantes Emitidos - CUIT ${titleCuit}`])}</row>`,
    `<row r="2">${cells(2, headers)}</row>`,
    `<row r="3">${cells(3, ["17/11/2026", "11 - Factura C", 1, 120, 120, null, null, null, null, 1, "$", null, null, null, null, null, null, null, null, null, null, null, null, null, null, 0, null, 165000])}</row>`,
    `<row r="4">${cells(4, ["20/11/2026", "11 - Factura C", 1, 121, 121, null, null, null, null, 1, "$", null, null, null, null, null, null, null, null, null, null, null, null, null, null, 0, null, 450000])}</row>`,
  ].join("");
  const worksheet = `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`;
  const files = zipSync({
    "xl/workbook.xml": strToU8(`<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(`<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml" Type="worksheet"/></Relationships>`),
    "xl/worksheets/sheet1.xml": strToU8(worksheet),
  });
  return new Blob([files.buffer as ArrayBuffer]);
}

describe("leerMisComprobantesXlsx", () => {
  const hoy = new Date(2026, 11, 30, 12);

  it("lee encabezados por nombre, verifica CUIT y normaliza Facturas C", async () => {
    const result = await leerMisComprobantesXlsx(makeXlsx(), CUIT, hoy);

    expect(result.cuitEmisor).toBe(CUIT);
    expect(result.cantidadFilas).toBe(2);
    expect(result.fechaDesde).toBe("2026-11-17");
    expect(result.fechaHasta).toBe("2026-11-20");
    expect(result.rangoObservado).toEqual({ desde: "2026-11-17", hasta: "2026-11-20" });
    expect(result.movimientos.map((item) => item.importeComputable)).toEqual([165000, 450000]);
  });

  it("rechaza un archivo cuyo CUIT no coincide con el emisor", async () => {
    await expect(
      leerMisComprobantesXlsx(makeXlsx("27222333449"), CUIT, hoy),
    ).rejects.toThrow("no coincide con el emisor seleccionado");
  });

  it("rechaza archivos que no son un XLSX válido", async () => {
    await expect(
      leerMisComprobantesXlsx(new Blob(["no es un xlsx"]), CUIT, hoy),
    ).rejects.toThrow("XLSX válido");
  });
});

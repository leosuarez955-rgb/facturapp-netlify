import { useMemo, useState } from "react";
import { AlertTriangle, FileSpreadsheet, LoaderCircle, Upload } from "lucide-react";
import { leerMisComprobantesXlsx } from "./misComprobantesXlsx";
import type { MisComprobantesNormalizado } from "./misComprobantesNormalization";
import { evaluarCoberturaMisComprobantes } from "./misComprobantesCoverage";
import { validarAsociacionesNotasCredito, type AsociacionNotaCredito } from "./misComprobantesCreditNotes";
import { conciliarComprobantesImportados } from "./misComprobantesReconciliation";
import { formatearARS } from "./monotributoCalculations";
import { listarFacturas } from "../../lib/chat";
import type { FacturaEmitida } from "../../lib/chat";
import { adaptarFacturasInternas } from "./misComprobantesInternalAdapter";

type Props = {
  emisorId: string;
  cuitEmisor: string;
  rangoRequerido: { desde: string; hasta: string };
};

type PreviewData = {
  nombreArchivo: string;
  movimientos: MisComprobantesNormalizado[];
  facturasInternas: FacturaEmitida[];
  conciliacionDisponible: boolean;
};

function fechaCorta(value: string): string {
  return new Date(`${value}T12:00:00`).toLocaleDateString("es-AR");
}

function aCentavos(value: number): number {
  return Math.round((value + Number.EPSILON) * 100);
}

/**
 * Local file preview plus a read-only lookup of this issuer's existing history.
 * Imported rows are never uploaded, persisted, or written to income history.
 */
export function MisComprobantesPreview({ emisorId, cuitEmisor, rangoRequerido }: Props) {
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [rangoDesde, setRangoDesde] = useState(rangoRequerido.desde);
  const [rangoHasta, setRangoHasta] = useState(rangoRequerido.hasta);
  const [confirmoRango, setConfirmoRango] = useState(false);
  const [asociaciones, setAsociaciones] = useState<Record<string, { factura: string; importe: string }>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [advertencia, setAdvertencia] = useState("");

  async function seleccionarArchivo(file?: File) {
    if (!file) return;
    setLoading(true);
    setError("");
    setAdvertencia("");
    setPreview(null);
    setAsociaciones({});
    try {
      const result = await leerMisComprobantesXlsx(file, cuitEmisor);
      let facturasInternas: FacturaEmitida[] = [];
      let conciliacionDisponible = false;
      let avisoConciliacion = "";
      try {
        if (!emisorId) throw new Error("No hay un emisor seleccionado.");
        facturasInternas = await listarFacturas(emisorId);
        conciliacionDisponible = true;
      } catch {
        avisoConciliacion = "No se pudo consultar el historial de Facturapp. La conciliación interna queda sin verificar.";
      }
      setPreview({
        nombreArchivo: file.name,
        movimientos: result.movimientos,
        facturasInternas,
        conciliacionDisponible,
      });
      setAdvertencia([
        result.cantidadFilas === 0 ? "El archivo no contiene comprobantes. Confirmá que el período declarado sea correcto." : "",
        avisoConciliacion,
      ].filter(Boolean).join(" "));
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo leer el archivo XLSX.");
    } finally {
      setLoading(false);
    }
  }

  const cobertura = useMemo(() => preview
    ? evaluarCoberturaMisComprobantes(
        confirmoRango ? { desde: rangoDesde, hasta: rangoHasta } : null,
        rangoRequerido,
        preview.movimientos,
      )
    : null, [preview, rangoDesde, rangoHasta, confirmoRango, rangoRequerido.desde, rangoRequerido.hasta]);

  const notas = useMemo(
    () => preview?.movimientos.filter((item) => item.tipoComprobante === 13 && item.claveFiscal) ?? [],
    [preview],
  );
  const facturas = useMemo(
    () => preview?.movimientos.filter((item) =>
      item.claveFiscal && item.estado === "valido" &&
      (item.tipoComprobante === 11 || item.tipoComprobante === 12) &&
      item.importeComputable !== null
    ) ?? [],
    [preview],
  );

  const movimientosValidados = useMemo(() => {
    if (!preview || !cobertura) return [];
    const asignaciones: AsociacionNotaCredito[] = notas.flatMap((nota) => {
      const seleccion = nota.claveFiscal ? asociaciones[nota.claveFiscal] : undefined;
      if (!nota.claveFiscal || !seleccion?.factura || !seleccion.importe) return [];
      const importe = Number(seleccion.importe.replace(",", "."));
      if (!Number.isFinite(importe) || importe <= 0) return [];
      return [{
        claveNotaCredito: nota.claveFiscal,
        claveComprobanteOriginal: seleccion.factura,
        importeAplicadoCentavos: aCentavos(importe),
      }];
    });
    return validarAsociacionesNotasCredito(preview.movimientos, asignaciones, cobertura.completa);
  }, [preview, cobertura, notas, asociaciones]);

  const adaptacionInterna = useMemo(
    () => preview
      ? adaptarFacturasInternas(preview.facturasInternas, cuitEmisor)
      : { comprobantes: [], completa: false },
    [preview, cuitEmisor],
  );
  const conciliacionDisponible = Boolean(preview?.conciliacionDisponible && adaptacionInterna.completa);
  const conciliacion = useMemo(() => {
    if (!preview) return [];
    const filas = conciliarComprobantesImportados(movimientosValidados, adaptacionInterna.comprobantes);
    if (conciliacionDisponible) return filas;
    return filas.map((fila) => fila.resultado === "nuevo"
      ? {
          ...fila,
          resultado: "pendiente_revision" as const,
          observaciones: [...fila.observaciones, "No se pudo verificar íntegramente el historial interno de este emisor; no se clasifica como nuevo."],
        }
      : fila);
  }, [preview, movimientosValidados, adaptacionInterna, conciliacionDisponible]);

  const resumen = useMemo(() => {
    const nuevos = conciliacion.filter((fila) => fila.resultado === "nuevo" && fila.movimiento.estado === "valido");
    const totalCentavos = nuevos.reduce((total, fila) => total + aCentavos(fila.movimiento.importeComputable ?? 0), 0);
    return {
      candidatos: nuevos.length,
      pendientes: conciliacion.filter((fila) => fila.resultado === "pendiente_revision").length,
      conflictos: conciliacion.filter((fila) => fila.resultado === "conflicto").length,
      duplicados: conciliacion.filter((fila) => fila.resultado === "duplicado_en_archivo").length,
      total: totalCentavos / 100,
    };
  }, [conciliacion]);

  return (
    <section className="monotributo-import-preview">
      <div className="monotributo-section-title">
        <div><FileSpreadsheet size={17} /><h3>Importar comprobantes de ARCA</h3></div>
        <small>Vista previa local</small>
      </div>
      <p className="monotributo-helper">
        Seleccioná el XLSX descargado desde «Mis Comprobantes Emitidos». El archivo se procesa en este dispositivo; no se sube ni se guarda en Facturapp.
      </p>
      <label className="monotributo-import-file">
        <Upload size={17} />
        <span>{loading ? "Leyendo archivo…" : "Seleccionar archivo XLSX"}</span>
        <input
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          disabled={loading || !/^\d{11}$/.test(cuitEmisor)}
          onChange={(event) => void seleccionarArchivo(event.target.files?.[0])}
        />
      </label>
      {loading && <div className="history-empty"><LoaderCircle className="spin" size={20} /> Procesando localmente…</div>}
      {error && <div className="notice error" role="alert"><AlertTriangle size={17} />{error}</div>}
      {!/^\d{11}$/.test(cuitEmisor) && <div className="notice"><AlertTriangle size={17} />El emisor seleccionado no tiene un CUIT válido para verificar el archivo.</div>}
      {advertencia && <div className="notice"><AlertTriangle size={17} />{advertencia}</div>}

      {preview && cobertura && (
        <>
          <div className="monotributo-import-file-name"><strong>{preview.nombreArchivo}</strong><small>{preview.movimientos.length} filas detectadas</small></div>
          <div className="monotributo-import-range">
            <label>Desde la descarga<input type="date" value={rangoDesde} onChange={(event) => setRangoDesde(event.target.value)} /></label>
            <label>Hasta la descarga<input type="date" value={rangoHasta} onChange={(event) => setRangoHasta(event.target.value)} /></label>
          </div>
          <label className="monotributo-import-confirm"><input type="checkbox" checked={confirmoRango} onChange={(event) => setConfirmoRango(event.target.checked)} /> Confirmo que estas fechas son exactamente el período seleccionado al descargar el archivo desde ARCA.</label>
          <div className={cobertura.completa ? "notice success" : "notice error"}>
            <AlertTriangle size={17} />
            <span>
              <strong>{cobertura.completa ? "Cobertura declarada completa" : "Cobertura no confirmada"}</strong>
              {cobertura.observaciones.map((item) => <span key={item}> {item}</span>)}
              {cobertura.rangoObservado && <small> Fechas observadas: {fechaCorta(cobertura.rangoObservado.desde)} al {fechaCorta(cobertura.rangoObservado.hasta)}.</small>}
            </span>
          </div>

          {notas.length > 0 && (
            <div className="monotributo-import-credit-notes">
              <strong>Asociar notas de crédito</strong>
              <p>Elegí la factura o nota de débito original y el importe de esta nota aplicado a ese comprobante. Por ahora, cada nota se puede asociar a un único original desde esta vista.</p>
              {notas.map((nota) => (
                <div className="monotributo-import-credit-row" key={nota.claveFiscal}>
                  <div><strong>NC · {nota.claveFiscal?.split("|").slice(-1)[0]}</strong><small>{nota.fecha ? fechaCorta(nota.fecha) : "Fecha inválida"} · {formatearARS(Math.abs(nota.importeOriginal ?? 0))}</small></div>
                  <label>Comprobante original
                    <select
                      value={asociaciones[nota.claveFiscal!]?.factura ?? ""}
                      onChange={(event) => setAsociaciones((current) => ({
                        ...current,
                        [nota.claveFiscal!]: { factura: event.target.value, importe: current[nota.claveFiscal!]?.importe ?? String(Math.abs(nota.importeOriginal ?? 0)) },
                      }))}
                    >
                      <option value="">Seleccionar factura o ND</option>
                      {facturas.map((factura) => (
                        <option key={factura.claveFiscal} value={factura.claveFiscal ?? ""}>
                          {factura.tipoComprobante === 11 ? "Factura" : "ND"} · {factura.claveFiscal?.split("|").slice(-1)[0]} · {formatearARS(factura.importeComputable ?? 0)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>Importe aplicado
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={asociaciones[nota.claveFiscal!]?.importe ?? String(Math.abs(nota.importeOriginal ?? 0))}
                      onChange={(event) => setAsociaciones((current) => ({
                        ...current,
                        [nota.claveFiscal!]: { factura: current[nota.claveFiscal!]?.factura ?? "", importe: event.target.value },
                      }))}
                    />
                  </label>
                </div>
              ))}
            </div>
          )}

          <div className="monotributo-import-summary">
            <div><span>Candidatos computables</span><strong>{resumen.candidatos}</strong></div>
            <div><span>Para revisar</span><strong>{resumen.pendientes}</strong></div>
            <div><span>Conflictos</span><strong>{resumen.conflictos}</strong></div>
            <div><span>Duplicados</span><strong>{resumen.duplicados}</strong></div>
            <div className="monotributo-import-total"><span>Total de comprobantes nuevos conciliados</span><strong>{formatearARS(resumen.total)}</strong></div>
          </div>
          <div className="monotributo-import-rows">
            {conciliacion.map((fila, index) => (
              <article className="monotributo-import-row" key={`${fila.movimiento.claveFiscal ?? "fila"}-${index}`}>
                <div>
                  <strong>{fila.movimiento.tipoComprobante === 13 ? "Nota de crédito" : fila.movimiento.tipoComprobante === 12 ? "Nota de débito" : "Factura"} · {fila.movimiento.claveFiscal?.split("|").slice(-1)[0] ?? "Identidad inválida"}</strong>
                  <small>{fila.movimiento.fecha ? fechaCorta(fila.movimiento.fecha) : "Fecha inválida"} · {fila.resultado.replaceAll("_", " ")}</small>
                  {fila.observaciones.map((item) => <small key={item}>{item}</small>)}
                </div>
                <strong>{fila.movimiento.importeComputable === null ? "—" : formatearARS(fila.movimiento.importeComputable)}</strong>
              </article>
            ))}
          </div>
          <div className="notice"><AlertTriangle size={17} /><span>{conciliacionDisponible
            ? "La conciliación compara identidades, fechas, tipos e importes con el historial de este emisor. Las coincidencias confirmadas no se cuentan como ingresos nuevos. Las notas de crédito solo pueden asociarse a originales incluidos en el XLSX. Esta vista no registra ingresos ni modifica el historial."
            : "El historial interno no pudo consultarse o contiene registros que no se pudieron interpretar de forma segura. Los comprobantes sin coincidencia quedan para revisión y no se clasifican como nuevos. Esta vista no registra ingresos ni modifica el historial."} No uses el total como resultado fiscal definitivo.</span></div>
        </>
      )}
    </section>
  );
}

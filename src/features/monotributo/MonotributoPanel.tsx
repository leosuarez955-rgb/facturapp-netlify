import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { AlertTriangle, CalendarDays, CheckCircle2, CircleAlert, Gauge, LoaderCircle, Plus, RefreshCw, Save, TrendingUp } from "lucide-react";
import { calcularResumenMonotributo, formatearARS, obtenerProximaRecategorizacion, periodoMargen, periodoRecategorizacion } from "./monotributoCalculations";
import {
  cargarMonotributo,
  guardarCategoriaMonotributo,
  registrarIngresoMonotributo,
} from "./monotributoApi";
import type { MonotributoData } from "./monotributoApi";
import { MisComprobantesPreview } from "./MisComprobantesPreview";

const CATEGORIAS = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K"];

const EMPTY_DATA: MonotributoData = { categoria: null, ingresos: [], escalas: [], movimientosCalculo: [], historialInternoCompleto: false, requiereConciliacionManual: false };

function fechaHoy(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function MonotributoPanel({ emisorId, userId, emisorNombre, cuitEmisor }: {
  emisorId: string;
  userId: string;
  emisorNombre: string;
  cuitEmisor: string;
}) {
  const [data, setData] = useState<MonotributoData>(EMPTY_DATA);
  const [categoria, setCategoria] = useState("");
  const [fecha, setFecha] = useState(fechaHoy);
  const [importe, setImporte] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [loading, setLoading] = useState(true);
  const [savingCategory, setSavingCategory] = useState(false);
  const [savingIncome, setSavingIncome] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [reload, setReload] = useState(0);
  const requestScopeRef = useRef({ scope: `${userId}:${emisorId}`, version: 0 });
  const currentScope = `${userId}:${emisorId}`;
  if (requestScopeRef.current.scope !== currentScope) {
    requestScopeRef.current = { scope: currentScope, version: requestScopeRef.current.version + 1 };
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    setData(EMPTY_DATA);
    setError("");
    setMessage("");
    setSavingCategory(false);
    setSavingIncome(false);
    if (!emisorId) {
      setData({ categoria: null, ingresos: [], escalas: [], movimientosCalculo: [], historialInternoCompleto: false });
      setCategoria("");
      setLoading(false);
      return () => { active = false; };
    }
    cargarMonotributo(emisorId, cuitEmisor)
      .then((result) => {
        if (!active) return;
        setData(result);
        setCategoria(result.categoria ?? "");
      })
      .catch((err: unknown) => {
        if (active) {
          setData(EMPTY_DATA);
          setError(err instanceof Error ? err.message : "No se pudieron cargar los datos de Mi Monotributo.");
        }
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [emisorId, userId, cuitEmisor, reload]);

  const proximaRecategorizacion = obtenerProximaRecategorizacion();
  const fechaRecategorizacion = new Date(`${proximaRecategorizacion.fecha}T12:00:00`).toLocaleDateString("es-AR", { day: "numeric", month: "long", year: "numeric" });
  const periodoRecat = periodoRecategorizacion();
  const periodoMargenActual = periodoMargen();
  const fechaCorta = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString("es-AR");
  const mensajeRecategorizacion = proximaRecategorizacion.diasRestantes === 0
    ? "El plazo vence hoy."
    : proximaRecategorizacion.diasRestantes === 1
      ? "Falta 1 día."
      : `Faltan ${proximaRecategorizacion.diasRestantes} días.`;

  const resumen = useMemo(
    () => calcularResumenMonotributo(data.movimientosCalculo, data.categoria, data.escalas),
    [data],
  );

  async function guardarCategoria() {
    if (!emisorId || !userId || !categoria) return;
    const requestVersion = requestScopeRef.current.version;
    const isCurrentRequest = () => requestScopeRef.current.version === requestVersion;
    setSavingCategory(true);
    setError("");
    setMessage("");
    try {
      await guardarCategoriaMonotributo(emisorId, userId, categoria);
      if (!isCurrentRequest()) return;
      setData((current) => ({ ...current, categoria }));
      setMessage("Categoría guardada para este emisor.");
    } catch (err) {
      if (!isCurrentRequest()) return;
      setError(err instanceof Error ? err.message : "No se pudo guardar la categoría.");
    } finally {
      if (isCurrentRequest()) setSavingCategory(false);
    }
  }

  async function guardarIngreso(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amount = Number(importe.replace(",", "."));
    if (!emisorId || !userId || !Number.isFinite(amount) || amount <= 0 || !fecha) return;
    const requestVersion = requestScopeRef.current.version;
    const isCurrentRequest = () => requestScopeRef.current.version === requestVersion;
    setSavingIncome(true);
    setError("");
    setMessage("");
    try {
      await registrarIngresoMonotributo({
        emisorId,
        userId,
        fecha,
        importeComputable: amount,
        descripcion,
      });
      if (!isCurrentRequest()) return;
      setImporte("");
      setDescripcion("");
      setMessage("Ingreso computable registrado.");
      setReload((value) => value + 1);
    } catch (err) {
      if (!isCurrentRequest()) return;
      setError(err instanceof Error ? err.message : "No se pudo registrar el ingreso.");
    } finally {
      if (isCurrentRequest()) setSavingIncome(false);
    }
  }

  const categoriaGuardada = data.categoria ?? "";
  const categoriaPendiente = categoria !== categoriaGuardada;

  return (
    <section className="chat-panel monotributo-panel">
      <div className="chat-heading">
        <div className="heading-icon"><Gauge size={19} /></div>
        <div>
          <h2>Mi Monotributo</h2>
          <p>Control de ingresos computables · {emisorNombre || "Emisor seleccionado"}</p>
        </div>
        <button type="button" className="outline-btn history-refresh" onClick={() => setReload((value) => value + 1)} disabled={loading}>
          <RefreshCw size={14} /> Actualizar
        </button>
      </div>

      {loading ? (
        <div className="history-empty"><LoaderCircle className="spin" size={22} /> Cargando datos del monotributo…</div>
      ) : (
        <div className="monotributo-content">
          {error && <div className="notice error"><CircleAlert size={17} /><span>{error}</span></div>}
          {message && <div className="notice success"><CheckCircle2 size={17} /><span>{message}</span></div>}
          {!data.historialInternoCompleto && <div className="notice"><CircleAlert size={17} /><span>No se pudo verificar por completo el historial de comprobantes internos. El acumulado se oculta para evitar mostrar un total incompleto. Actualizá los datos o revisá la conexión.</span></div>}
          {data.requiereConciliacionManual && <div className="notice"><CircleAlert size={17} /><span>Hay ingresos manuales y comprobantes internos. Antes de consolidarlos hay que vincular las operaciones que representan la misma venta para evitar duplicaciones. Por ahora no se muestra un total combinado.</span></div>}}

          <section className="monotributo-category">
            <div>
              <label htmlFor="monotributo-categoria">Categoría actual del emisor</label>
              <p>Seleccioná la categoría que figura en tu constancia de monotributo.</p>
            </div>
            <div className="monotributo-category-controls">
              <select id="monotributo-categoria" value={categoria} onChange={(event) => setCategoria(event.target.value)}>
                <option value="">Seleccionar categoría</option>
                {CATEGORIAS.map((item) => <option key={item} value={item}>Categoría {item}</option>)}
              </select>
              <button type="button" className="primary-btn" onClick={() => void guardarCategoria()} disabled={!categoria || !categoriaPendiente || savingCategory}>
                {savingCategory ? <LoaderCircle className="spin" size={16} /> : <Save size={16} />}
                Guardar
              </button>
            </div>
          </section>

          <div className="notice"><CalendarDays size={17} /><span><strong>Próxima recategorización: fecha nominal {fechaRecategorizacion}.</strong> {mensajeRecategorizacion} Período cerrado de referencia: {fechaCorta(periodoRecat.desde)} al {fechaCorta(periodoRecat.hasta)}. ARCA puede prorrogar el vencimiento. La evaluación también requiere los demás parámetros legales; Facturapp no presenta el trámite.</span></div>

          {!data.historialInternoCompleto || data.requiereConciliacionManual ? (
            <div className="notice"><CircleAlert size={17} /><span>El cálculo consolidado no está disponible hasta verificar todo el historial y resolver posibles duplicaciones entre ingresos manuales y comprobantes internos.</span></div>
          ) : resumen.tope === null ? (
            <div className="notice"><CircleAlert size={17} /><span>Elegí y guardá la categoría para calcular el tope correspondiente.</span></div>
          ) : (
            <>
              <div className="monotributo-summary-grid">
                <article className="monotributo-limit-card">
                  <div className="monotributo-limit-top">
                    <span>Saldo disponible del tope</span>
                    <strong>{formatearARS(resumen.restante ?? 0)}</strong>
                  </div>
                  <div className="monotributo-progress" role="progressbar" aria-label="Porcentaje del tope utilizado" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(resumen.porcentaje ?? 0)}>
                    <span style={{ width: `${resumen.porcentaje ?? 0}%` }} />
                  </div>
                  <div className="monotributo-progress-labels">
                    <span>{(resumen.porcentaje ?? 0).toFixed(1).replace(".", ",")}% utilizado</span>
                    <span>Tope {categoriaGuardada}</span>
                  </div>
                  <small>Tope anual vigente: {formatearARS(resumen.tope)}</small>
                </article>
                <article className="monotributo-stat-card">
                  <span>Facturado en los 12 meses hasta hoy</span>
                  <strong>{formatearARS(resumen.acumulado12Meses)}</strong>
                  <small>Del {fechaCorta(periodoMargenActual.desde)} al {fechaCorta(periodoMargenActual.hasta)}, inclusive</small>
                </article>
                <article className="monotributo-stat-card">
                  <span>Ingresos computables · año calendario</span>
                  <strong>{formatearARS(resumen.acumuladoAnual)}</strong>
                  <small>Desde el 1 de enero</small>
                </article>
              </div>

              {resumen.alerta === "limite" && (
                <div className="monotributo-alert danger"><AlertTriangle size={18} /><span>Alcanzaste o superaste el 100 % del tope de ingresos de tu categoría.</span></div>
              )}
              {resumen.alerta === "atencion" && (
                <div className="monotributo-alert warning"><AlertTriangle size={18} /><span>Ya utilizaste el 80 % del tope. Revisá tus próximos ingresos.</span></div>
              )}

              <section className="monotributo-monthly">
                <div className="monotributo-section-title">
                  <div><TrendingUp size={17} /><h3>Detalle mensual</h3></div>
                  <small>Detalle por mes calendario</small>
                </div>
                <div className="monotributo-month-list">
                  {resumen.meses.map((mes) => (
                    <div className="monotributo-month-row" key={mes.clave}>
                      <span>{mes.etiqueta}</span>
                      <div className="monotributo-month-track"><span style={{ width: `${Math.max(0, Math.min(100, resumen.meses.reduce((max, item) => Math.max(max, item.total), 0) ? mes.total / resumen.meses.reduce((max, item) => Math.max(max, item.total), 0) * 100 : 0))}%` }} /></div>
                      <strong>{formatearARS(mes.total)}</strong>
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}

          <MisComprobantesPreview key={emisorId} emisorId={emisorId} cuitEmisor={cuitEmisor.replace(/\D/g, "")} rangoRequerido={periodoMargenActual} />

          <section className="monotributo-income-section">
            <div className="monotributo-section-title">
              <div><Plus size={17} /><h3>Registrar ingreso</h3></div>
              <small>Manual</small>
            </div>
            <form className="monotributo-income-form" onSubmit={guardarIngreso}>
              <label>Fecha del ingreso computable<input type="date" value={fecha} max={fechaHoy()} onChange={(event) => setFecha(event.target.value)} required /></label>
              <label>Importe computable para el tope<input type="number" inputMode="decimal" min="0.01" step="0.01" value={importe} onChange={(event) => setImporte(event.target.value)} placeholder="Ej.: 150000" required /></label>
              <label className="monotributo-description">Descripción (opcional)<input type="text" maxLength={200} value={descripcion} onChange={(event) => setDescripcion(event.target.value)} placeholder="Ej.: Servicio de diciembre" /></label>
              <button type="submit" className="primary-btn" disabled={savingIncome || !importe || Number(importe.replace(",", ".")) <= 0}>
                {savingIncome ? <LoaderCircle className="spin" size={16} /> : <Plus size={16} />}
                Registrar ingreso
              </button>
            </form>
            <p className="monotributo-helper">Ingresá únicamente el importe que corresponde computar para el parámetro de ingresos brutos. No cargues IVA por separado. Estos registros son manuales y no son comprobantes emitidos ante ARCA.</p>
          </section>

          <section className="monotributo-history">
            <div className="monotributo-section-title"><div><TrendingUp size={17} /><h3>Ingresos registrados</h3></div><small>{data.ingresos.length} registros</small></div>
            {data.ingresos.length === 0 ? (
              <div className="history-empty">Todavía no registraste ingresos computables para este emisor.</div>
            ) : (
              <div className="monotributo-entry-list">
                {data.ingresos.slice(0, 12).map((item) => (
                  <div className="monotributo-entry-row" key={item.id}>
                    <div><strong>{item.descripcion || "Ingreso manual"}</strong><small>{new Date(`${item.fecha}T12:00:00`).toLocaleDateString("es-AR")} · Manual</small></div>
                    <strong>{formatearARS(Number(item.importe_computable))}</strong>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </section>
  );
}

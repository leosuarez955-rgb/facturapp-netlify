import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  Bot,
  Building2,
  CheckCircle2,
  CircleAlert,
  Download,
  LogOut,
  MessageCircle,
  Send,
  ShieldCheck,
  Landmark,
  UserRound,
  LoaderCircle,
  FileText,
} from "lucide-react";
import { configReady, supabase } from "./lib/supabase";
import { confirmarFactura, enviarMensaje, listarEmisores, numeroARS, textoSeguro } from "./lib/chat";
import type { Emisor, FacturaEmitida, RespuestaChat } from "./lib/chat";
import { abrirComprobantePdf } from "./lib/comprobantePdf";

type ChatLine = {
  id: string;
  role: "user" | "assistant" | "error";
  text: string;
  response?: RespuestaChat;
};

type AuthMode = "login" | "signup" | "reset";

function getError(error: unknown): string {
  return error instanceof Error ? error.message : "Ocurrió un error inesperado. Probá nuevamente.";
}

function AuthScreen() {
  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (!configReady) throw new Error("Falta configurar VITE_SUPABASE_ANON_KEY en las variables de entorno.");
      if (mode === "login") {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
      } else if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
        if (error) throw error;
        if (!data.session) setMessage("Cuenta creada. Revisá tu correo para confirmar el registro.");
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: window.location.origin,
        });
        if (error) throw error;
        setMessage("Si el correo está registrado, recibirás instrucciones para recuperar el acceso.");
      }
    } catch (err) {
      setError(getError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-shell">
      <section className="auth-card">
        <div className="brand-mark">
          <Landmark size={23} />
        </div>
        <p className="eyebrow">FACTURACIÓN ELECTRÓNICA · ARCA</p>
        <h1>Facturapp</h1>
        <p className="muted">Emití y gestioná tus comprobantes fiscales con validación previa y respaldo contable.</p>

        <div className="auth-tabs">
          <button
            type="button"
            className={mode === "login" ? "active" : ""}
            onClick={() => {
              setMode("login");
              setError("");
              setMessage("");
            }}
          >
            Ingresar
          </button>
          <button
            type="button"
            className={mode === "signup" ? "active" : ""}
            onClick={() => {
              setMode("signup");
              setError("");
              setMessage("");
            }}
          >
            Crear cuenta
          </button>
        </div>

        <form onSubmit={submit} className="form-stack">
          <label>
            Correo electrónico
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              placeholder="titular@estudio.com.ar"
            />
          </label>
          {mode !== "reset" && (
            <label>
              Contraseña
              <input
                type="password"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </label>
          )}
          {error && (
            <div className="notice error">
              <CircleAlert size={17} />
              <span>{error}</span>
            </div>
          )}
          {message && (
            <div className="notice success">
              <CheckCircle2 size={17} />
              <span>{message}</span>
            </div>
          )}
          <button className="primary-btn full" disabled={busy || !configReady}>
            {busy ? <LoaderCircle className="spin" size={18} /> : null}
            {mode === "login" ? "Ingresar al portal" : mode === "signup" ? "Crear cuenta" : "Enviar instrucciones"}
          </button>
        </form>

        {mode === "login" && (
          <button
            type="button"
            className="text-btn"
            onClick={() => {
              setMode("reset");
              setError("");
              setMessage("");
            }}
          >
            Olvidé mi contraseña
          </button>
        )}
        {mode === "reset" && (
          <button type="button" className="text-btn" onClick={() => setMode("login")}>
            Volver a ingresar
          </button>
        )}

        <div className="security-note">
          <ShieldCheck size={16} /> Sesión cifrada y protegida por Supabase Auth
        </div>
      </section>
    </main>
  );
}

function App() {
  const [sessionReady, setSessionReady] = useState(false);
  const [session, setSession] = useState<Awaited<ReturnType<typeof supabase.auth.getSession>>["data"]["session"]>(null);
  const [emisores, setEmisores] = useState<Emisor[]>([]);
  const [emisorId, setEmisorId] = useState("");
  const [lines, setLines] = useState<ChatLine[]>([]);
  const [draft, setDraft] = useState("");
  const [conversationId, setConversationId] = useState<string>();
  const [loadingEmisores, setLoadingEmisores] = useState(false);
  const [sending, setSending] = useState(false);
  const [screenError, setScreenError] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) {
        setSession(data.session);
        setSessionReady(true);
      }
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, next) => {
      if (active) {
        setSession(next);
        setSessionReady(true);
      }
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!session) {
      setEmisores([]);
      setEmisorId("");
      return;
    }
    let active = true;
    setLoadingEmisores(true);
    setScreenError("");
    listarEmisores()
      .then((items) => {
        if (!active) return;
        setEmisores(items);
        setEmisorId((current) => (items.some((e) => e.id === current) ? current : items[0]?.id ?? ""));
        if (!items.length) {
          setScreenError("Tu cuenta no tiene emisores activos asignados. Contactá al administrador de Facturapp.");
        }
      })
      .catch((err) => {
        if (active) setScreenError(getError(err));
      })
      .finally(() => {
        if (active) setLoadingEmisores(false);
      });
    return () => {
      active = false;
    };
  }, [session?.access_token]);

  useEffect(() => {
    if (endRef.current) endRef.current.scrollTop = endRef.current.scrollHeight;
  }, [lines, sending]);

  async function send(textOverride?: string) {
    const message = (textOverride ?? draft).trim();
    if (!message || !emisorId || sending) return;
    setDraft("");
    setSending(true);
    setScreenError("");
    const userLine: ChatLine = { id: crypto.randomUUID(), role: "user", text: message };
    setLines((prev) => [...prev, userLine]);
    try {
      const result = await enviarMensaje(emisorId, message, conversationId);
      if (result.conversacion_id) setConversationId(result.conversacion_id);
      const parsed = result.resultado;
      const assistantText = textoSeguro(
        parsed?.mensaje_para_usuario,
        "Recibí la respuesta, pero no contiene un mensaje legible."
      );
      setLines((prev) => [...prev, { id: crypto.randomUUID(), role: "assistant", text: assistantText, response: result }]);
    } catch (err) {
      setLines((prev) => [...prev, { id: crypto.randomUUID(), role: "error", text: getError(err) }]);
    } finally {
      setSending(false);
    }
  }

  async function handleConfirm(targetConvId: string): Promise<RespuestaChat> {
    if (!emisorId) throw new Error("Seleccioná un emisor antes de confirmar.");
    const res = await confirmarFactura(emisorId, targetConvId);
    if (res.mensaje) {
      setLines((prev) => [...prev, { id: crypto.randomUUID(), role: "assistant", text: res.mensaje! }]);
    }
    return res;
  }

  async function logout() {
    await supabase.auth.signOut();
    setLines([]);
    setConversationId(undefined);
  }

  if (!sessionReady) {
    return (
      <div className="loading-screen">
        <LoaderCircle className="spin" size={26} /> Cargando entorno fiscal…
      </div>
    );
  }
  if (!session) return <AuthScreen />;

  const currentEmisor = emisores.find((e) => e.id === emisorId);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark small">
            <Landmark size={18} />
          </div>
          <div>
            <strong>Facturapp</strong>
            <span>Gestión fiscal · ARCA</span>
          </div>
        </div>
        <div className="top-actions">
          <span className="connection">
            <span className="dot" /> Conectado
          </span>
          <button className="icon-btn" title="Cerrar sesión" onClick={logout}>
            <LogOut size={18} />
          </button>
        </div>
      </header>

      <main className="workspace">
        <aside className="sidebar">
          <div className="side-heading">
            <Building2 size={17} />
            <span>Contribuyente Emisor</span>
          </div>

          {loadingEmisores ? (
            <div className="skeleton">
              <span />
              <span />
            </div>
          ) : (
            <select
              value={emisorId}
              onChange={(e) => {
                setEmisorId(e.target.value);
                setLines([]);
                setConversationId(undefined);
              }}
              disabled={!emisores.length}
              aria-label="Seleccionar emisor"
            >
              {emisores.length ? (
                emisores.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.razon_social || "Emisor"}
                    {e.cuit ? ` · ${e.cuit}` : ""}
                  </option>
                ))
              ) : (
                <option value="">Sin emisores disponibles</option>
              )}
            </select>
          )}

          {currentEmisor && (
            <div className="emisor-tarjeta">
              <div className="emisor-row">
                <span className="emisor-label">CUIT</span>
                <strong className="mono">{currentEmisor.cuit || "No informado"}</strong>
              </div>
              <div className="emisor-row">
                <span className="emisor-label">CONDICIÓN IVA</span>
                <strong>{currentEmisor.condicion_iva || "No informada"}</strong>
              </div>
              <div className="emisor-row">
                <span className="emisor-label">PUNTO DE VENTA</span>
                <strong className="mono">
                  {currentEmisor.punto_venta != null
                    ? String(currentEmisor.punto_venta).padStart(4, "0")
                    : "No informado"}
                </strong>
              </div>
            </div>
          )}

          <div className="side-tip">
            <ShieldCheck size={16} />
            <p>Operación auditada: cada emisión solicita autorización CAE directamente ante los servidores de ARCA.</p>
          </div>

          <button
            type="button"
            className="outline-btn"
            onClick={() => {
              setLines([]);
              setConversationId(undefined);
            }}
          >
            Nueva operación
          </button>
        </aside>

        <section className="chat-panel">
          <div className="chat-heading">
            <div className="heading-icon">
              <MessageCircle size={19} />
            </div>
            <div>
              <h2>Mesa de emisión</h2>
              <p>Indicá los datos del comprobante que necesitás emitir.</p>
            </div>
            <span className="status-pill">
              <span className="dot" /> Servicio activo
            </span>
          </div>

          {screenError && (
            <div className="notice error global-notice">
              <CircleAlert size={18} />
              <span>{screenError}</span>
              <button
                type="button"
                className="text-btn"
                onClick={() => {
                  setScreenError("");
                  setLoadingEmisores(true);
                  listarEmisores()
                    .then(setEmisores)
                    .catch((e) => setScreenError(getError(e)))
                    .finally(() => setLoadingEmisores(false));
                }}
              >
                Reintentar
              </button>
            </div>
          )}

          <div className="messages" ref={endRef} role="log" aria-live="polite">
            {!lines.length && (
              <div className="welcome">
                <div className="welcome-icon">
                  <FileText size={26} />
                </div>
                <h3>¿Qué comprobante necesitás emitir?</h3>
                <p>
                  Describí cliente, concepto e importe. Prepararé la vista previa fiscal para que la revises antes de
                  solicitar el CAE.
                </p>
                <div className="quick-actions">
                  {["Preparar una factura", "Consultar requisitos de emisión", "Emitir nota de crédito"].map((text) => (
                    <button key={text} type="button" onClick={() => void send(text)} disabled={!emisorId || sending}>
                      {text}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {lines.map((line) => (
              <div key={line.id} className={`message-row ${line.role}`}>
                <div className="avatar">
                  {line.role === "user" ? (
                    <UserRound size={16} />
                  ) : line.role === "error" ? (
                    <CircleAlert size={16} />
                  ) : (
                    <Bot size={17} />
                  )}
                </div>
                <div className="message-content">
                  <div className="bubble">{line.text}</div>
                  {line.response?.resultado && (
                    <DraftCard response={line.response} emisor={currentEmisor} onConfirm={handleConfirm} />
                  )}
                </div>
              </div>
            ))}

            {sending && (
              <div className="message-row assistant">
                <div className="avatar">
                  <Bot size={17} />
                </div>
                <div className="bubble typing">
                  <span />
                  <span />
                  <span />
                </div>
              </div>
            )}
          </div>

          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Ej.: Factura C por $45.000 por servicios…"
              rows={1}
              maxLength={4000}
              disabled={!emisorId || sending}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            <button
              className="send-btn"
              type="submit"
              aria-label="Enviar mensaje"
              disabled={!draft.trim() || !emisorId || sending}
            >
              <Send size={17} />
            </button>
          </form>

          <p className="disclaimer">
            <ShieldCheck size={14} /> Confirmación explícita requerida antes de emitir ante ARCA.
          </p>
        </section>
      </main>
    </div>
  );
}

function DraftCard({
  response,
  emisor,
  onConfirm,
}: {
  response: RespuestaChat;
  emisor?: Emisor;
  onConfirm: (convId: string) => Promise<RespuestaChat>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [emittedFactura, setEmittedFactura] = useState<FacturaEmitida | null>(null);
  const [estadoEmision, setEstadoEmision] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState("");

  const result = response.resultado;
  if (!result || typeof result !== "object") return null;

  const receptor = result.receptor && typeof result.receptor === "object" ? result.receptor : {};
  const missing = Array.isArray(result.campos_faltantes)
    ? result.campos_faltantes.filter((v): v is string => typeof v === "string")
    : [];

  const canEmit = Boolean(
    response.capacidades?.emision &&
      result.accion === "emitir_factura" &&
      result.requiere_confirmacion &&
      missing.length === 0 &&
      response.conversacion_id &&
      !emittedFactura &&
      estadoEmision !== "pendiente_verificacion" &&
      estadoEmision !== "emitida" &&
      estadoEmision !== "rechazada" &&
      estadoEmision !== "requiere_revision"
  );

  async function clickConfirm() {
    if (!canEmit || confirming || !response.conversacion_id) return;
    setConfirming(true);
    setConfirmError("");
    try {
      const res = await onConfirm(response.conversacion_id);
      setEstadoEmision(res.estado || "emitida");
      if (res.factura) setEmittedFactura(res.factura);
      if (res.estado === "rechazada") setConfirmError(res.error || "ARCA rechazó el comprobante. Generá un nuevo borrador después de corregir los datos.");
    } catch (err) {
      setConfirmError(getError(err));
    } finally {
      setConfirming(false);
    }
  }

  const isAuthorized = Boolean(emittedFactura?.cae);
  const badgeClass = isAuthorized
    ? "draft-tag authorized"
    : estadoEmision === "pendiente_verificacion" || estadoEmision === "envio_iniciado" || estadoEmision === "reservada"
    ? "draft-tag pending"
    : canEmit
    ? "draft-tag ready"
    : "draft-tag incomplete";

  const badgeText = isAuthorized
    ? "Autorizado ARCA"
    : estadoEmision === "pendiente_verificacion" || estadoEmision === "envio_iniciado" || estadoEmision === "reservada"
    ? "Verificando en ARCA"
    : estadoEmision === "rechazada"
    ? "Rechazado por ARCA"
    : estadoEmision === "requiere_revision"
    ? "Requiere revisión"
    : canEmit
    ? "Listo para confirmar"
    : "Datos incompletos";

  return (
    <div className={`draft-card ${isAuthorized ? "is-authorized" : ""}`}>
      <div className="draft-title">
        <div className="draft-title-left">
          <span className="letra-badge">{textoSeguro(result.tipo_comprobante, "?")}</span>
          <div>
            <strong>{isAuthorized ? "Comprobante autorizado" : "Vista previa fiscal"}</strong>
            {emittedFactura?.numero_comprobante ? (
              <small className="mono">
                PV {String(emittedFactura.punto_venta ?? 1).padStart(4, "0")} · Nº{" "}
                {String(emittedFactura.numero_comprobante).padStart(8, "0")}
              </small>
            ) : (
              <small>Borrador sujeto a confirmación</small>
            )}
          </div>
        </div>
        <span className={badgeClass}>{badgeText}</span>
      </div>

      <div className="draft-grid">
        <div>
          <span>COMPROBANTE</span>
          <strong>
            Tipo {textoSeguro(result.tipo_comprobante, "A definir")}
            {emittedFactura?.numero_comprobante ? ` · Nº ${emittedFactura.numero_comprobante}` : ""}
          </strong>
          <small>Fecha de emisión: {textoSeguro(result.fecha_emision, "A confirmar")}</small>
          <small>Moneda: {result.moneda === "PES" ? "ARS" : textoSeguro(result.moneda, "A confirmar")}</small>
        </div>
        <div>
          <span>CONCEPTO FISCAL</span>
          <strong>
            {result.tipo_concepto === "servicios"
              ? "Servicios"
              : result.tipo_concepto === "productos_y_servicios"
              ? "Productos y servicios"
              : result.tipo_concepto === "productos"
              ? "Productos"
              : "A definir"}
          </strong>
          <small>{textoSeguro(result.concepto, "Descripción pendiente")}</small>
        </div>
        <div className="full-span">
          <span>RECEPTOR</span>
          <strong>{textoSeguro(receptor.razon_social, "A definir")}</strong>
          <small>{textoSeguro(receptor.cuit || receptor.dni, "Consumidor final")}</small>
          <small>Condición IVA: {textoSeguro(receptor.condicion_iva, "A confirmar")}</small>
        </div>
      </div>

      <div className="amount-row">
        <span>{result.tipo_comprobante === "C" ? "Subtotal" : "Neto gravado"}</span>
        <strong className="mono">{numeroARS(result.importe_neto)}</strong>
      </div>
      <div className="amount-row">
        <span>
          {result.tipo_comprobante === "C"
            ? "IVA no discriminado"
            : result.tratamiento_iva === "tasa_cero"
            ? "IVA · Tasa 0%"
            : `IVA · ${result.alicuota_iva ?? "A confirmar"}%`}
        </span>
        <strong className="mono">{numeroARS(result.importe_iva ?? 0)}</strong>
      </div>
      {(result.tipo_concepto === "servicios" || result.tipo_concepto === "productos_y_servicios") && (
        <div className="amount-row">
          <span>Período del servicio · Vencimiento</span>
          <strong className="mono">
            {textoSeguro(result.fecha_servicio_desde, "-")} a {textoSeguro(result.fecha_servicio_hasta, "-")} · {textoSeguro(result.fecha_vencimiento_pago, "-")}
          </strong>
        </div>
      )}
      <div className="amount-row">
        <span>Total del comprobante</span>
        <strong className="mono">{numeroARS(result.importe_total)}</strong>
      </div>

      {emittedFactura?.cae && (
        <div className="notice success" style={{ marginTop: "0.75rem" }}>
          <CheckCircle2 size={17} />
          <span className="mono">
            <strong>CAE:</strong> {emittedFactura.cae} · <strong>Vto:</strong> {emittedFactura.cae_vencimiento || "-"}
          </span>
        </div>
      )}

      {confirmError && (
        <div className="notice error" style={{ marginTop: "0.75rem" }}>
          <CircleAlert size={17} />
          <span>{confirmError}</span>
        </div>
      )}

      {missing.length > 0 && (
        <div className="missing">
          <strong>Datos pendientes para habilitar emisión</strong>
          <ul>
            {missing.slice(0, 8).map((v, i) => (
              <li key={`${v}-${i}`}>{v}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="draft-footer">
        <span>
          <ShieldCheck size={15} />{" "}
          {isAuthorized
            ? "CAE registrado en ARCA"
            : estadoEmision === "rechazada"
            ? "Corregí los datos y generá un nuevo borrador"
            : estadoEmision === "requiere_revision"
            ? "La operación requiere revisión manual; no se reenviará"
            : canEmit
            ? "Verificá importes y receptor antes de confirmar"
            : "Completá los datos faltantes"}
        </span>

        {isAuthorized ? (
          <button
            type="button"
            className="primary-btn"
            onClick={() =>
              abrirComprobantePdf({
                emisor: emisor ?? { id: "" },
                factura: emittedFactura!,
                resultado: result,
              })
            }
          >
            <Download size={15} /> Descargar PDF
          </button>
        ) : canEmit ? (
          <button
            type="button"
            onClick={() => void clickConfirm()}
            disabled={confirming}
            className="primary-btn"
          >
            {confirming ? "Procesando…" : estadoEmision === "reservada" ? "Continuar emisión" : estadoEmision === "envio_iniciado" ? "Consultar estado" : "Confirmar y emitir en ARCA"}
          </button>
        ) : (
          <button
            type="button"
            className="outline-btn"
            disabled
            title="Completá los datos requeridos para habilitar la emisión"
          >
            {estadoEmision === "pendiente_verificacion" || estadoEmision === "envio_iniciado" || estadoEmision === "reservada" ? "Verificando…" : estadoEmision === "rechazada" ? "Rechazado · Nuevo borrador" : estadoEmision === "requiere_revision" ? "Requiere revisión" : "Completá los datos"}
          </button>
        )}
      </div>
    </div>
  );
}

export default App;

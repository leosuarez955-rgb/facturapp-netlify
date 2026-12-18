import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  Bot,
  Building2,
  CheckCircle2,
  CircleAlert,
  LogOut,
  MessageCircle,
  Send,
  ShieldCheck,
  Landmark,
  UserRound,
  LoaderCircle,
  FileText,
  ClipboardList,
} from "lucide-react";
import { configReady, supabase } from "./lib/supabase";
import { enviarMensaje, listarEmisores, listarFacturas, listarBorradores, obtenerBorrador, obtenerUltimaConversacion, numeroARS, textoSeguro } from "./lib/chat";
import type { BorradorGuardado, Emisor, FacturaEmitida, RespuestaChat } from "./lib/chat";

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

async function hashInteractionRequest(value: string): Promise<string> {
  try {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  } catch {
    // If Web Crypto is unavailable, keep sending functional without session persistence.
    return "";
  }
}

const INTERACTION_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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
        <p className="muted">Prepará tus comprobantes y organizá tu información fiscal de manera sencilla.</p>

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
  const [forceNewConversation, setForceNewConversation] = useState(false);
  const [loadingEmisores, setLoadingEmisores] = useState(false);
  const [sending, setSending] = useState(false);
  const [screenError, setScreenError] = useState("");
  const [activeView, setActiveView] = useState<"asistente" | "historial" | "borradores">("asistente");
  const [facturas, setFacturas] = useState<FacturaEmitida[]>([]);
  const [loadingFacturas, setLoadingFacturas] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [historyReload, setHistoryReload] = useState(0);
  const [borradores, setBorradores] = useState<BorradorGuardado[]>([]);
  const [loadingBorradores, setLoadingBorradores] = useState(false);
  const [borradoresError, setBorradoresError] = useState("");
  const [openingDraftId, setOpeningDraftId] = useState<string | null>(null);
  const [draftsReload, setDraftsReload] = useState(0);
  const pendingInteractionRef = useRef<{ requestKey: string; id: string } | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  function clearPendingInteraction(forEmisorId = emisorId) {
    pendingInteractionRef.current = null;
    if (!forEmisorId) return;
    try {
      sessionStorage.removeItem(`facturapp:pending-interaction:${forEmisorId}`);
    } catch {
      // Storage may be unavailable; clearing the in-memory key is still useful.
    }
  }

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
    if (!session || !emisorId || forceNewConversation) return;
    let active = true;
    obtenerUltimaConversacion(emisorId)
      .then((conversation) => {
        if (!active) return;
        if (!conversation) {
          setConversationId(undefined);
          setLines([]);
          return;
        }
        setConversationId(conversation.id);
        const restoredLines: ChatLine[] = conversation.mensajes.map((message) => ({
          id: message.id,
          role: message.role === "user" ? "user" : "assistant",
          text: message.content
        }));
        if (conversation.pending_factura) {
          restoredLines.push({
            id: `borrador-${conversation.id}`,
            role: "assistant",
            text: "Recuperé el borrador pendiente de esta conversación para que puedas revisarlo.",
            response: {
              ok: true,
              conversacion_id: conversation.id,
              resultado: conversation.pending_factura,
              capacidades: { borrador: true, confirmacion: false, emision: false }
            }
          });
        }
        setLines(restoredLines);
      })
      .catch((error) => {
        if (active) setScreenError(getError(error));
      });
    return () => {
      active = false;
    };
  }, [session?.access_token, emisorId, forceNewConversation]);

  useEffect(() => {
    if (activeView !== "borradores" || !emisorId) return;
    let active = true;
    setLoadingBorradores(true);
    setBorradoresError("");
    listarBorradores(emisorId)
      .then((items) => { if (active) setBorradores(items); })
      .catch((error) => { if (active) setBorradoresError(getError(error)); })
      .finally(() => { if (active) setLoadingBorradores(false); });
    return () => { active = false; };
  }, [activeView, emisorId, draftsReload]);

  useEffect(() => {
    if (activeView !== "historial" || !emisorId) return;
    let active = true;
    setLoadingFacturas(true);
    setHistoryError("");
    listarFacturas(emisorId)
      .then((items) => {
        if (active) setFacturas(items);
      })
      .catch((error) => {
        if (active) setHistoryError(getError(error));
      })
      .finally(() => {
        if (active) setLoadingFacturas(false);
      });
    return () => {
      active = false;
    };
  }, [activeView, emisorId, historyReload]);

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
    // Do not store the message or other personal data in browser storage.
    // The fingerprint lets the same uncertain request reuse its UUID after reload.
    const requestKey = JSON.stringify([emisorId, forceNewConversation, message]);
    const fingerprint = await hashInteractionRequest(requestKey);
    const storageKey = `facturapp:pending-interaction:${emisorId}`;
    let storedInteractionId: string | null = null;
    try {
      const raw = fingerprint ? sessionStorage.getItem(storageKey) : null;
      const stored = raw ? JSON.parse(raw) as { fingerprint?: unknown; id?: unknown } : null;
      if (stored?.fingerprint === fingerprint && typeof stored.id === "string" && INTERACTION_UUID_RE.test(stored.id)) {
        storedInteractionId = stored.id;
      }
    } catch {
      // Storage may be unavailable; in-memory idempotency still applies.
    }
    const interactionId = pendingInteractionRef.current?.requestKey === requestKey
      ? pendingInteractionRef.current.id
      : storedInteractionId ?? crypto.randomUUID();
    pendingInteractionRef.current = { requestKey, id: interactionId };
    try {
      if (fingerprint) sessionStorage.setItem(storageKey, JSON.stringify({ fingerprint, id: interactionId }));
    } catch {
      // Storage may be unavailable; do not block sending the message.
    }
    try {
      const result = await enviarMensaje(emisorId, message, interactionId, conversationId, forceNewConversation);
      if (pendingInteractionRef.current?.id === interactionId) pendingInteractionRef.current = null;
      try {
        const raw = sessionStorage.getItem(storageKey);
        const stored = raw ? JSON.parse(raw) as { id?: unknown } : null;
        if (stored?.id === interactionId) sessionStorage.removeItem(storageKey);
      } catch {
        // A stale storage entry is harmless; the backend remains idempotent.
      }
      if (result.conversacion_id) setConversationId(result.conversacion_id);
      setForceNewConversation(false);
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

  async function openSavedDraft(id: string) {
    if (!emisorId || openingDraftId) return;
    setOpeningDraftId(id);
    setBorradoresError("");
    try {
      const conversation = await obtenerBorrador(emisorId, id);
      clearPendingInteraction(emisorId);
      setConversationId(conversation.id);
      setForceNewConversation(false);
      const restored: ChatLine[] = conversation.mensajes.map((message) => ({
        id: message.id,
        role: message.role === "user" ? "user" : "assistant",
        text: message.content,
      }));
      restored.push({
        id: "borrador-" + conversation.id,
        role: "assistant",
        text: "Abrí este borrador guardado. Podés continuar la conversación y revisar sus datos; todavía no se envía a ARCA.",
        response: { ok: true, conversacion_id: conversation.id, resultado: conversation.pending_factura ?? undefined, capacidades: { borrador: true, confirmacion: false, emision: false } },
      });
      setLines(restored);
      setActiveView("asistente");
    } catch (error) {
      setBorradoresError(getError(error));
    } finally {
      setOpeningDraftId(null);
    }
  }
  async function logout() {
    clearPendingInteraction();
    await supabase.auth.signOut();
    setLines([]);
    setConversationId(undefined);
    setForceNewConversation(false);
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
                clearPendingInteraction();
                setEmisorId(e.target.value);
                setLines([]);
                setConversationId(undefined);
                setForceNewConversation(false);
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

          <div className="side-nav" aria-label="Secciones de Facturapp">
            <button
              type="button"
              className={`side-nav-btn ${activeView === "asistente" ? "active" : ""}`}
              onClick={() => setActiveView("asistente")}
            >
              <MessageCircle size={15} /> Asistente
            </button>
            <button
              type="button"
              className={`side-nav-btn ${activeView === "borradores" ? "active" : ""}`}
              onClick={() => setActiveView("borradores")}
              disabled={!emisorId}
            >
              <ClipboardList size={15} /> Borradores
            </button>
            <button
              type="button"
              className={`side-nav-btn ${activeView === "historial" ? "active" : ""}`}
              onClick={() => setActiveView("historial")}
              disabled={!emisorId}
            >
              <FileText size={15} /> Comprobantes
            </button>
          </div>

          <div className="side-tip">
            <ShieldCheck size={16} />
            <p>En esta versión podés preparar y revisar borradores. No se emiten comprobantes ni se solicita el CAE.</p>
          </div>

          <button
            type="button"
            className="outline-btn"
            onClick={() => {
              clearPendingInteraction();
              setLines([]);
              setConversationId(undefined);
              setForceNewConversation(true);
              setActiveView("asistente");
            }}
          >
            Nueva operación
          </button>
        </aside>

        <section className={`chat-panel ${activeView !== "asistente" ? "panel-hidden" : ""}`}>
          <div className="chat-heading">
            <div className="heading-icon">
              <MessageCircle size={19} />
            </div>
            <div>
              <h2>Asistente de facturación</h2>
              <p>Contanos qué necesitás facturar y te ayudamos a preparar el borrador.</p>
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
                <h3>¿Qué necesitás preparar?</h3>
                <p>
                  Describí cliente, concepto e importe. Prepararé una vista previa para que revises los datos. No se enviará a ARCA.
                </p>
                <div className="quick-actions">
                  {["Preparar una factura", "Consultar requisitos", "Preparar una nota de crédito"].map((text) => (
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
                    <DraftCard response={line.response} />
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
            <ShieldCheck size={14} /> Prototipo: solo prepara borradores. No autoriza ni emite comprobantes ante ARCA.
          </p>
        </section>
        {activeView === "historial" && (
          <section className="chat-panel history-panel">
            <div className="chat-heading">
              <div className="heading-icon">
                <FileText size={19} />
              </div>
              <div>
                <h2>Mis comprobantes</h2>
                <p>Historial registrado para el emisor seleccionado.</p>
              </div>
              <button
                type="button"
                className="outline-btn history-refresh"
                onClick={() => setHistoryReload((current) => current + 1)}
                disabled={loadingFacturas}
              >
                Actualizar
              </button>
            </div>
            <HistoryPanel facturas={facturas} loading={loadingFacturas} error={historyError} />
          </section>
        )}
        {activeView === "borradores" && (
          <section className="chat-panel history-panel">
            <div className="chat-heading">
              <div className="heading-icon"><ClipboardList size={19} /></div>
              <div>
                <h2>Mis borradores</h2>
                <p>Preparaciones guardadas que todavía no fueron enviadas a ARCA.</p>
              </div>
              <button type="button" className="outline-btn history-refresh" onClick={() => setDraftsReload((value) => value + 1)} disabled={loadingBorradores}>Actualizar</button>
            </div>
            {loadingBorradores ? (
              <div className="history-empty"><LoaderCircle className="spin" size={22} /> Cargando borradores…</div>
            ) : borradoresError ? (
              <div className="history-empty"><CircleAlert size={20} /> {borradoresError}</div>
            ) : borradores.length === 0 ? (
              <div className="history-empty"><ClipboardList size={24} /><strong>No hay borradores guardados</strong><span>Cuando prepares una factura con datos completos, aparecerá aquí para que puedas recuperarla.</span></div>
            ) : (
              <div className="history-list">
                {borradores.map((item) => {
                  const f = item.pending_factura;
                  const tipo = f.tipo_operacion === "nota_credito" ? "Nota de crédito" : f.tipo_operacion === "nota_debito" ? "Nota de débito" : "Factura";
                  const receptor = f.receptor?.razon_social || f.receptor?.condicion_iva || "Receptor sin identificar";
                  const fecha = item.created_at ? new Date(item.created_at).toLocaleString("es-AR") : "Fecha no informada";
                  return (
                    <article className="history-card" key={item.id}>
                      <div className="history-card-head"><div><strong>{tipo} {f.tipo_comprobante || ""}</strong><small>{receptor}</small></div><span className="history-status pending">Borrador</span></div>
                      <div className="history-card-body"><span>{textoSeguro(f.concepto, "Concepto pendiente")}</span><span>{numeroARS(f.importe_total)}</span></div>
                      <div className="history-card-foot"><small>{fecha}</small><button type="button" className="text-btn" onClick={() => void openSavedDraft(item.id)} disabled={openingDraftId !== null}>{openingDraftId === item.id ? "Abriendo…" : "Abrir borrador"}</button></div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}

function HistoryPanel({
  facturas,
  loading,
  error,
}: {
  facturas: FacturaEmitida[];
  loading: boolean;
  error: string;
}) {
  if (loading) {
    return <div className="history-empty"><LoaderCircle className="spin" size={22} /> Cargando comprobantes…</div>;
  }
  if (error) {
    return <div className="history-empty"><CircleAlert size={20} /> {error}</div>;
  }
  if (!facturas.length) {
    return (
      <div className="history-empty">
        <FileText size={24} />
        <strong>Todavía no hay comprobantes registrados</strong>
        <span>Los borradores preparados en esta versión no aparecen como comprobantes emitidos.</span>
      </div>
    );
  }

  return (
    <div className="history-list">
      {facturas.map((factura) => {
        const autorizado = factura.estado === "emitida" && /^\d{14}$/.test(factura.cae || "");
        const estado = autorizado
          ? "Autorizado"
          : factura.estado === "pendiente_verificacion"
          ? "Pendiente de verificación"
          : factura.estado === "rechazada"
          ? "Rechazado"
          : "Revisar registro";
        const operacion = factura.tipo_operacion === "nota_credito"
          ? "Nota de crédito"
          : factura.tipo_operacion === "nota_debito"
          ? "Nota de débito"
          : "Factura";
        const fecha = factura.fecha_emision || factura.created_at;
        const fechaDate = fecha
          ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(fecha) ? `${fecha}T12:00:00` : fecha)
          : null;
        const fechaLabel = fechaDate && !Number.isNaN(fechaDate.getTime())
          ? fechaDate.toLocaleDateString("es-AR")
          : "Fecha no informada";

        return (
          <article className="history-card" key={factura.id}>
            <div className="history-card-head">
              <div>
                <strong>{operacion} {factura.tipo_comprobante || ""}</strong>
                <small>
                  PV {String(factura.punto_venta ?? 0).padStart(4, "0")} · Nº {factura.numero_comprobante ?? "Sin número"}
                </small>
              </div>
              <span className={`history-status ${autorizado ? "authorized" : "pending"}`}>{estado}</span>
            </div>
            <div className="history-card-body">
              <span>{textoSeguro(factura.receptor_razon_social, "Receptor no informado")}</span>
              <span>{textoSeguro(factura.concepto, "Concepto no informado")}</span>
            </div>
            <div className="history-card-foot">
              <small>{fechaLabel}</small>
              <strong className="mono">{numeroARS(factura.importe_total)}</strong>
            </div>
            {factura.cae && (
              <small className="history-cae">CAE: {factura.cae} · Vto.: {factura.cae_vencimiento || "No informado"}</small>
            )}
          </article>
        );
      })}
    </div>
  );
}

function DraftCard({ response }: { response: RespuestaChat }) {
  const result = response.resultado;
  if (!result || typeof result !== "object") return null;

  const receptor = result.receptor && typeof result.receptor === "object" ? result.receptor : {};
  const missing = Array.isArray(result.campos_faltantes)
    ? result.campos_faltantes.filter((value): value is string => typeof value === "string")
    : [];

  return (
    <div className="draft-card">
      <div className="draft-title">
        <div className="draft-title-left">
          <span className="letra-badge">{textoSeguro(result.tipo_comprobante, "?")}</span>
          <div>
            <strong>Vista previa del borrador</strong>
            <small>No es un comprobante autorizado</small>
          </div>
        </div>
        <span className="draft-tag incomplete">Borrador</span>
      </div>

      <div className="draft-grid">
        <div>
          <span>COMPROBANTE</span>
          <strong>Tipo {textoSeguro(result.tipo_comprobante, "A definir")}</strong>
        </div>
        <div>
          <span>CONCEPTO</span>
          <strong>{textoSeguro(result.concepto, "A definir")}</strong>
        </div>
        <div className="full-span">
          <span>RECEPTOR</span>
          <strong>{textoSeguro(receptor.razon_social, "A definir")}</strong>
          <small>{textoSeguro(receptor.cuit || receptor.dni, "Consumidor final")}</small>
        </div>
      </div>

      <div className="amount-row">
        <span>Total estimado</span>
        <strong className="mono">{numeroARS(result.importe_total)}</strong>
      </div>

      {missing.length > 0 && (
        <div className="missing">
          <strong>Datos que faltan</strong>
          <ul>
            {missing.slice(0, 8).map((value, index) => (
              <li key={`${value}-${index}`}>{value}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="notice" style={{ marginTop: "0.75rem" }}>
        <ShieldCheck size={17} />
        <span>Revisá los datos. Este borrador no tiene número, CAE ni validez fiscal.</span>
      </div>
    </div>
  );
}
export default App;

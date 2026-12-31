import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  Bot,
  Building2,
  CircleAlert,
  ClipboardList,
  FileText,
  Gauge,
  Landmark,
  LoaderCircle,
  LogOut,
  MessageCircle,
  RotateCcw,
  Send,
  ShieldCheck,
  Trash2,
  UserRound,
  Users,
} from "lucide-react";
import { configReady, supabase } from "./lib/supabase";
import { ChatRequestError, crearEmisor, enviarMensaje, listarEmisores, listarFacturas, listarBorradores, eliminarBorrador, obtenerBorrador, obtenerUltimaConversacion, numeroARS, textoSeguro } from "./lib/chat";
import type { BorradorGuardado, Emisor, FacturaEmitida, RespuestaChat } from "./lib/chat";
import { AuthScreen, HistoryPanel, DraftCard } from "./components/AppSections";
import { ClientesPanel } from "./components/ClientesPanel";
import { MonotributoPanel } from "./features/monotributo/MonotributoPanel";
import { mensajeEstadoBorrador } from "./lib/draftStatus";

type ChatLine = {
  id: string;
  role: "user" | "assistant" | "error";
  text: string;
  response?: RespuestaChat;
};

function getError(error: unknown): string {
  return error instanceof Error ? error.message : "Ocurrió un error inesperado. Probá nuevamente.";
}

type PendingChatAttempt = {
  interactionId: string;
  message: string;
  emisorId: string;
  userId: string;
  conversationId: string | null;
  startNewConversation: boolean;
};

const INTERACTION_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function pendingAttemptStorageKey(userId: string, emisorId: string): string {
  return `facturapp:pending-attempt:v2:${userId}:${emisorId}`;
}

function App() {
  const [sessionReady, setSessionReady] = useState(false);
  const [passwordRecovery, setPasswordRecovery] = useState(() => {
    try { return sessionStorage.getItem("facturapp:password-recovery") === "1"; }
    catch { return false; }
  });
  const [authLinkError] = useState(() => {
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    return params.has("error_code")
      ? "El enlace de acceso o recuperación venció o ya fue utilizado. Solicitá uno nuevo."
      : "";
  });
  const [session, setSession] = useState<Awaited<ReturnType<typeof supabase.auth.getSession>>["data"]["session"]>(null);
  const [emisores, setEmisores] = useState<Emisor[]>([]);
  const [emisorId, setEmisorId] = useState("");
  const [lines, setLines] = useState<ChatLine[]>([]);
  const [draft, setDraft] = useState("");
  const [conversationId, setConversationId] = useState<string>();
  const [forceNewConversation, setForceNewConversation] = useState(false);
  const [loadingEmisores, setLoadingEmisores] = useState(false);
  const [issuerForm, setIssuerForm] = useState({ cuit: "", razon_social: "", condicion_iva: "Monotributista", punto_venta: "1" });
  const [savingIssuer, setSavingIssuer] = useState(false);
  const [issuerError, setIssuerError] = useState("");
  const [showIssuerForm, setShowIssuerForm] = useState(false);
  const [sending, setSending] = useState(false);
  const [pendingRetry, setPendingRetry] = useState<PendingChatAttempt | null>(null);
  const [screenError, setScreenError] = useState("");
  const [activeView, setActiveView] = useState<"asistente" | "historial" | "borradores" | "clientes" | "monotributo">("asistente");
  const [facturas, setFacturas] = useState<FacturaEmitida[]>([]);
  const [loadingFacturas, setLoadingFacturas] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [historyReload, setHistoryReload] = useState(0);
  const [borradores, setBorradores] = useState<BorradorGuardado[]>([]);
  const [loadingBorradores, setLoadingBorradores] = useState(false);
  const [borradoresError, setBorradoresError] = useState("");
  const [openingDraftId, setOpeningDraftId] = useState<string | null>(null);
  const [deletingDraftId, setDeletingDraftId] = useState<string | null>(null);
  const [draftPendingDeletion, setDraftPendingDeletion] = useState<BorradorGuardado | null>(null);
  const deletingDraftRef = useRef(false);
  const draftOperationEpochRef = useRef(0);
  const chatOperationEpochRef = useRef(0);
  const accountOperationEpochRef = useRef(0);
  const [draftsReload, setDraftsReload] = useState(0);
  const sendingRef = useRef(false);
  const endRef = useRef<HTMLDivElement>(null);
  const skipNextConversationRestoreRef = useRef(false);
  const identityRef = useRef({ userId: "", emisorId: "" });
  identityRef.current = { userId: session?.user.id ?? "", emisorId };

  function clearPendingInteraction(forEmisorId = emisorId) {
    setPendingRetry(null);
    if (!forEmisorId || !session?.user.id) return;
    try {
      sessionStorage.removeItem(pendingAttemptStorageKey(session.user.id, forEmisorId));
      sessionStorage.removeItem(`facturapp:pending-interactions:${forEmisorId}`);
      sessionStorage.removeItem(`facturapp:pending-interaction:${forEmisorId}`);
    } catch {
      // Storage may be unavailable; the server-side idempotency key remains authoritative.
    }
  }

  useEffect(() => {
    if (!session?.user.id || !emisorId) {
      setPendingRetry(null);
      return;
    }
    try {
      const raw = sessionStorage.getItem(pendingAttemptStorageKey(session.user.id, emisorId));
      const value = raw ? JSON.parse(raw) as Partial<PendingChatAttempt> : null;
      if (value && value.userId === session.user.id && value.emisorId === emisorId &&
          typeof value.interactionId === "string" && INTERACTION_UUID_RE.test(value.interactionId) &&
          typeof value.message === "string" && value.message.length > 0 &&
          (value.conversationId === null || typeof value.conversationId === "string") &&
          typeof value.startNewConversation === "boolean") {
        setPendingRetry(value as PendingChatAttempt);
        setDraft((current) => current || value.message!);
      } else {
        setPendingRetry(null);
      }
    } catch {
      setPendingRetry(null);
    }
  }, [session?.user.id, emisorId]);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) {
        setSession(data.session);
        setSessionReady(true);
      }
    }).catch(() => {
      if (active) setSessionReady(true);
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, next) => {
      if (active) {
        if (event === "PASSWORD_RECOVERY") {
          setPasswordRecovery(true);
          try { sessionStorage.setItem("facturapp:password-recovery", "1"); } catch { /* Optional recovery marker. */ }
        }
        if (event === "SIGNED_OUT") {
          setPasswordRecovery(false);
          try { sessionStorage.removeItem("facturapp:password-recovery"); } catch { /* Ignore unavailable storage. */ }
        }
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
    accountOperationEpochRef.current += 1;
    // A different account must never inherit the previous account's issuer or workspace state.
    setEmisores([]);
    setEmisorId("");
    setIssuerForm({ cuit: "", razon_social: "", condicion_iva: "Monotributista", punto_venta: "1" });
    setIssuerError("");
    setShowIssuerForm(false);
    setSavingIssuer(false);
    setLines([]);
    setDraft("");
    setConversationId(undefined);
    setForceNewConversation(false);
    setPendingRetry(null);
    setOpeningDraftId(null);
    setDeletingDraftId(null);
    setDraftPendingDeletion(null);
    draftOperationEpochRef.current += 1;
    deletingDraftRef.current = false;
    setFacturas([]);
    setBorradores([]);
    setHistoryError("");
    setBorradoresError("");
    setScreenError("");
    setLoadingFacturas(false);
    setLoadingBorradores(false);
    setActiveView("asistente");

    if (!configReady || !session) {
      setLoadingEmisores(false);
      return;
    }
    let active = true;
    setLoadingEmisores(true);
    listarEmisores()
      .then((items) => {
        if (!active) return;
        setEmisores(items);
        setEmisorId((current) => (items.some((e) => e.id === current) ? current : items[0]?.id ?? ""));
        if (!items.length) {
          setScreenError("Todavía no hay datos de quien factura vinculados a tu cuenta. Para empezar, necesitás que se carguen tus datos fiscales.");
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
  }, [session?.user.id]);

  useEffect(() => {
    if (!configReady || !session || !emisorId || forceNewConversation) return;
    if (skipNextConversationRestoreRef.current) {
      skipNextConversationRestoreRef.current = false;
      return;
    }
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
    draftOperationEpochRef.current += 1;
    chatOperationEpochRef.current += 1;
    sendingRef.current = false;
    setSending(false);
    deletingDraftRef.current = false;
    setOpeningDraftId(null);
    setDeletingDraftId(null);
    setDraftPendingDeletion(null);
  }, [session?.user.id, emisorId]);

  useEffect(() => {
    setBorradores([]);
    setBorradoresError("");
    if (!configReady || activeView !== "borradores" || !emisorId) {
      setLoadingBorradores(false);
      return;
    }
    let active = true;
    setLoadingBorradores(true);
    listarBorradores(emisorId)
      .then((items) => { if (active) setBorradores(items); })
      .catch((error) => { if (active) setBorradoresError(getError(error)); })
      .finally(() => { if (active) setLoadingBorradores(false); });
    return () => { active = false; };
  }, [activeView, emisorId, draftsReload]);

  useEffect(() => {
    setFacturas([]);
    setHistoryError("");
    if (!configReady || activeView !== "historial" || !emisorId) {
      setLoadingFacturas(false);
      return;
    }
    let active = true;
    setLoadingFacturas(true);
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

  async function send(textOverride?: string, startNewConversation = false, retryAttempt?: PendingChatAttempt, sendAsNew = false) {
    const message = (textOverride ?? draft).trim();
    if (!configReady || !message || !emisorId || !session?.user.id || sendingRef.current) return;
    if (pendingRetry && !retryAttempt && !sendAsNew) {
      setScreenError("Hay un intento cuyo resultado no se pudo confirmar. Elegí Reintentar o Enviar como nuevo.");
      return;
    }

    const isStartingNewConversation = retryAttempt?.startNewConversation ?? (forceNewConversation || startNewConversation);
    const attempt: PendingChatAttempt = retryAttempt ?? {
      interactionId: crypto.randomUUID(),
      message,
      emisorId,
      userId: session.user.id,
      conversationId: isStartingNewConversation ? null : (conversationId ?? null),
      startNewConversation: isStartingNewConversation,
    };
    if (attempt.message !== message || attempt.emisorId !== emisorId || attempt.userId !== session.user.id) {
      setScreenError("El intento pendiente no coincide con la sesión o el mensaje actual. Enviá como nuevo si querés iniciar otra operación.");
      return;
    }

    // Lock synchronously before any asynchronous work; persist the exact request before fetch.
    const requestEpoch = chatOperationEpochRef.current;
    sendingRef.current = true;
    setDraft("");
    setSending(true);
    setScreenError("");
    setPendingRetry(attempt);
    try {
      sessionStorage.setItem(pendingAttemptStorageKey(attempt.userId, attempt.emisorId), JSON.stringify(attempt));
    } catch {
      // In-memory retry remains available; a reload may require the user to start a new operation.
    }
    if (!retryAttempt) setLines((prev) => [...prev, { id: crypto.randomUUID(), role: "user", text: message }]);

    try {
      const result = await enviarMensaje(
        attempt.emisorId,
        attempt.message,
        attempt.interactionId,
        attempt.conversationId ?? undefined,
        attempt.startNewConversation
      );
      if (requestEpoch !== chatOperationEpochRef.current || identityRef.current.userId !== attempt.userId || identityRef.current.emisorId !== attempt.emisorId) return;
      setPendingRetry(null);
      try {
        sessionStorage.removeItem(pendingAttemptStorageKey(attempt.userId, attempt.emisorId));
      } catch {
        // A stale local copy cannot override the completed server result.
      }
      if (result.conversacion_id) setConversationId(result.conversacion_id);
      if (attempt.startNewConversation) skipNextConversationRestoreRef.current = true;
      setForceNewConversation(false);
      const parsed = result.resultado;
      const assistantText = mensajeEstadoBorrador(
        parsed?.mensaje_para_usuario,
        parsed,
        "Recibí la respuesta, pero no contiene un mensaje legible."
      );
      setLines((prev) => [...prev, { id: crypto.randomUUID(), role: "assistant", text: assistantText, response: result }]);
    } catch (err) {
      if (requestEpoch !== chatOperationEpochRef.current || identityRef.current.userId !== attempt.userId || identityRef.current.emisorId !== attempt.emisorId) return;
      const definitiveClientResponse = err instanceof ChatRequestError &&
        err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429;
      if (definitiveClientResponse) {
        // A definitive rejection is not an uncertain attempt; the next submit gets a fresh UUID.
        setPendingRetry(null);
        try {
          sessionStorage.removeItem(pendingAttemptStorageKey(attempt.userId, attempt.emisorId));
        } catch {
          // A stale copy is harmless; it will be validated against the current user and issuer.
        }
      } else {
        // Network errors, 202 processing, throttling and 5xx preserve the exact original attempt.
        setPendingRetry(attempt);
      }
      setDraft(attempt.message);
      setLines((prev) => [...prev, { id: crypto.randomUUID(), role: "error", text: getError(err) }]);
    } finally {
      // An older request must not unlock or change the loading state of a newer identity.
      if (requestEpoch === chatOperationEpochRef.current) {
        sendingRef.current = false;
        setSending(false);
      }
    }
  }
  function startInvoiceForClient(client: { nombre: string; cuit: string | null; condicion_iva: string | null }) {
    if (!emisorId) {
      setScreenError("Seleccioná o cargá un emisor antes de preparar una factura.");
      return;
    }
    if (pendingRetry) {
      setScreenError("Hay un envío anterior cuyo resultado no se confirmó. Reintentá ese mismo envío antes de iniciar otra factura.");
      return;
    }
    if (sendingRef.current) {
      setScreenError("Esperá a que termine la respuesta actual antes de iniciar una factura desde la agenda.");
      return;
    }
    const details = [
      `Nombre o razón social: ${client.nombre}`,
      `CUIT: ${client.cuit || "pendiente de informar"}`,
      `Condición frente al IVA: ${client.condicion_iva || "pendiente de informar"}`,
    ].join("\n");
    const message = [
      "Quiero preparar una factura para este cliente de mi agenda. Usá estos datos como datos del receptor y no inventes los que falten:",
      details,
      "No inventes ni completes los campos pendientes. Pedime en un solo mensaje todos los datos que falten para poder preparar el borrador: CUIT válido cuando corresponda, condición frente al IVA, descripción concreta del bien o servicio e importe total. Conservá el nombre y cualquier otro dato que sí esté informado. No digas que vas a emitir o enviar el comprobante.",
    ].join("\n\n");
    setLines([]);
    setConversationId(undefined);
    setForceNewConversation(true);
    setActiveView("asistente");
    void send(message, true);
  }

  async function deleteSavedDraft(id: string) {
    if (!emisorId || deletingDraftRef.current || deletingDraftId || openingDraftId) return;
    const requestUserId = session?.user.id ?? "";
    const requestEmisorId = emisorId;
    const requestEpoch = draftOperationEpochRef.current;
    deletingDraftRef.current = true;
    setDeletingDraftId(id);
    setBorradoresError("");
    try {
      await eliminarBorrador(requestEmisorId, id);
      if (identityRef.current.userId !== requestUserId || identityRef.current.emisorId !== requestEmisorId) return;
      setBorradores((current) => current.filter((item) => item.id !== id));
      setDraftPendingDeletion((current) => current?.id === id ? null : current);
      setLines((current) => current.map((line) =>
        line.response?.conversacion_id === id
          ? { ...line, text: "Eliminaste este borrador. La conversación se conservó.", response: undefined }
          : line
      ));
      if (conversationId === id) setConversationId(id);
    } catch (error) {
      if (identityRef.current.userId === requestUserId && identityRef.current.emisorId === requestEmisorId) setBorradoresError(getError(error));
    } finally {
      if (draftOperationEpochRef.current === requestEpoch) {
        deletingDraftRef.current = false;
        setDeletingDraftId(null);
      }
    }
  }

  async function openSavedDraft(id: string) {
    if (!emisorId || openingDraftId) return;
    if (pendingRetry) {
      setBorradoresError("Hay un envío anterior cuyo resultado no se confirmó. Reintentá ese mismo envío antes de abrir otro borrador.");
      return;
    }
    const requestUserId = session?.user.id ?? "";
    const requestEmisorId = emisorId;
    const requestEpoch = draftOperationEpochRef.current;
    setOpeningDraftId(id);
    setBorradoresError("");
    try {
      const conversation = await obtenerBorrador(requestEmisorId, id);
      if (identityRef.current.userId !== requestUserId || identityRef.current.emisorId !== requestEmisorId) return;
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
      if (identityRef.current.userId === requestUserId && identityRef.current.emisorId === requestEmisorId) setBorradoresError(getError(error));
    } finally {
      if (draftOperationEpochRef.current === requestEpoch) setOpeningDraftId(null);
    }
  }
  async function submitIssuer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingIssuer || !session?.user.id) return;
    const requestUserId = session.user.id;
    const requestAccountEpoch = accountOperationEpochRef.current;
    setSavingIssuer(true);
    setIssuerError("");
    try {
      const created = await crearEmisor({ cuit: issuerForm.cuit, razon_social: issuerForm.razon_social.trim(), condicion_iva: issuerForm.condicion_iva, punto_venta: Number(issuerForm.punto_venta) });
      if (accountOperationEpochRef.current !== requestAccountEpoch || identityRef.current.userId !== requestUserId) return;
      setEmisores((current) => current.some((item) => item.id === created.id) ? current : [...current, created]);
      setEmisorId(created.id);
      setScreenError("");
      setIssuerForm({ cuit: "", razon_social: "", condicion_iva: "Monotributista", punto_venta: "1" });
      setShowIssuerForm(false);
      setLines([]);
      setConversationId(undefined);
    } catch (error) {
      if (accountOperationEpochRef.current === requestAccountEpoch && identityRef.current.userId === requestUserId) setIssuerError(getError(error));
    } finally {
      if (accountOperationEpochRef.current === requestAccountEpoch && identityRef.current.userId === requestUserId) setSavingIssuer(false);
    }
  }

  async function logout() {
    const { error } = await supabase.auth.signOut();
    if (error) {
      setScreenError("No se pudo cerrar la sesión. Comprobá tu conexión e intentá nuevamente.");
      return;
    }
    clearPendingInteraction();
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
  if (!configReady) {
    return (
      <div className="loading-screen">
        <section role="alert" aria-live="polite">
          <h1>Entorno de prueba sin backend aislado</h1>
          <p>Por seguridad, Facturapp bloqueó la conexión porque este sitio no tiene credenciales de un proyecto Supabase de pruebas. Configurá un proyecto separado para habilitar el preview.</p>
          <p>No se enviaron solicitudes ni datos al backend de producción.</p>
        </section>
      </div>
    );
  }
  if (passwordRecovery) {
    return <AuthScreen recoveryMode onPasswordUpdated={() => {
      setPasswordRecovery(false);
      try { sessionStorage.removeItem("facturapp:password-recovery"); } catch { /* Ignore unavailable storage. */ }
    }} />;
  }
  if (!session) return <AuthScreen initialError={authLinkError} />;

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
            <span className="dot" /> Sesión iniciada
          </span>
          <button className="icon-btn" title="Cerrar sesión" onClick={logout}>
            <LogOut size={18} />
          </button>
        </div>
      </header>

      <details className="emisor-compacto">
        <summary>
          <Building2 size={16} />
          <span>
            {currentEmisor
              ? `${currentEmisor.razon_social || "Emisor"} · ${currentEmisor.cuit || "sin CUIT"}${currentEmisor.condicion_iva ? ` · ${currentEmisor.condicion_iva}` : ""}`
              : "Seleccionar emisor"}
          </span>
        </summary>
        <div className="emisor-compacto-body">
          {loadingEmisores ? (
            <div className="skeleton">
              <span />
              <span />
            </div>
          ) : (
            <select
              value={emisorId}
              onChange={(e) => {
                setPendingRetry(null);
                setEmisorId(e.target.value);
                setLines([]);
                setConversationId(undefined);
                setForceNewConversation(false);
              }}
              disabled={!emisores.length || sending}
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

          {emisores.length > 0 && !showIssuerForm && (
            <button type="button" className="outline-btn issuer-add-btn" onClick={() => { setIssuerError(""); setShowIssuerForm(true); }}>
              Agregar otro emisor
            </button>
          )}

          {currentEmisor && (
            <div className="emisor-tarjeta">
              <div className="emisor-row">
                <span className="emisor-label">CUIT</span>
                <strong className="mono">{currentEmisor.cuit || "No informado"}</strong>
              </div>
              <div className="emisor-row">
                <span className="emisor-label">SITUACIÓN FRENTE AL IVA</span>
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
        </div>
      </details>

      <main className="workspace">
        {!loadingEmisores && (emisores.length === 0 || showIssuerForm) && (
          <section className="issuer-onboarding" aria-labelledby="issuer-onboarding-title">
            <div className="heading-icon"><Building2 size={20} /></div>
            <h2 id="issuer-onboarding-title">{emisores.length ? "Agregar otro emisor" : "Completá los datos de quien factura"}</h2>
            <p>{emisores.length ? "Incorporá otra empresa o actividad a esta cuenta. Cada emisor tendrá sus propios comprobantes y conversaciones." : "Estos datos identifican al titular de la cuenta y quedarán vinculados a tu usuario."}</p>
            <form onSubmit={submitIssuer} className="issuer-form">
              <label>CUIT del titular
                <input value={issuerForm.cuit} onChange={(e) => setIssuerForm((v) => ({ ...v, cuit: e.target.value }))} inputMode="numeric" autoComplete="off" placeholder="11 dígitos, con o sin guiones" maxLength={13} required />
              </label>
              <label>Nombre o razón social
                <input value={issuerForm.razon_social} onChange={(e) => setIssuerForm((v) => ({ ...v, razon_social: e.target.value }))} maxLength={160} autoComplete="organization" required />
              </label>
              <label>Condición frente al IVA
                <select value={issuerForm.condicion_iva} onChange={(e) => setIssuerForm((v) => ({ ...v, condicion_iva: e.target.value }))}>
                  <option value="Monotributista">Monotributista</option>
                  <option value="Responsable Inscripto">Responsable Inscripto</option>
                  <option value="Exento">Exento</option>
                </select>
              </label>
              <label>Punto de venta de ARCA
                <input type="number" min="1" max="99999" step="1" value={issuerForm.punto_venta} onChange={(e) => setIssuerForm((v) => ({ ...v, punto_venta: e.target.value }))} required />
              </label>
              {issuerError && <div className="notice error" role="alert">{issuerError}</div>}
              <button type="submit" className="primary-btn" disabled={savingIssuer}>{savingIssuer ? "Guardando datos…" : emisores.length ? "Guardar emisor" : "Guardar datos fiscales"}</button>
            </form>
            {emisores.length > 0 && <button type="button" className="outline-btn" onClick={() => { setShowIssuerForm(false); setIssuerError(""); setIssuerForm({ cuit: "", razon_social: "", condicion_iva: "Monotributista", punto_venta: "1" }); }}>Cancelar</button>}
            <small>Ingresá los datos tal como figuran en tu constancia. Facturapp no consulta padrones ni verifica titularidad ante ARCA. Esta acción no emite comprobantes ni solicita CAE.</small>
          </section>
        )}
        <aside className="sidebar">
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
            <button
              type="button"
              className={`side-nav-btn ${activeView === "clientes" ? "active" : ""}`}
              onClick={() => setActiveView("clientes")}
            >
              <Users size={15} /> Clientes
            </button>
            <button
              type="button"
              className={`side-nav-btn ${activeView === "monotributo" ? "active" : ""}`}
              onClick={() => setActiveView("monotributo")}
              disabled={!emisorId}
            >
              <Gauge size={15} /> Mi Monotributo
            </button>
          </div>
        </aside>

        <section className={`chat-panel ${activeView !== "asistente" ? "panel-hidden" : ""}`} style={!emisorId ? { display: "none" } : undefined}>
          <div className="chat-heading">
            <div className="heading-icon">
              <MessageCircle size={19} />
            </div>
            <div>
              <h2>Asistente de facturación</h2>
              <p>Contanos qué necesitás facturar y te ayudamos a preparar el borrador.</p>
            </div>
            <button
              type="button"
              className="primary-btn new-operation-btn"
              onClick={() => {
                if (pendingRetry) {
                  setScreenError("Hay un envío anterior cuyo resultado no se confirmó. Reintentá ese mismo envío antes de iniciar otra operación.");
                  return;
                }
                clearPendingInteraction();
                setLines([]);
                setConversationId(undefined);
                setForceNewConversation(true);
                setActiveView("asistente");
              }}
            >
              <RotateCcw size={15} /> Nueva operación
            </button>
          </div>

          {screenError && (
            <div className="notice error global-notice">
              <CircleAlert size={18} />
              <span>{screenError}</span>
              <button
                type="button"
                className="text-btn"
                onClick={() => {
                  const requestUserId = session?.user.id ?? "";
                  const requestEpoch = accountOperationEpochRef.current;
                  if (!requestUserId) return;
                  setScreenError("");
                  setLoadingEmisores(true);
                  listarEmisores()
                    .then((items) => {
                      if (accountOperationEpochRef.current === requestEpoch && identityRef.current.userId === requestUserId) {
                        setEmisores(items);
                        setEmisorId((current) => (items.some((issuer) => issuer.id === current) ? current : items[0]?.id ?? ""));
                      }
                    })
                    .catch((e) => {
                      if (accountOperationEpochRef.current === requestEpoch && identityRef.current.userId === requestUserId) setScreenError(getError(e));
                    })
                    .finally(() => {
                      if (accountOperationEpochRef.current === requestEpoch && identityRef.current.userId === requestUserId) setLoadingEmisores(false);
                    });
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
              if (pendingRetry) {
                setScreenError("Hay un intento pendiente. Elegí Reintentar o Enviar como nuevo.");
                return;
              }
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
          {pendingRetry && (
            <div className="pending-retry" role="status">
              <p>El resultado del último envío es incierto. No se enviará automáticamente otra vez.</p>
              <div className="composer-actions">
                <button type="button" className="outline-btn" disabled={sending} onClick={() => void send(pendingRetry.message, pendingRetry.startNewConversation, pendingRetry)}>
                  Reintentar el mismo intento
                </button>
                <button type="button" className="primary-btn" disabled={sending || !draft.trim()} onClick={() => {
                  const nextMessage = draft.trim();
                  clearPendingInteraction();
                  setScreenError("");
                  void send(nextMessage, false, undefined, true);
                }}>
                  Enviar como nuevo
                </button>
              </div>
            </div>
          )}

          <p className="disclaimer">
            <ShieldCheck size={14} /> Prototipo: solo prepara borradores. No autoriza ni emite comprobantes ante ARCA.
          </p>
        </section>
        {activeView === "clientes" && (
          <section className="chat-panel history-panel">
            <div className="chat-heading">
              <div className="heading-icon"><Users size={19} /></div>
              <div>
                <h2>Agenda de clientes</h2>
                <p>Tu agenda personal, compartida entre todos tus emisores.</p>
              </div>
            </div>
            <ClientesPanel userId={session.user.id} onUseForInvoice={startInvoiceForClient} invoiceDisabled={!emisorId || sending} />
          </section>
        )}
        {activeView === "monotributo" && (
          <MonotributoPanel
            emisorId={emisorId}
            userId={session.user.id}
            emisorNombre={currentEmisor?.razon_social || currentEmisor?.cuit || "Emisor seleccionado"}
            cuitEmisor={currentEmisor?.cuit || ""}
          />
        )}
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
                      <div className="history-card-foot">
                        <small>{fecha}</small>
                        <div className="draft-actions">
                          <button type="button" className="text-btn" onClick={() => void openSavedDraft(item.id)} disabled={openingDraftId !== null || deletingDraftId !== null}>
                            {openingDraftId === item.id ? "Abriendo…" : "Abrir borrador"}
                          </button>
                          <button type="button" className="text-btn danger-btn" onClick={() => setDraftPendingDeletion(item)} disabled={openingDraftId !== null || deletingDraftId !== null} aria-label="Solicitar eliminación del borrador">
                            <Trash2 size={14} /> {deletingDraftId === item.id ? "Eliminando…" : "Eliminar"}
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}
        <nav className="bottom-nav" aria-label="Navegación principal">
          <button type="button" className={activeView === "asistente" ? "bottom-nav-btn active" : "bottom-nav-btn"} aria-current={activeView === "asistente" ? "page" : undefined} onClick={() => setActiveView("asistente")}>
            <MessageCircle size={19} /><span>Asistente</span>
          </button>
          <button type="button" className={activeView === "borradores" ? "bottom-nav-btn active" : "bottom-nav-btn"} aria-current={activeView === "borradores" ? "page" : undefined} onClick={() => setActiveView("borradores")} disabled={!emisorId}>
            <ClipboardList size={19} /><span>Borradores</span>
          </button>
          <button type="button" className={activeView === "historial" ? "bottom-nav-btn active" : "bottom-nav-btn"} aria-current={activeView === "historial" ? "page" : undefined} onClick={() => setActiveView("historial")} disabled={!emisorId}>
            <FileText size={19} /><span>Comprobantes</span>
          </button>
          <button type="button" className={activeView === "clientes" ? "bottom-nav-btn active" : "bottom-nav-btn"} aria-current={activeView === "clientes" ? "page" : undefined} onClick={() => setActiveView("clientes")}>
            <Users size={19} /><span>Clientes</span>
          </button>
          <button type="button" className={activeView === "monotributo" ? "bottom-nav-btn active" : "bottom-nav-btn"} aria-current={activeView === "monotributo" ? "page" : undefined} onClick={() => setActiveView("monotributo")} disabled={!emisorId}>
            <Gauge size={19} /><span>Mi Monotributo</span>
          </button>
        </nav>
        {draftPendingDeletion && (
          <div className="confirmation-backdrop" role="presentation">
            <section className="confirmation-dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-draft-title" aria-describedby="delete-draft-description">
              <div className="confirmation-icon"><Trash2 size={21} /></div>
              <h2 id="delete-draft-title">¿Eliminar este borrador?</h2>
              <p id="delete-draft-description">Vas a eliminar la preparación guardada. Esta acción no se puede deshacer; la conversación se conservará.</p>
              <div className="confirmation-summary">
                <strong>{draftPendingDeletion.pending_factura.tipo_operacion === "nota_credito" ? "Nota de crédito" : draftPendingDeletion.pending_factura.tipo_operacion === "nota_debito" ? "Nota de débito" : "Factura"} {draftPendingDeletion.pending_factura.tipo_comprobante || ""}</strong>
                <span>{textoSeguro(draftPendingDeletion.pending_factura.receptor?.razon_social, "Receptor sin identificar")}</span>
                <strong className="mono">{numeroARS(draftPendingDeletion.pending_factura.importe_total)}</strong>
                <small>{draftPendingDeletion.created_at ? new Date(draftPendingDeletion.created_at).toLocaleString("es-AR") : "Fecha no informada"}</small>
              </div>
              <div className="confirmation-actions">
                <button type="button" className="outline-btn" onClick={() => setDraftPendingDeletion(null)} disabled={deletingDraftId !== null}>Cancelar</button>
                <button type="button" className="primary-btn confirmation-delete" onClick={() => void deleteSavedDraft(draftPendingDeletion.id)} disabled={deletingDraftId !== null}>
                  <Trash2 size={15} /> {deletingDraftId === draftPendingDeletion.id ? "Eliminando…" : "Sí, eliminar borrador"}
                </button>
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}

export default App;

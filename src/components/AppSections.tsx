import { useState } from "react";
import type { FormEvent } from "react";
import {
  CheckCircle2,
  CircleAlert,
  FileText,
  Landmark,
  LoaderCircle,
  ShieldCheck,
} from "lucide-react";
import { configReady, supabase } from "../lib/supabase";
import { verificarPasswordNoFiltrada } from "../lib/passwordSecurity";
import { numeroARS, textoSeguro } from "../lib/chat";
import { camposFaltantesUnicos } from "../lib/draftStatus";
import type { FacturaEmitida, RespuestaChat } from "../lib/chat";

type AuthMode = "login" | "signup" | "reset" | "update";

function getError(error: unknown): string {
  return error instanceof Error ? error.message : "Ocurrió un error inesperado. Probá nuevamente.";
}

export function AuthScreen({ recoveryMode = false, initialError = "", onPasswordUpdated }: { recoveryMode?: boolean; initialError?: string; onPasswordUpdated?: () => void }) {
  const [mode, setMode] = useState<AuthMode>(recoveryMode ? "update" : "login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(initialError);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (!configReady) throw new Error("Faltan configurar VITE_SUPABASE_URL o VITE_SUPABASE_ANON_KEY en las variables de entorno.");
      if (mode === "login") {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
        setPassword("");
      } else if (mode === "signup") {
        await verificarPasswordNoFiltrada(password);
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
        setPassword("");
        if (!data.session) setMessage("Cuenta creada. Revisá tu correo para confirmar el registro.");
      } else if (mode === "reset") {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: window.location.origin,
        });
        if (error) throw error;
        setMessage("Si el correo está registrado, recibirás instrucciones para recuperar el acceso.");
      } else {
        await verificarPasswordNoFiltrada(password);
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        setPassword("");
        setMessage("La contraseña se actualizó correctamente. Ya podés continuar.");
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

        {!recoveryMode && <div className="auth-tabs">
          <button
            type="button"
            className={mode === "login" ? "active" : ""}
            onClick={() => {
              setMode("login");
              setPassword("");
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
              setPassword("");
              setError("");
              setMessage("");
            }}
          >
            Crear cuenta
          </button>
        </div>}

        <form onSubmit={submit} className="form-stack">
          {mode !== "update" && (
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
          )}
          {mode !== "reset" && (
            <label>
              {mode === "update" ? "Nueva contraseña" : "Contraseña"}
              <input
                type="password"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                minLength={mode === "signup" || mode === "update" ? 12 : 6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </label>
          )}
          {(mode === "signup" || mode === "update") && (
            <p className="muted">Usá al menos 12 caracteres. {mode === "signup" ? "Antes de crear la cuenta verificamos que no figure en filtraciones conocidas; la contraseña no se envía a ese servicio." : "Antes de actualizarla verificamos que no figure en filtraciones conocidas; la contraseña no se envía a ese servicio."}</p>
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
          {!(mode === "update" && message) && (
            <button className="primary-btn full" disabled={busy || !configReady}>
              {busy ? <LoaderCircle className="spin" size={18} /> : null}
              {mode === "login" ? "Ingresar al portal" : mode === "signup" ? "Crear cuenta" : mode === "reset" ? "Enviar instrucciones" : "Actualizar contraseña"}
            </button>
          )}
          {mode === "update" && message && (
            <button type="button" className="primary-btn full" onClick={onPasswordUpdated}>Continuar a Facturapp</button>
          )}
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
        {(mode === "reset" || (mode === "update" && !recoveryMode)) && !message && (
          <button type="button" className="text-btn" onClick={() => setMode("login")}>
            Volver a ingresar
          </button>
        )}

        <div className="security-note">
          <ShieldCheck size={16} /> Supabase Auth gestiona el acceso; Facturapp no almacena contraseñas.
        </div>
      </section>
    </main>
  );
}

export function HistoryPanel({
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

export function DraftCard({ response }: { response: RespuestaChat }) {
  const result = response.resultado;
  if (!result || typeof result !== "object") return null;

  if (!["emitir_factura", "info_faltante"].includes(String(result.accion ?? ""))) return null;
  const isReadyDraft = result.accion === "emitir_factura";
  const receptor = result.receptor && typeof result.receptor === "object" ? result.receptor : {};
  const missing = camposFaltantesUnicos(result.campos_faltantes);

  return (
    <div className="draft-card">
      <div className="draft-title">
        <div className="draft-title-left">
          <span className="letra-badge">{textoSeguro(result.tipo_comprobante, "?")}</span>
          <div>
            <strong>{isReadyDraft ? "Vista previa del borrador" : "Datos de la operación"}</strong>
            <small>{isReadyDraft ? "No es un comprobante autorizado" : "Todavía no es un borrador preparado"}</small>
          </div>
        </div>
        <span className="draft-tag incomplete">{isReadyDraft ? "Borrador" : "Incompleto"}</span>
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
          <strong>{textoSeguro(receptor.razon_social, "Nombre pendiente")}</strong>
          <small>{textoSeguro(receptor.condicion_iva, "Condición frente al IVA pendiente")}</small>
          {(receptor.cuit || receptor.dni) && (
            <small>{receptor.cuit ? `CUIT ${receptor.cuit}` : `DNI ${receptor.dni}`}</small>
          )}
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
        <span>{isReadyDraft
          ? "Revisá los datos. Este borrador no tiene número, CAE ni validez fiscal."
          : "Todavía no se guardó como borrador. Completá y validá los datos pendientes. No se envía a ARCA."}</span>
      </div>
    </div>
  );
}

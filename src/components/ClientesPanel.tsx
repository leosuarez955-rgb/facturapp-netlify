import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Search, UserPlus, Users, Pencil, Trash2, X, Save, LoaderCircle, CircleAlert, FilePlus2 } from "lucide-react";
import { supabase } from "../lib/supabase";
import { normalizarCuit, validarCuit } from "../lib/cuit";

type Cliente = {
  id: string;
  nombre: string;
  cuit: string | null;
  condicion_iva: string | null;
  email: string | null;
  telefono: string | null;
  notas: string | null;
  created_at: string;
  updated_at: string;
};

type FormState = {
  nombre: string;
  cuit: string;
  condicion_iva: string;
  email: string;
  telefono: string;
  notas: string;
};

const emptyForm: FormState = { nombre: "", cuit: "", condicion_iva: "", email: "", telefono: "", notas: "" };

export function ClientesPanel({ userId, onUseForInvoice, invoiceDisabled = false }: { userId: string; onUseForInvoice: (client: Pick<Cliente, "nombre" | "cuit" | "condicion_iva">) => void; invoiceDisabled?: boolean }) {
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [query, setQuery] = useState("");
  const [form, setForm] = useState<FormState>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const activeRef = useRef(true);
  const operationEpochRef = useRef(0);
  const userIdRef = useRef(userId);
  userIdRef.current = userId;

  async function load() {
    const requestEpoch = operationEpochRef.current;
    setLoading(true);
    setError("");
    const { data, error: loadError } = await supabase
      .from("clientes")
      .select("id,nombre,cuit,condicion_iva,email,telefono,notas,created_at,updated_at")
      .order("nombre", { ascending: true });
    if (!activeRef.current || operationEpochRef.current !== requestEpoch || userIdRef.current !== userId) return;
    if (loadError) {
      setClientes([]);
      setError(loadError.code === "42P01" || loadError.code === "PGRST205"
      ? "La agenda todavía no está habilitada en la base de datos. Falta aplicar la migración revisada."
      : loadError.message);
    } else setClientes((data ?? []) as Cliente[]);
    setLoading(false);
  }

  useEffect(() => {
    const effectEpoch = ++operationEpochRef.current;
    activeRef.current = true;
    setClientes([]);
    setQuery("");
    setForm(emptyForm);
    setEditingId(null);
    setShowForm(false);
    setSaving(false);
    setError("");
    setNotice("");
    void load();
    return () => {
      activeRef.current = false;
      if (operationEpochRef.current === effectEpoch) operationEpochRef.current += 1;
    };
  }, [userId]);

  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase("es-AR");
    if (!term) return clientes;
    return clientes.filter((client) =>
      [client.nombre, client.cuit ?? "", client.email ?? "", client.telefono ?? ""]
        .some((value) => value.toLocaleLowerCase("es-AR").includes(term))
    );
  }, [clientes, query]);

  function startNew() {
    setEditingId(null);
    setForm(emptyForm);
    setNotice("");
    setError("");
    setShowForm(true);
  }

  function startEdit(client: Cliente) {
    setEditingId(client.id);
    setForm({
      nombre: client.nombre,
      cuit: client.cuit ?? "",
      condicion_iva: client.condicion_iva ?? "",
      email: client.email ?? "",
      telefono: client.telefono ?? "",
      notas: client.notas ?? "",
    });
    setNotice("");
    setError("");
    setShowForm(true);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    const nombre = form.nombre.trim();
    const cuit = normalizarCuit(form.cuit);
    if (!nombre) { setError("Ingresá el nombre o razón social del cliente."); return; }
    if (cuit && !validarCuit(cuit)) { setError("El CUIT no es válido. Revisá los 11 dígitos y el dígito verificador."); return; }
    const requestUserId = userId;
    const requestEpoch = operationEpochRef.current;
    setSaving(true);
    const payload = {
      nombre,
      cuit: cuit || null,
      condicion_iva: form.condicion_iva || null,
      email: form.email.trim() || null,
      telefono: form.telefono.trim() || null,
      notas: form.notas.trim() || null,
    };
    const result = editingId
      ? await supabase.from("clientes").update(payload).eq("id", editingId)
      : await supabase.from("clientes").insert(payload);
    if (!activeRef.current || operationEpochRef.current !== requestEpoch || userIdRef.current !== requestUserId) return;
    setSaving(false);
    if (result.error) {
      setError(result.error.code === "23505"
        ? "Ya existe un cliente con ese CUIT en tu agenda."
        : result.error.message);
      return;
    }
    setShowForm(false);
    setForm(emptyForm);
    setEditingId(null);
    setNotice(editingId ? "Cliente actualizado." : "Cliente guardado.");
    await load();
  }

  async function remove(client: Cliente) {
    if (!window.confirm(`¿Eliminar a ${client.nombre} de la agenda? Esta acción no se puede deshacer.`)) return;
    setError("");
    const requestUserId = userId;
    const requestEpoch = operationEpochRef.current;
    const { error: deleteError } = await supabase.from("clientes").delete().eq("id", client.id);
    if (!activeRef.current || operationEpochRef.current !== requestEpoch || userIdRef.current !== requestUserId) return;
    if (deleteError) setError(deleteError.message);
    else {
      setClientes((current) => current.filter((item) => item.id !== client.id));
      setNotice("Cliente eliminado de la agenda.");
    }
  }

  return (
    <div className="clients-content">
      <div className="clients-toolbar">
        <label className="clients-search"><Search size={17} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar por nombre, CUIT o contacto" /></label>
        <button type="button" className="primary-btn clients-add" onClick={startNew}><UserPlus size={16} /> Nuevo cliente</button>
      </div>
      <p className="clients-source-note">Los datos se guardan en tu cuenta y están disponibles para todos tus emisores. Facturapp no consulta ni completa identidades fiscales por fuentes de terceros.</p>
      {notice && <div className="notice success">{notice}</div>}
      {error && <div className="notice error"><CircleAlert size={17} />{error}</div>}
      {showForm && (
        <form className="client-form" onSubmit={(event) => void save(event)}>
          <div className="client-form-heading"><strong>{editingId ? "Editar cliente" : "Nuevo cliente"}</strong><button type="button" className="icon-btn" aria-label="Cerrar formulario" onClick={() => setShowForm(false)}><X size={17} /></button></div>
          <label>Nombre o razón social *<input required maxLength={160} value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} /></label>
          <div className="client-form-grid">
            <label>CUIT<input inputMode="numeric" maxLength={13} placeholder="20-12345678-9" value={form.cuit} onChange={(e) => setForm({ ...form, cuit: e.target.value })} /></label>
            <label>Condición frente al IVA<select value={form.condicion_iva} onChange={(e) => setForm({ ...form, condicion_iva: e.target.value })}><option value="">No informada</option><option>Responsable inscripto</option><option>Monotributista</option><option>Exento</option><option>Consumidor final</option><option>No alcanzado</option></select></label>
            <label>Correo electrónico<input type="email" maxLength={254} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
            <label>Teléfono<input type="tel" maxLength={40} value={form.telefono} onChange={(e) => setForm({ ...form, telefono: e.target.value })} /></label>
          </div>
          <label>Notas internas<textarea rows={2} maxLength={1000} value={form.notas} onChange={(e) => setForm({ ...form, notas: e.target.value })} /></label>
          <div className="client-form-actions"><button type="button" className="outline-btn" onClick={() => setShowForm(false)}>Cancelar</button><button type="submit" className="primary-btn" disabled={saving}>{saving ? <LoaderCircle className="spin" size={16} /> : <Save size={16} />} Guardar cliente</button></div>
        </form>
      )}
      {loading ? <div className="history-empty"><LoaderCircle className="spin" size={22} /> Cargando agenda…</div> : filtered.length === 0 ? (
        <div className="history-empty"><Users size={25} /><strong>{query ? "No hay coincidencias" : "Todavía no tenés clientes"}</strong><span>{query ? "Probá con otro nombre o CUIT." : "Guardá tus clientes para reutilizar sus datos al preparar comprobantes."}</span></div>
      ) : (
        <div className="clients-list">{filtered.map((client) => <article className="client-card" key={client.id}>
          <div className="client-card-main"><strong>{client.nombre}</strong><span>{client.cuit ? `CUIT ${client.cuit}` : "CUIT no informado"} · {client.condicion_iva || "Condición IVA pendiente"}</span>{(client.email || client.telefono) && <small>{[client.email, client.telefono].filter(Boolean).join(" · ")}</small>}{client.notas && <small>{client.notas}</small>}</div>
          <div className="client-card-actions"><button type="button" className="text-btn" onClick={() => onUseForInvoice({ nombre: client.nombre, cuit: client.cuit, condicion_iva: client.condicion_iva })} disabled={invoiceDisabled} title={invoiceDisabled ? "Esperá a que termine la respuesta actual" : "Iniciar una factura con los datos de este cliente"}><FilePlus2 size={15} /> Facturar a este cliente</button><button type="button" className="text-btn" onClick={() => startEdit(client)} aria-label={`Editar ${client.nombre}`}><Pencil size={15} /> Editar</button><button type="button" className="text-btn danger-btn" onClick={() => void remove(client)} aria-label={`Eliminar ${client.nombre}`}><Trash2 size={15} /> Eliminar</button></div>
        </article>)}</div>
      )}
    </div>
  );
}

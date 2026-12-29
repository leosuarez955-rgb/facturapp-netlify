import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import forge from "npm:node-forge@1.3.1";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const ENDPOINTS = {
  homologacion: {
    wsaa: "https://wsaahomo.afip.gov.ar/ws/services/LoginCms",
    wsfe: "https://wswhomo.afip.gov.ar/wsfev1/service.asmx",
  },
  produccion: {
    wsaa: "https://wsaa.afip.gov.ar/ws/services/LoginCms",
    wsfe: "https://servicios1.afip.gov.ar/wsfev1/service.asmx",
  },
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function escapeXml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function toCents(n: number): number {
  const s = String(n);
  return s.includes("e") ? Math.round(n * 100) : Math.round(Number(`${s}e2`));
}

function fromCents(c: number): number {
  return c / 100;
}

function hoyArgentinaYYYYMMDD(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}${m}${d}`;
}

function hoyArgentinaISO(): string {
  const ymd = hoyArgentinaYYYYMMDD();
  return `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
}

function normalizarFechaYYYYMMDD(fecha?: string | null): string {
  if (!fecha) return hoyArgentinaYYYYMMDD();
  const limpio = String(fecha).trim().replace(/-/g, "");
  if (/^\d{8}$/.test(limpio)) return limpio;
  return hoyArgentinaYYYYMMDD();
}

function formatearFechaISO(yyyymmdd?: string | null): string | null {
  if (!yyyymmdd || !/^\d{8}$/.test(yyyymmdd)) return null;
  return `${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}`;
}

function norm(texto: unknown): string {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

// Tabla oficial ARCA RG 5616 (obligatoria desde 01/12/2026)
function mapCondicionIvaReceptorId(condicionIva: unknown, docTipo: number): number {
  const c = norm(condicionIva);
  if (c.includes("inscripto")) return 1; // IVA Responsable Inscripto
  if (c.includes("exento")) return 4; // IVA Sujeto Exento
  if (c.includes("social")) return 13; // Monotributista Social
  if (c.includes("promovido")) return 16; // Monotributo Trabajador Independiente Promovido
  if (c.includes("monotributo") || c.includes("monotributista")) return 6; // Responsable Monotributo
  if (c.includes("no categorizado")) return 7; // Sujeto No Categorizado
  if (c.includes("no alcanzado")) return 15; // IVA No Alcanzado
  if (c.includes("consumidor final") || docTipo === 99) return 5; // Consumidor Final
  return 5;
}

function mapCbteTipo(letra: string, tipoOperacion: string): number {
  const l = String(letra || "C").toUpperCase();
  const op = norm(tipoOperacion);

  if (op === "nota_credito") {
    if (l === "A") return 3;
    if (l === "B") return 8;
    return 13;
  }
  if (op === "nota_debito") {
    if (l === "A") return 2;
    if (l === "B") return 7;
    return 12;
  }
  if (l === "A") return 1;
  if (l === "B") return 6;
  return 11;
}

function mapConcepto(tipoConcepto?: string | null): number {
  const c = norm(tipoConcepto);
  if (c.includes("producto") && c.includes("servicio")) return 3;
  if (c.includes("servicio")) return 2;
  return 1;
}

function mapAlicuotaIvaId(alicuota: number): number {
  if (alicuota === 0) return 3;
  if (alicuota === 2.5) return 9;
  if (alicuota === 5) return 8;
  if (alicuota === 10.5) return 4;
  if (alicuota === 27) return 6;
  return 5; // 21% por defecto
}

function generarTRA(service = "wsfe"): string {
  const now = new Date();
  const genTime = new Date(now.getTime() - 10 * 60 * 1000).toISOString();
  const expTime = new Date(now.getTime() + 10 * 60 * 1000).toISOString();
  const uniqueId = Math.floor(Date.now() / 1000);

  return `<?xml version="1.0" encoding="UTF-8"?>
<loginTicketRequest version="1.0">
  <header>
    <uniqueId>${uniqueId}</uniqueId>
    <generationTime>${genTime}</generationTime>
    <expirationTime>${expTime}</expirationTime>
  </header>
  <service>${service}</service>
</loginTicketRequest>`;
}

function firmarTRA(traXml: string, certPem: string, keyPem: string): string {
  const cert = forge.pki.certificateFromPem(certPem);
  const privateKey = forge.pki.privateKeyFromPem(keyPem);

  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(traXml, "utf8");
  p7.addCertificate(cert);
  p7.addSigner({
    key: privateKey,
    certificate: cert,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: new Date() },
    ],
  });
  p7.sign();

  const der = forge.asn1.toDer(p7.toAsn1()).getBytes();
  return forge.util.encode64(der);
}

async function obtenerTicketWSAA(
  supabaseAdmin: any,
  emisorId: string,
  ambiente: "homologacion" | "produccion",
  certPem: string,
  keyPem: string
): Promise<{ token: string; sign: string }> {
  const service = "wsfe";
  const nowIso = new Date(Date.now() + 2 * 60 * 1000).toISOString();

  const { data: cached } = await supabaseAdmin
    .from("wsaa_tokens")
    .select("token, sign, expiration_time")
    .eq("emisor_id", emisorId)
    .eq("service_id", service)
    .gt("expiration_time", nowIso)
    .order("expiration_time", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (cached?.token && cached?.sign) {
    return { token: cached.token, sign: cached.sign };
  }

  const tra = generarTRA(service);
  const cms = firmarTRA(tra, certPem, keyPem);

  const soapEnvelope = `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:wsaa="http://wsaa.view.sua.dvadac.desein.afip.gov">
  <soapenv:Header/>
  <soapenv:Body>
    <wsaa:loginCms>
      <wsaa:in0>${cms}</wsaa:in0>
    </wsaa:loginCms>
  </soapenv:Body>
</soapenv:Envelope>`;

  const resp = await fetch(ENDPOINTS[ambiente].wsaa, {
    method: "POST",
    headers: {
      "Content-Type": "text/xml; charset=utf-8",
      SOAPAction: '""',
    },
    body: soapEnvelope,
  });

  const xmlText = await resp.text();
  if (!resp.ok) {
    const faultMatch = xmlText.match(/<faultstring>([\s\S]*?)<\/faultstring>/i);
    throw new Error(`Error WSAA (${resp.status}): ${faultMatch?.[1] ?? xmlText.slice(0, 300)}`);
  }

  const loginReturnMatch = xmlText.match(/<loginCmsReturn>([\s\S]*?)<\/loginCmsReturn>/i);
  if (!loginReturnMatch) {
    throw new Error("Respuesta WSAA sin loginCmsReturn");
  }

  const decodedXml = loginReturnMatch[1]
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

  const token = decodedXml.match(/<token>([\s\S]*?)<\/token>/i)?.[1]?.trim();
  const sign = decodedXml.match(/<sign>([\s\S]*?)<\/sign>/i)?.[1]?.trim();
  const exp = decodedXml.match(/<expirationTime>([\s\S]*?)<\/expirationTime>/i)?.[1]?.trim();

  if (!token || !sign) {
    throw new Error("No se pudo extraer token/sign de WSAA");
  }

  await supabaseAdmin.from("wsaa_tokens").upsert(
    {
      emisor_id: emisorId,
      service_id: service,
      token,
      sign,
      expiration_time: exp || new Date(Date.now() + 11 * 60 * 60 * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "emisor_id,service_id" }
  );

  return { token, sign };
}

async function consultarUltimoAutorizado(
  wsfeUrl: string,
  auth: { token: string; sign: string; cuit: string },
  ptoVta: number,
  cbteTipo: number
): Promise<number> {
  const envelope = `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ar="http://ar.gov.afip.dif.FEV1/">
  <soapenv:Header/>
  <soapenv:Body>
    <ar:FECompUltimoAutorizado>
      <ar:Auth>
        <ar:Token>${escapeXml(auth.token)}</ar:Token>
        <ar:Sign>${escapeXml(auth.sign)}</ar:Sign>
        <ar:Cuit>${escapeXml(auth.cuit)}</ar:Cuit>
      </ar:Auth>
      <ar:PtoVta>${ptoVta}</ar:PtoVta>
      <ar:CbteTipo>${cbteTipo}</ar:CbteTipo>
    </ar:FECompUltimoAutorizado>
  </soapenv:Body>
</soapenv:Envelope>`;

  const resp = await fetch(wsfeUrl, {
    method: "POST",
    headers: {
      "Content-Type": "text/xml; charset=utf-8",
      SOAPAction: '"http://ar.gov.afip.dif.FEV1/FECompUltimoAutorizado"',
    },
    body: envelope,
  });

  const xml = await resp.text();
  const errCode = xml.match(/<Code>(\d+)<\/Code>/i)?.[1];
  const errMsg = xml.match(/<Msg>([\s\S]*?)<\/Msg>/i)?.[1];
  if (errCode && errCode !== "0") {
    throw new Error(`ARCA FECompUltimoAutorizado [${errCode}]: ${errMsg ?? "Error desconocido"}`);
  }

  const cbteNroStr = xml.match(/<CbteNro>(\d+)<\/CbteNro>/i)?.[1];
  if (!cbteNroStr) {
    throw new Error("ARCA no devolvió CbteNro en FECompUltimoAutorizado");
  }
  return Number(cbteNroStr);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!jwt) {
      return jsonResponse({ error: "Falta token de autorización" }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabaseAdmin: any = createClient(supabaseUrl, serviceRoleKey);

    const body = await req.json();
    const comprobante = body?.factura ?? body?.comprobante ?? body;
    const isInternalServiceCall = jwt === serviceRoleKey;

    // Fail closed: even internal calls cannot emit during the prototype unless
    // an explicit server-side feature flag is enabled.
    // Hard-disabled for the prototype. No environment flag can enable ARCA emission.
    if (true) {
      return jsonResponse(
        { error: "La emisión está deshabilitada en el prototipo.", code: "emision_deshabilitada" },
        423
      );
    }

    let emisor: any = null;

    if (isInternalServiceCall) {
      const emisorId = body?.emisor_id;
      if (!emisorId) {
        return jsonResponse({ error: "Falta emisor_id en llamada interna" }, 400);
      }
      const { data, error } = await supabaseAdmin
        .from("emisores")
        .select("*")
        .eq("id", emisorId)
        .maybeSingle();
      if (error || !data) {
        return jsonResponse({ error: "No se encontró configuración fiscal del emisor" }, 404);
      }
      emisor = data;
    } else {
      return jsonResponse(
        { error: "La emisión directa desde sesiones de usuario está deshabilitada. Solo se admite el flujo interno autorizado." },
        403
      );
    }

    const envRaw = norm(
      emisor.ambiente ?? Deno.env.get("ARCA_AMBIENTE") ?? Deno.env.get("AFIP_AMBIENTE") ?? "homologacion"
    );
    const ambiente: "homologacion" | "produccion" =
      envRaw === "produccion" || envRaw === "prod" ? "produccion" : "homologacion";

    // Production remains blocked even if the feature flag is accidentally enabled.
    if (ambiente !== "homologacion") {
      return jsonResponse(
        { error: "El prototipo solo admite homologación; producción está bloqueada.", code: "ambiente_no_permitido" },
        423
      );
    }

    const cuitEmisor = String(emisor.cuit ?? "").replace(/\D/g, "");
    const ptoVta = Number(comprobante?.punto_venta || emisor.punto_venta || 1);

    if (!cuitEmisor || cuitEmisor.length !== 11) {
      return jsonResponse({ error: "CUIT del emisor inválido en configuración" }, 400);
    }

    // 2. Obtener certificado y clave privada desde Vault usando read_secret(secret_ref)
    const secretRef = emisor.certificado_ref || `certificado_emisor_${emisor.id}`;
    const { data: secretRaw, error: secretsError } = await supabaseAdmin.rpc("read_secret", {
      secret_ref: secretRef,
    });

    if (secretsError || !secretRaw) {
      return jsonResponse(
        { error: `No se pudieron recuperar los certificados digitales desde Vault (${secretsError?.message ?? "secreto no encontrado"})` },
        500
      );
    }

    let certPem = "";
    let keyPem = "";
    try {
      const parsed = typeof secretRaw === "string" ? JSON.parse(secretRaw) : secretRaw;
      certPem = String(parsed?.cert_pem ?? "");
      keyPem = String(parsed?.key_pem ?? "");
    } catch {
      return jsonResponse({ error: "Formato de secreto de certificado inválido en Vault" }, 500);
    }

    if (!certPem || !keyPem) {
      return jsonResponse({ error: "El secreto en Vault no contiene cert_pem y key_pem" }, 500);
    }

    // 3. Normalizar datos del comprobante
    const tipoOperacion = String(comprobante.tipo_operacion || "factura");
    const condEmisorNorm = norm(emisor.condicion_iva);
    const esMonotributoOExento =
      condEmisorNorm.includes("monotribut") || condEmisorNorm.includes("exent");

    const letraComprobante = esMonotributoOExento
      ? "C"
      : String(comprobante.tipo_comprobante || "B").toUpperCase();

    const cbteTipo = mapCbteTipo(letraComprobante, tipoOperacion);
    const isTipoC = [11, 12, 13, 15].includes(cbteTipo);

    const receptor = comprobante.receptor ?? {};
    const cuitReceptor = String(receptor.cuit ?? "").replace(/\D/g, "");
    const dniReceptor = String(receptor.dni ?? "").replace(/\D/g, "");

    let docTipo = 99;
    let docNro = 0;
    if (cuitReceptor.length === 11) {
      docTipo = 80; // CUIT
      docNro = Number(cuitReceptor);
    } else if (dniReceptor.length >= 7 && dniReceptor.length <= 8) {
      docTipo = 96; // DNI
      docNro = Number(dniReceptor);
    }

    // CondicionIVAReceptorId (RG 5616 - obligatorio desde 01/12/2026)
    const condicionIvaReceptorId = mapCondicionIvaReceptorId(receptor.condicion_iva, docTipo);

    // Importes calculados en centavos enteros
    const totalCents = toCents(Number(comprobante.importe_total || 0));
    if (totalCents <= 0) {
      return jsonResponse({ error: "El importe total debe ser mayor a 0" }, 400);
    }

    let netoCents = totalCents;
    let ivaCents = 0;
    const alicuotaIva = Number(comprobante.alicuota_iva ?? (isTipoC ? 0 : 21));

    if (!isTipoC) {
      const netoInformado = Number(comprobante.importe_neto ?? 0);
      const ivaInformado = Number(comprobante.importe_iva ?? 0);
      if (netoInformado > 0 && toCents(netoInformado) + toCents(ivaInformado) === totalCents) {
        netoCents = toCents(netoInformado);
        ivaCents = toCents(ivaInformado);
      } else if (alicuotaIva > 0) {
        const rateBp = Math.round(alicuotaIva * 100);
        netoCents = Math.round((totalCents * 10_000) / (10_000 + rateBp));
        ivaCents = totalCents - netoCents;
      }
    }

    const impTotal = fromCents(totalCents);
    const impNeto = fromCents(netoCents);
    const impIva = fromCents(ivaCents);

    const concepto = mapConcepto(comprobante.tipo_concepto || comprobante.concepto);
    const cbteFch = normalizarFechaYYYYMMDD(comprobante.fecha_emision);
    const fchServDesde = normalizarFechaYYYYMMDD(comprobante.fecha_servicio_desde || cbteFch);
    const fchServHasta = normalizarFechaYYYYMMDD(comprobante.fecha_servicio_hasta || cbteFch);
    const fchVtoPago = normalizarFechaYYYYMMDD(comprobante.fecha_vencimiento_pago || cbteFch);

    // 4. Obtener Ticket WSAA
    const { token, sign } = await obtenerTicketWSAA(
      supabaseAdmin,
      emisor.id,
      ambiente,
      certPem,
      keyPem
    );

    const wsfeUrl = ENDPOINTS[ambiente].wsfe;

    // 5. Consultar último comprobante autorizado en ARCA
    const ultimoNro = await consultarUltimoAutorizado(
      wsfeUrl,
      { token, sign, cuit: cuitEmisor },
      ptoVta,
      cbteTipo
    );
    const cbteNro = ultimoNro + 1;

    // 6. Construir XML FECAESolicitar respetando el orden estricto del WSDL de WSFEv1
    const serviciosXml =
      concepto === 2 || concepto === 3
        ? `<ar:FchServDesde>${fchServDesde}</ar:FchServDesde>
            <ar:FchServHasta>${fchServHasta}</ar:FchServHasta>
            <ar:FchVtoPago>${fchVtoPago}</ar:FchVtoPago>`
        : "";

    let cbtesAsocXml = "";
    const asoc = comprobante.comprobante_asociado;
    if ((cbteTipo === 2 || cbteTipo === 3 || cbteTipo === 7 || cbteTipo === 8 || cbteTipo === 12 || cbteTipo === 13) && asoc) {
      const asocTipo = mapCbteTipo(asoc.tipo_comprobante || letraComprobante, "factura");
      const asocPtoVta = Number(asoc.punto_venta || ptoVta);
      const asocNro = Number(asoc.numero);
      if (!asocNro || asocNro < 1) {
        return jsonResponse(
          { error: "Falta el número de comprobante asociado para emitir la Nota de Crédito/Débito" },
          400
        );
      }
      cbtesAsocXml = `<ar:CbtesAsoc>
              <ar:CbteAsoc>
                <ar:Tipo>${asocTipo}</ar:Tipo>
                <ar:PtoVta>${asocPtoVta}</ar:PtoVta>
                <ar:Nro>${asocNro}</ar:Nro>
                <ar:Cuit>${escapeXml(cuitEmisor)}</ar:Cuit>
              </ar:CbteAsoc>
            </ar:CbtesAsoc>`;
    }

    const ivaXml =
      !isTipoC && impIva > 0
        ? `<ar:Iva>
              <ar:AlicIva>
                <ar:Id>${mapAlicuotaIvaId(alicuotaIva)}</ar:Id>
                <ar:BaseImp>${impNeto.toFixed(2)}</ar:BaseImp>
                <ar:Importe>${impIva.toFixed(2)}</ar:Importe>
              </ar:AlicIva>
            </ar:Iva>`
        : "";

    const caeEnvelope = `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ar="http://ar.gov.afip.dif.FEV1/">
  <soapenv:Header/>
  <soapenv:Body>
    <ar:FECAESolicitar>
      <ar:Auth>
        <ar:Token>${escapeXml(token)}</ar:Token>
        <ar:Sign>${escapeXml(sign)}</ar:Sign>
        <ar:Cuit>${escapeXml(cuitEmisor)}</ar:Cuit>
      </ar:Auth>
      <ar:FeCAEReq>
        <ar:FeCabReq>
          <ar:CantReg>1</ar:CantReg>
          <ar:PtoVta>${ptoVta}</ar:PtoVta>
          <ar:CbteTipo>${cbteTipo}</ar:CbteTipo>
        </ar:FeCabReq>
        <ar:FeDetReq>
          <ar:FECAEDetRequest>
            <ar:Concepto>${concepto}</ar:Concepto>
            <ar:DocTipo>${docTipo}</ar:DocTipo>
            <ar:DocNro>${docNro}</ar:DocNro>
            <ar:CbteDesde>${cbteNro}</ar:CbteDesde>
            <ar:CbteHasta>${cbteNro}</ar:CbteHasta>
            <ar:CbteFch>${cbteFch}</ar:CbteFch>
            <ar:ImpTotal>${impTotal.toFixed(2)}</ar:ImpTotal>
            <ar:ImpTotConc>0.00</ar:ImpTotConc>
            <ar:ImpNeto>${impNeto.toFixed(2)}</ar:ImpNeto>
            <ar:ImpOpEx>0.00</ar:ImpOpEx>
            <ar:ImpTrib>0.00</ar:ImpTrib>
            <ar:ImpIVA>${impIva.toFixed(2)}</ar:ImpIVA>
            ${serviciosXml}
            <ar:MonId>PES</ar:MonId>
            <ar:MonCotiz>1</ar:MonCotiz>
            <ar:CondicionIVAReceptorId>${condicionIvaReceptorId}</ar:CondicionIVAReceptorId>
            ${cbtesAsocXml}
            ${ivaXml}
          </ar:FECAEDetRequest>
        </ar:FeDetReq>
      </ar:FeCAEReq>
    </ar:FECAESolicitar>
  </soapenv:Body>
</soapenv:Envelope>`;

    const caeResp = await fetch(wsfeUrl, {
      method: "POST",
      headers: {
        "Content-Type": "text/xml; charset=utf-8",
        SOAPAction: '"http://ar.gov.afip.dif.FEV1/FECAESolicitar"',
      },
      body: caeEnvelope,
    });

    const caeXml = await caeResp.text();

    const resultadoDet = caeXml.match(/<FECAEDetResponse>[\s\S]*?<Resultado>([AR])<\/Resultado>/i)?.[1];
    const resultadoCab = caeXml.match(/<FeCabResp>[\s\S]*?<Resultado>([AR])<\/Resultado>/i)?.[1];
    const cae = caeXml.match(/<CAE>(\d{14})<\/CAE>/i)?.[1];
    const caeFchVto = caeXml.match(/<CAEFchVto>(\d{8})<\/CAEFchVto>/i)?.[1];

    const mensajes: string[] = [];
    for (const m of caeXml.matchAll(/<(?:Err|Obs)>[\s\S]*?<Code>(\d+)<\/Code>[\s\S]*?<Msg>([\s\S]*?)<\/Msg>[\s\S]*?<\/(?:Err|Obs)>/gi)) {
      mensajes.push(`[${m[1]}] ${m[2].trim()}`);
    }

    if (resultadoDet !== "A" && resultadoCab !== "A") {
      return jsonResponse(
        {
          ok: false,
          estado: "rechazada",
          error: mensajes.length > 0 ? `ARCA rechazó el comprobante: ${mensajes.join(" | ")}` : "ARCA rechazó el comprobante",
          observaciones: mensajes,
        },
        422
      );
    }

    // 7. Guardar comprobante emitido en Supabase (columnas reales de facturas_emitidas)
    const { data: savedRow, error: insertError } = await supabaseAdmin
      .from("facturas_emitidas")
      .insert({
        emisor_id: emisor.id,
        conversacion_id: body?.conversacion_id ?? null,
        tipo_operacion: tipoOperacion,
        tipo_comprobante: letraComprobante,
        punto_venta: ptoVta,
        numero_comprobante: cbteNro,
        fecha_emision: formatearFechaISO(cbteFch) ?? hoyArgentinaISO(),
        concepto: comprobante.concepto || "Servicios",
        receptor_razon_social: receptor.razon_social || "Consumidor final",
        receptor_cuit: cuitReceptor || null,
        receptor_dni: dniReceptor || null,
        receptor_condicion_iva: receptor.condicion_iva || "Consumidor final",
        importe_neto: impNeto,
        alicuota_iva: isTipoC ? 0 : alicuotaIva,
        importe_iva: impIva,
        importe_total: impTotal,
        cae,
        cae_vencimiento: formatearFechaISO(caeFchVto),
        estado: "emitida",
        comprobante_asociado_tipo: asoc?.tipo_comprobante ?? null,
        comprobante_asociado_punto_venta: asoc?.punto_venta ?? null,
        comprobante_asociado_numero: asoc?.numero ?? null,
      })
      .select()
      .single();

    if (insertError) {
      console.error("Error guardando factura en DB (pero CAE autorizado):", insertError);
    }

    return jsonResponse({
      ok: true,
      estado: "emitida",
      factura: savedRow ?? {
        tipo_operacion: tipoOperacion,
        tipo_comprobante: letraComprobante,
        punto_venta: ptoVta,
        numero_comprobante: cbteNro,
        fecha_emision: formatearFechaISO(cbteFch) ?? hoyArgentinaISO(),
        importe_neto: impNeto,
        importe_iva: impIva,
        importe_total: impTotal,
        cae,
        cae_vencimiento: formatearFechaISO(caeFchVto),
        estado: "emitida",
      },
      observaciones: mensajes,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error inesperado al emitir comprobante";
    console.error("Error en emitir-factura:", err);
    return jsonResponse({ error: message }, 500);
  }
});

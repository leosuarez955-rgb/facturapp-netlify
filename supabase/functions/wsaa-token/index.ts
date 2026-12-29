import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import forge from "npm:node-forge@1.3.1";
import { XMLParser, XMLBuilder } from "npm:fast-xml-parser@4.5.0";
import { createClient } from "npm:@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

const WSAA_URL: Record<string, string> = {
  homologacion: "https://wsaahomo.afip.gov.ar/ws/services/LoginCms",
  produccion: "https://wsaa.afip.gov.ar/ws/services/LoginCms",
};
const ENTORNO = Deno.env.get("ARCA_ENTORNO") || "homologacion";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const WSAA_TIMEOUT_MS = 20_000;

type LogLevel = "debug" | "info" | "warn" | "error";
function log(level: LogLevel, message: string, context: Record<string, unknown> = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    function: "wsaa-token",
    message,
    ...context,
  };
  const line = JSON.stringify(entry);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

function autorizadoServiceRole(req: Request): boolean {
  const auth = req.headers.get("authorization") || req.headers.get("Authorization") || "";
  return auth === `Bearer ${SERVICE_ROLE_KEY}`;
}

async function fetchConTimeout(url: string, options: RequestInit, timeoutMs = WSAA_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function enviarAlertaAdmin(_phoneNumberId: string | null, _telefonoAlertas: string | null, mensaje: string) {
  log("error", mensaje, { alerta: true, canal: "interno" });
}

function buildTRA(serviceId: string) {
  const now = new Date();
  const generationTime = new Date(now.getTime() - 60 * 1000);
  const expirationTime = new Date(now.getTime() + 10 * 60 * 1000);
  const uniqueId = Math.floor(now.getTime() / 1000);

  const builder = new XMLBuilder({ format: false, ignoreAttributes: false });
  return builder.build({
    loginTicketRequest: {
      "@_version": "1.0",
      header: {
        uniqueId,
        generationTime: generationTime.toISOString(),
        expirationTime: expirationTime.toISOString(),
      },
      service: serviceId,
    },
  });
}

function signTRA(traXml: string, certPem: string, keyPem: string) {
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(traXml, "utf8");
  p7.addCertificate(forge.pki.certificateFromPem(certPem));
  p7.addSigner({
    key: forge.pki.privateKeyFromPem(keyPem),
    certificate: forge.pki.certificateFromPem(certPem),
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: new Date() },
    ],
  });
  p7.sign({ detached: false });
  const der = forge.asn1.toDer(p7.toAsn1()).getBytes();
  return forge.util.encode64(der);
}

async function callWSAA(cmsBase64: string) {
  const soapEnvelope = `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:wsaa="https://wsaa.afip.gov.ar/ws/services/LoginCms">
  <soapenv:Header/>
  <soapenv:Body>
    <wsaa:loginCms>
      <wsaa:in0>${cmsBase64}</wsaa:in0>
    </wsaa:loginCms>
  </soapenv:Body>
</soapenv:Envelope>`;

  const resp = await fetchConTimeout(WSAA_URL[ENTORNO], {
    method: "POST",
    headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: "" },
    body: soapEnvelope,
  });
  const data = await resp.text();

  const parser = new XMLParser({ ignoreAttributes: false });
  const envelope = parser.parse(data);
  const body = envelope?.["soapenv:Envelope"]?.["soapenv:Body"];

  if (!body) {
    throw new Error(`Respuesta WSAA malformada (HTTP ${resp.status}): ${data.slice(0, 300)}`);
  }

  if (body["soapenv:Fault"]) {
    const fault = body["soapenv:Fault"];
    throw new Error(`ARCA rechazó el login WSAA: ${fault.faultstring || JSON.stringify(fault)}`);
  }

  const loginCmsReturn = body["loginCmsResponse"]?.["loginCmsReturn"];
  if (!loginCmsReturn) {
    throw new Error(`Respuesta WSAA inesperada (sin loginCmsReturn ni Fault): ${data.slice(0, 300)}`);
  }
  const ta = parser.parse(loginCmsReturn);

  return {
    token: ta.loginTicketResponse.credentials.token,
    sign: ta.loginTicketResponse.credentials.sign,
    expirationTime: ta.loginTicketResponse.header.expirationTime,
  };
}

async function getCertAndKey(emisorId: string) {
  const { data: emisor, error } = await supabase
    .from("emisores")
    .select("certificado_ref")
    .eq("id", emisorId)
    .single();
  if (error || !emisor) throw new Error(`Emisor ${emisorId} no encontrado`);

  if (emisor.certificado_ref) {
    const { data: secreto, error: vaultError } = await supabase.rpc("read_secret", {
      secret_ref: emisor.certificado_ref,
    });
    if (vaultError || !secreto) throw new Error("No se pudo leer el certificado del vault");
    return JSON.parse(secreto);
  }

  const certEnv = Deno.env.get("CERT_PEM");
  const keyEnv = Deno.env.get("KEY_PEM");
  if (!certEnv || !keyEnv) {
    throw new Error(
      `Emisor ${emisorId} no tiene certificado en Vault y no hay CERT_PEM/KEY_PEM globales configurados`
    );
  }

  const { error: migrarError } = await supabase.rpc("store_certificado_vault", {
    p_emisor_id: emisorId,
    p_cert_pem: certEnv,
    p_key_pem: keyEnv,
  });
  if (migrarError) {
    log("error", "No se pudo migrar el certificado a Vault, se sigue usando el secreto global", {
      emisor_id: emisorId,
      error: migrarError.message,
    });
  } else {
    log("info", "Certificado migrado a Vault correctamente", { emisor_id: emisorId });
  }

  return { cert_pem: certEnv, key_pem: keyEnv };
}

async function getCachedToken(emisorId: string, serviceId: string) {
  const { data } = await supabase
    .from("wsaa_tokens")
    .select("token, sign, expiration_time")
    .eq("emisor_id", emisorId)
    .eq("service_id", serviceId)
    .maybeSingle();
  if (!data) return null;
  const vencimiento = new Date(data.expiration_time).getTime() - 10 * 60 * 1000;
  if (Date.now() >= vencimiento) return null;
  return data;
}

async function cacheToken(emisorId: string, serviceId: string, tokenData: any) {
  await supabase.from("wsaa_tokens").upsert({
    emisor_id: emisorId,
    service_id: serviceId,
    token: tokenData.token,
    sign: tokenData.sign,
    expiration_time: tokenData.expirationTime,
    updated_at: new Date().toISOString(),
  });
}

// Mutex en memoria por instancia para evitar llamadas paralelas en el mismo worker
const inflightRenewals = new Map<string, Promise<any>>();

Deno.serve(async (req: Request) => {
  if (!autorizadoServiceRole(req)) {
    log("warn", "Intento de acceso rechazado: Authorization no coincide con el service_role", {
      ip: req.headers.get("x-forwarded-for") ?? "desconocida",
    });
    return new Response(JSON.stringify({ error: "no autorizado" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  log("info", "wsaa-token invocado", { entorno: ENTORNO, wsaa_url: WSAA_URL[ENTORNO] });

  const url = new URL(req.url);
  const emisorId = url.searchParams.get("emisor_id");
  const serviceId = url.searchParams.get("service") || "wsfe";

  try {
    if (!emisorId) {
      return new Response(JSON.stringify({ error: "falta emisor_id" }), { status: 400 });
    }

    const cached = await getCachedToken(emisorId, serviceId);
    if (cached) {
      return new Response(JSON.stringify(cached), {
        headers: { "Content-Type": "application/json" },
      });
    }

    const lockKey = `${emisorId}:${serviceId}`;
    let renewalPromise = inflightRenewals.get(lockKey);

    if (!renewalPromise) {
      renewalPromise = (async () => {
        await supabase.rpc("adquirir_lock_wsaa", {
          p_emisor_id: emisorId,
          p_service_id: serviceId,
        });

        // Re-chequear caché por si otra instancia renovó mientras esperábamos
        const rechecked = await getCachedToken(emisorId, serviceId);
        if (rechecked) return rechecked;

        const { cert_pem, key_pem } = await getCertAndKey(emisorId);
        const tra = buildTRA(serviceId);
        const cms = signTRA(tra, cert_pem, key_pem);
        const tokenData = await callWSAA(cms);
        await cacheToken(emisorId, serviceId, tokenData);
        return tokenData;
      })().finally(() => {
        inflightRenewals.delete(lockKey);
      });

      inflightRenewals.set(lockKey, renewalPromise);
    }

    const tokenResult = await renewalPromise;

    return new Response(JSON.stringify(tokenResult), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (err) {
    log("error", "Error WSAA", { emisor_id: emisorId, service_id: serviceId, error: (err as Error).message });
    if (emisorId) {
      await enviarAlertaAdmin(null, null, (err as Error).message);
    }
    return new Response(JSON.stringify({ error: "no se pudo obtener el token" }), {
      status: 500,
    });
  }
});

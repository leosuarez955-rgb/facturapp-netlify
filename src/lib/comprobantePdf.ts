import type { Emisor, FacturaEmitida, ResultadoChat } from "./chat";

function mapCbteTipoCodigo(letra: string, tipoOperacion?: string | null): number {
  const l = String(letra || "C").toUpperCase();
  const op = String(tipoOperacion || "factura").toLowerCase();
  if (op === "nota_credito") return l === "A" ? 3 : l === "B" ? 8 : 13;
  if (op === "nota_debito") return l === "A" ? 2 : l === "B" ? 7 : 12;
  return l === "A" ? 1 : l === "B" ? 6 : 11;
}

function nombreComprobante(letra: string, tipoOperacion?: string | null): string {
  const l = String(letra || "C").toUpperCase();
  const op = String(tipoOperacion || "factura").toLowerCase();
  const base =
    op === "nota_credito" ? "NOTA DE CRÉDITO" : op === "nota_debito" ? "NOTA DE DÉBITO" : "FACTURA";
  return `${base} ${l}`;
}

function escapeHtml(str: unknown): string {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatARS(val: unknown): string {
  const num = typeof val === "number" && Number.isFinite(val) ? val : Number(val || 0);
  return new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" }).format(num);
}

function formatFechaDDMMYYYY(fechaIso?: string | null): string {
  if (!fechaIso) {
    const now = new Date();
    return now.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" });
  }
  const clean = String(fechaIso).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(clean)) {
    const [y, m, d] = clean.slice(0, 10).split("-");
    return `${d}/${m}/${y}`;
  }
  if (/^\d{8}$/.test(clean)) {
    return `${clean.slice(6, 8)}/${clean.slice(4, 6)}/${clean.slice(0, 4)}`;
  }
  return clean;
}

function toBase64Utf8(jsonStr: string): string {
  const bytes = new TextEncoder().encode(jsonStr);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function buildArcaQrUrl(params: {
  emisor: Emisor;
  factura: FacturaEmitida;
  resultado: ResultadoChat;
}): string {
  const { emisor, factura, resultado } = params;
  const cuitEmisor = Number(String(emisor.cuit || "").replace(/\D/g, "")) || 0;
  const ptoVta = Number(factura.punto_venta ?? emisor.punto_venta ?? 1);
  const letra = String(factura.tipo_comprobante || resultado.tipo_comprobante || "C").toUpperCase();
  const tipoCmp = mapCbteTipoCodigo(letra, resultado.tipo_operacion);
  const nroCmp = Number(factura.numero_comprobante || 0);
  const importe = Number(resultado.importe_total || 0);

  const receptor = resultado.receptor || {};
  const cuitRec = String(receptor.cuit || "").replace(/\D/g, "");
  const dniRec = String(receptor.dni || "").replace(/\D/g, "");

  let tipoDocRec = 99;
  let nroDocRec = 0;
  if (cuitRec.length === 11) {
    tipoDocRec = 80;
    nroDocRec = Number(cuitRec);
  } else if (dniRec.length >= 7 && dniRec.length <= 8) {
    tipoDocRec = 96;
    nroDocRec = Number(dniRec);
  }

  const fechaRaw = String(factura.fecha_emision || new Date().toISOString().slice(0, 10));
  const fechaIso = /^\d{8}$/.test(fechaRaw)
    ? `${fechaRaw.slice(0, 4)}-${fechaRaw.slice(4, 6)}-${fechaRaw.slice(6, 8)}`
    : fechaRaw.slice(0, 10);

  const payloadQr = {
    ver: 1,
    fecha: fechaIso,
    cuit: cuitEmisor,
    ptoVta,
    tipoCmp,
    nroCmp,
    importe,
    moneda: "PES",
    ctz: 1,
    tipoDocRec,
    nroDocRec,
    tipoCodAut: "E",
    codAut: Number(String(factura.cae || "").replace(/\D/g, "")) || 0,
  };

  const base64 = toBase64Utf8(JSON.stringify(payloadQr));
  return `https://www.arca.gob.ar/fe/qr/?p=${encodeURIComponent(base64)}`;
}

export function abrirComprobantePdf(params: {
  emisor: Emisor;
  factura: FacturaEmitida;
  resultado: ResultadoChat;
}): void {
  const { emisor, factura, resultado } = params;
  const letra = String(factura.tipo_comprobante || resultado.tipo_comprobante || "C").toUpperCase();
  const codCbte = String(mapCbteTipoCodigo(letra, resultado.tipo_operacion)).padStart(3, "0");
  const tituloCbte = nombreComprobante(letra, resultado.tipo_operacion);
  const ptoVtaStr = String(factura.punto_venta ?? emisor.punto_venta ?? 1).padStart(4, "0");
  const nroStr = String(factura.numero_comprobante ?? 0).padStart(8, "0");
  const fechaEmisionStr = formatFechaDDMMYYYY(factura.fecha_emision);
  const caeVtoStr = formatFechaDDMMYYYY(factura.cae_vencimiento);

  const receptor = resultado.receptor || {};
  const docReceptorLabel = receptor.cuit
    ? `CUIT: ${receptor.cuit}`
    : receptor.dni
    ? `DNI: ${receptor.dni}`
    : "Sin identificar";

  const qrUrl = buildArcaQrUrl(params);
  const qrImgSrc = `https://api.qrserver.com/v1/create-qr-code/?size=160x160&margin=4&data=${encodeURIComponent(
    qrUrl
  )}`;

  const esTipoC = letra === "C";
  const impNeto = Number(resultado.importe_neto ?? resultado.importe_total ?? 0);
  const impIva = Number(resultado.importe_iva ?? 0);
  const impTotal = Number(resultado.importe_total ?? 0);

  const html = `<!doctype html>
<html lang="es-AR">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(tituloCbte)} ${ptoVtaStr}-${nroStr}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: Arial, Helvetica, sans-serif;
      color: #0f172a;
      margin: 0;
      padding: 20px;
      background: #f1f5f9;
    }
    .sheet {
      max-width: 780px;
      margin: 0 auto;
      background: #ffffff;
      border: 1.5px solid #0f172a;
      padding: 0;
    }
    .orig-bar {
      text-align: center;
      font-weight: 700;
      font-size: 13px;
      letter-spacing: 0.14em;
      padding: 6px;
      border-bottom: 1.5px solid #0f172a;
      background: #f8fafc;
    }
    .header-grid {
      display: grid;
      grid-template-columns: 1fr 74px 1fr;
      border-bottom: 1.5px solid #0f172a;
    }
    .col-emisor, .col-cbte {
      padding: 16px 18px;
    }
    .col-emisor {
      border-right: 1px solid #cbd5e1;
    }
    .col-cbte {
      border-left: 1px solid #cbd5e1;
    }
    .letra-box {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      border-bottom: 1.5px solid #0f172a;
      height: 68px;
      background: #ffffff;
    }
    .letra-box strong {
      font-size: 30px;
      line-height: 1;
    }
    .letra-box span {
      font-size: 10px;
      font-weight: 700;
      margin-top: 3px;
    }
    h1 {
      font-size: 17px;
      margin: 0 0 8px;
    }
    h2 {
      font-size: 16px;
      margin: 0 0 8px;
    }
    p {
      margin: 4px 0;
      font-size: 12px;
      line-height: 1.4;
    }
    .receptor-box {
      padding: 14px 18px;
      border-bottom: 1.5px solid #0f172a;
      background: #f8fafc;
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px 16px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
    }
    th {
      background: #e2e8f0;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      padding: 9px 12px;
      border-bottom: 1px solid #0f172a;
      text-align: left;
    }
    td {
      padding: 12px;
      font-size: 12.5px;
      border-bottom: 1px solid #cbd5e1;
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .totales {
      padding: 14px 18px;
      display: flex;
      justify-content: flex-end;
      border-bottom: 1.5px solid #0f172a;
    }
    .totales-box {
      width: 270px;
    }
    .tot-row {
      display: flex;
      justify-content: space-between;
      font-size: 12.5px;
      padding: 4px 0;
    }
    .tot-row.final {
      border-top: 1.5px solid #0f172a;
      margin-top: 6px;
      padding-top: 8px;
      font-size: 15px;
      font-weight: 700;
    }
    .footer-arca {
      padding: 16px 18px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }
    .qr-wrap {
      display: flex;
      align-items: center;
      gap: 14px;
    }
    .qr-wrap img {
      width: 115px;
      height: 115px;
      border: 1px solid #cbd5e1;
    }
    .arca-badge strong {
      display: block;
      font-size: 13px;
      margin-bottom: 3px;
    }
    .arca-badge span {
      display: block;
      font-size: 10.5px;
      color: #475569;
    }
    .cae-box {
      text-align: right;
    }
    .cae-box p {
      font-size: 12.5px;
    }
    .print-bar {
      max-width: 780px;
      margin: 0 auto 12px;
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }
    .print-bar button {
      background: #0f2942;
      color: #ffffff;
      border: none;
      border-radius: 8px;
      padding: 9px 16px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    @media print {
      body { background: #ffffff; padding: 0; }
      .print-bar { display: none; }
    }
  </style>
</head>
<body>
  <div class="print-bar">
    <button onclick="window.print()">Guardar como PDF / Imprimir</button>
  </div>
  <div class="sheet">
    <div class="orig-bar">ORIGINAL</div>
    <div class="header-grid">
      <div class="col-emisor">
        <h1>${escapeHtml(emisor.razon_social || "Contribuyente Emisor")}</h1>
        <p><strong>Condición frente al IVA:</strong> ${escapeHtml(emisor.condicion_iva || "Monotributista")}</p>
      </div>
      <div>
        <div class="letra-box">
          <strong>${escapeHtml(letra)}</strong>
          <span>CÓD. ${codCbte}</span>
        </div>
      </div>
      <div class="col-cbte">
        <h2>${escapeHtml(tituloCbte)}</h2>
        <p><strong>Punto de Venta:</strong> ${ptoVtaStr} &nbsp;&nbsp; <strong>Comp. Nro:</strong> ${nroStr}</p>
        <p><strong>Fecha de Emisión:</strong> ${escapeHtml(fechaEmisionStr)}</p>
        <p><strong>CUIT:</strong> ${escapeHtml(emisor.cuit || "-")}</p>
      </div>
    </div>

    <div class="receptor-box">
      <p><strong>Apellido y Nombre / Razón Social:</strong> ${escapeHtml(receptor.razon_social || "Consumidor final")}</p>
      <p><strong>Documento:</strong> ${escapeHtml(docReceptorLabel)}</p>
      <p><strong>Condición frente al IVA:</strong> ${escapeHtml(receptor.condicion_iva || "Consumidor final")}</p>
      <p><strong>Condición de Venta:</strong> Contado</p>
    </div>

    <table>
      <thead>
        <tr>
          <th>Producto / Servicio</th>
          <th class="num">Cantidad</th>
          <th class="num">Precio Unit.</th>
          ${!esTipoC ? '<th class="num">Alíc. IVA</th>' : ""}
          <th class="num">Subtotal</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>${escapeHtml(resultado.concepto || "Servicios")}</td>
          <td class="num">1,00</td>
          <td class="num">${formatARS(esTipoC ? impTotal : impNeto)}</td>
          ${!esTipoC ? `<td class="num">${Number(resultado.alicuota_iva ?? 21)}%</td>` : ""}
          <td class="num">${formatARS(esTipoC ? impTotal : impNeto)}</td>
        </tr>
      </tbody>
    </table>

    <div class="totales">
      <div class="totales-box">
        ${
          !esTipoC
            ? `<div class="tot-row"><span>Importe Neto Gravado:</span><span>${formatARS(impNeto)}</span></div>
               <div class="tot-row"><span>IVA:</span><span>${formatARS(impIva)}</span></div>`
            : `<div class="tot-row"><span>Subtotal:</span><span>${formatARS(impTotal)}</span></div>`
        }
        <div class="tot-row final"><span>Importe Total:</span><span>${formatARS(impTotal)}</span></div>
      </div>
    </div>

    <div class="footer-arca">
      <div class="qr-wrap">
        <img src="${qrImgSrc}" alt="Código QR ARCA" />
        <div class="arca-badge">
          <strong>Comprobante Autorizado</strong>
          <span>ARCA · Agencia de Recaudación y Control Aduanero</span>
          <span>Verificable escaneando el código QR oficial</span>
        </div>
      </div>
      <div class="cae-box">
        <p><strong>CAE N°:</strong> ${escapeHtml(factura.cae || "-")}</p>
        <p><strong>Fecha de Vto. de CAE:</strong> ${escapeHtml(caeVtoStr)}</p>
      </div>
    </div>
  </div>
  <script>
    window.addEventListener("load", function () {
      setTimeout(function () { window.print(); }, 450);
    });
  </script>
</body>
</html>`;

  const win = window.open("", "_blank");
  if (win) {
    win.document.open();
    win.document.write(html);
    win.document.close();
  }
}

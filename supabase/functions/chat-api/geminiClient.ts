export type GeminiResult = {
  ok: boolean;
  status: number;
  data: any;
  requestId?: string;
};

type RetryOptions = {
  endpoint: string;
  apiKey: string;
  model: string;
  input: string;
  system: string;
  timeoutMs: number;
  schema: unknown;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
};

function toGeminiSchema(schema: any): any {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) return schema;
  const out: any = {};
  const rawType = schema.type;
  const nullable = Array.isArray(rawType) && rawType.includes("null");
  const type = Array.isArray(rawType) ? rawType.find((t: string) => t !== "null") : rawType;
  if (type) out.type = ({ object: "OBJECT", string: "STRING", number: "NUMBER", integer: "INTEGER", boolean: "BOOLEAN", array: "ARRAY" } as Record<string, string>)[type] ?? type;
  if (nullable) out.nullable = true;
  if (Array.isArray(schema.enum)) out.enum = schema.enum.filter((v: unknown) => v !== null);
  if (schema.description) out.description = schema.description;
  if (schema.properties && typeof schema.properties === "object") {
    out.properties = {};
    for (const [key, value] of Object.entries(schema.properties)) out.properties[key] = toGeminiSchema(value);
    out.required = Object.keys(out.properties);
  }
  if (schema.items) out.items = toGeminiSchema(schema.items);
  return out;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function callGeminiWithRetry(options: RetryOptions): Promise<GeminiResult> {
  const {
    endpoint, apiKey, model, input, system, timeoutMs, schema,
    fetchImpl = fetch, sleep = defaultSleep,
  } = options;
  const maxAttempts = 3;
  const retryableStatuses = new Set([429, 500, 502, 503, 504]);
  let lastResult: GeminiResult = { ok: false, status: 503, data: null };

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const startedAt = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: system + "\nDevolvé únicamente un objeto JSON válido con todas las claves requeridas por el esquema interno de Facturapp. No agregues texto fuera del JSON." }],
          },
          contents: [{ role: "user", parts: [{ text: input }] }],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 1400,
            responseMimeType: "application/json",
            responseSchema: toGeminiSchema(schema),
          },
        }),
        signal: controller.signal,
      });
      let data: unknown = null;
      try { data = await response.json(); } catch { /* Non-JSON response */ }
      const requestId = response.headers.get("x-goog-request-id") ?? undefined;
      console.log("chat-api gemini_result", {
        model, status: response.status, attempt, elapsedMs: Date.now() - startedAt,
        requestId, error: response.ok ? undefined : JSON.stringify(data).slice(0, 700),
      });
      lastResult = { ok: response.ok, status: response.status, data, requestId };
      if (response.ok || !retryableStatuses.has(response.status) || attempt === maxAttempts) return lastResult;

      const retryAfter = Number(response.headers.get("retry-after") ?? "");
      const exponentialDelay = Math.min(4000, 700 * (2 ** (attempt - 1)));
      const jitter = Math.floor(Math.random() * 300);
      const delayMs = Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(5000, retryAfter * 1000)
        : exponentialDelay + jitter;
      console.warn("chat-api gemini_retry", { model, status: response.status, nextAttempt: attempt + 1, delayMs });
      await sleep(delayMs);
    } catch (error) {
      const aborted = error instanceof DOMException && error.name === "AbortError";
      console.error("chat-api gemini_exception", {
        model, attempt, elapsedMs: Date.now() - startedAt, timeoutMs, aborted,
        errorName: error instanceof Error ? error.name : "UnknownError",
        errorMessage: error instanceof Error ? error.message : String(error),
      });
      lastResult = { ok: false, status: aborted ? 504 : 503, data: null };
      if (attempt === maxAttempts) return lastResult;
      const delayMs = Math.min(4000, 700 * (2 ** (attempt - 1))) + Math.floor(Math.random() * 300);
      console.warn("chat-api gemini_retry", { model, status: lastResult.status, nextAttempt: attempt + 1, delayMs });
      await sleep(delayMs);
    } finally {
      clearTimeout(timer);
    }
  }
  return lastResult;
}

import { callGeminiWithRetry } from "./geminiClient.ts";

const schema = { type: "object", properties: { ok: { type: "boolean" } } };
const noWait = async (_ms: number) => {};

Deno.test("Gemini success sends JSON schema and returns request id", async () => {
  let calls = 0;
  const result = await callGeminiWithRetry({
    endpoint: "https://gemini.test/generate",
    apiKey: "test-key",
    model: "test-model",
    input: "hola",
    system: "sistema",
    timeoutMs: 1000,
    schema,
    sleep: noWait,
    fetchImpl: async (_input, init) => {
      calls++;
      if (init?.method !== "POST") throw new Error("expected POST");
      const headers = new Headers(init.headers);
      if (headers.get("x-goog-api-key") !== "test-key") throw new Error("missing API key header");
      const body = JSON.parse(String(init.body));
      if (body.contents[0].parts[0].text !== "hola") throw new Error("wrong user content");
      if (body.generationConfig.responseSchema.type !== "OBJECT") throw new Error("schema was not converted");
      return new Response(JSON.stringify({ candidates: [] }), {
        status: 200,
        headers: { "x-goog-request-id": "req-1" },
      });
    },
  });
  if (!result.ok || result.status !== 200 || result.requestId !== "req-1" || calls !== 1) {
    throw new Error("unexpected success result");
  }
});

Deno.test("Gemini retries 429 and succeeds on the next attempt", async () => {
  let calls = 0;
  const result = await callGeminiWithRetry({
    endpoint: "https://gemini.test/generate", apiKey: "k", model: "m",
    input: "x", system: "s", timeoutMs: 1000, schema, sleep: noWait,
    fetchImpl: async () => {
      calls++;
      return calls === 1
        ? new Response(JSON.stringify({ error: "rate limited" }), { status: 429, headers: { "retry-after": "0.001" } })
        : new Response(JSON.stringify({ ok: true }), { status: 200 });
    },
  });
  if (!result.ok || calls !== 2) throw new Error("429 was not retried exactly once");
});

Deno.test("Gemini does not retry non-retryable 400 responses", async () => {
  let calls = 0;
  const result = await callGeminiWithRetry({
    endpoint: "https://gemini.test/generate", apiKey: "k", model: "m",
    input: "x", system: "s", timeoutMs: 1000, schema, sleep: noWait,
    fetchImpl: async () => { calls++; return new Response("bad request", { status: 400 }); },
  });
  if (result.status !== 400 || calls !== 1) throw new Error("400 should not be retried");
});

Deno.test("Gemini network failures retry up to three attempts", async () => {
  let calls = 0;
  const result = await callGeminiWithRetry({
    endpoint: "https://gemini.test/generate", apiKey: "k", model: "m",
    input: "x", system: "s", timeoutMs: 1000, schema, sleep: noWait,
    fetchImpl: async () => { calls++; throw new Error("network unavailable"); },
  });
  if (result.ok || result.status !== 503 || calls !== 3) throw new Error("network retry contract failed");
});

Deno.test("Gemini abort timeout returns 504 and retries within the attempt limit", async () => {
  let calls = 0;
  const fetchImpl: typeof fetch = (_input, init) => new Promise((_resolve, reject) => {
    calls++;
    init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
  });
  const result = await callGeminiWithRetry({
    endpoint: "https://gemini.test/generate", apiKey: "k", model: "m",
    input: "x", system: "s", timeoutMs: 1, schema, sleep: noWait, fetchImpl,
  });
  if (result.ok || result.status !== 504 || calls !== 3) throw new Error("timeout retry contract failed");
});

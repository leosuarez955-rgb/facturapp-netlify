export const PRODUCTION_NETLIFY_HOST = "factur4pp.netlify.app";
export const PRODUCTION_SUPABASE_URL = "https://vjotksbiyfeuwgntxsww.supabase.co";
export const PREVIEW_SUPABASE_URL = "https://mqnsrtbqdeglikzkujho.supabase.co";
export const INVALID_SUPABASE_URL = "https://configuration-required.invalid";

export type BackendConfigInput = {
  hostname: string;
  supabaseUrl?: string | null;
  anonKey?: string | null;
};

export type BackendConfig = {
  configReady: boolean;
  supabaseUrl: string;
  anonKey: string;
  chatApiUrl: string;
};

function normalizeSupabaseUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    const local = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
    if (parsed.username || parsed.password || parsed.search || parsed.hash) return null;
    if (parsed.pathname !== "/" && parsed.pathname !== "") return null;
    if (parsed.protocol !== "https:" && !(local && parsed.protocol === "http:")) return null;
    if (!local && !parsed.hostname.endsWith(".supabase.co")) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Production Supabase is accepted only from the exact production hostname.
 * Every other hostname must use the one approved staging project; no arbitrary
 * non-production Supabase project is accepted. Missing/mis-scoped configuration
 * fails closed to a non-routable URL.
 */
export function resolveBackendConfig(input: BackendConfigInput): BackendConfig {
  const hostname = input.hostname.trim().toLowerCase();
  const configuredUrl = normalizeSupabaseUrl(input.supabaseUrl);
  const isProductionHost = hostname === PRODUCTION_NETLIFY_HOST;
  const expectedUrl = isProductionHost ? PRODUCTION_SUPABASE_URL : PREVIEW_SUPABASE_URL;
  const urlAllowed = configuredUrl === expectedUrl;
  const key = typeof input.anonKey === "string" ? input.anonKey.trim() : "";
  const keyAllowed = key.length > 0 && !key.includes("PEGAR_AQUI");
  const configReady = urlAllowed && keyAllowed;
  const supabaseUrl = configReady ? configuredUrl! : INVALID_SUPABASE_URL;

  return {
    configReady,
    supabaseUrl,
    anonKey: configReady ? key : "missing-public-key",
    chatApiUrl: configReady ? `${supabaseUrl}/functions/v1/chat-api` : "",
  };
}

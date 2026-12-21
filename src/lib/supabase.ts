import { createClient } from "@supabase/supabase-js";
import { PRODUCTION_NETLIFY_HOST, resolveBackendConfig } from "./runtimeConfig";

const hostname = typeof window !== "undefined" ? window.location.hostname.toLowerCase() : "";
const isProductionHost = hostname === PRODUCTION_NETLIFY_HOST;

// Keep the existing production variables untouched. Non-production hosts read
// only preview-scoped variables; they never fall back to production credentials.
const runtimeConfig = resolveBackendConfig({
  hostname,
  supabaseUrl: isProductionHost
    ? (import.meta.env.VITE_SUPABASE_URL as string | undefined)
    : (import.meta.env.VITE_SUPABASE_PREVIEW_URL as string | undefined),
  anonKey: isProductionHost
    ? (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)
    : (import.meta.env.VITE_SUPABASE_PREVIEW_ANON_KEY as string | undefined),
});

export const configReady = runtimeConfig.configReady;
export const CHAT_API_URL = runtimeConfig.chatApiUrl;
export const SUPABASE_PUBLIC_KEY = runtimeConfig.anonKey;

export const supabase = createClient(
  runtimeConfig.supabaseUrl,
  runtimeConfig.anonKey,
  { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } }
);

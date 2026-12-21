import { createClient } from "@supabase/supabase-js";
import { resolveBackendConfig } from "./runtimeConfig";

const runtimeConfig = resolveBackendConfig({
  hostname: typeof window !== "undefined" ? window.location.hostname : "",
  supabaseUrl: import.meta.env.VITE_SUPABASE_URL as string | undefined,
  anonKey: import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined,
});

export const configReady = runtimeConfig.configReady;
export const CHAT_API_URL = runtimeConfig.chatApiUrl;

export const supabase = createClient(
  runtimeConfig.supabaseUrl,
  runtimeConfig.anonKey,
  { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } }
);

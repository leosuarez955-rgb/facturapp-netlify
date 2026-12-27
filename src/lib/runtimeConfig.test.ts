import { describe, expect, it } from "vitest";
import {
  INVALID_SUPABASE_URL,
  PREVIEW_SUPABASE_URL,
  PRODUCTION_NETLIFY_HOST,
  PRODUCTION_SUPABASE_URL,
  resolveBackendConfig,
} from "./runtimeConfig";

const anonKey = "public-anon-key-for-tests";

describe("resolveBackendConfig", () => {
  it("allows the production project only on the exact production hostname", () => {
    const result = resolveBackendConfig({
      hostname: PRODUCTION_NETLIFY_HOST,
      supabaseUrl: PRODUCTION_SUPABASE_URL,
      anonKey,
    });
    expect(result.configReady).toBe(true);
    expect(result.supabaseUrl).toBe(PRODUCTION_SUPABASE_URL);
    expect(result.chatApiUrl).toBe(`${PRODUCTION_SUPABASE_URL}/functions/v1/chat-api`);
  });

  it("blocks production Supabase credentials on Netlify Deploy Previews", () => {
    const result = resolveBackendConfig({
      hostname: "deploy-preview-10--factur4pp.netlify.app",
      supabaseUrl: PRODUCTION_SUPABASE_URL,
      anonKey,
    });
    expect(result.configReady).toBe(false);
    expect(result.supabaseUrl).toBe(INVALID_SUPABASE_URL);
    expect(result.chatApiUrl).toBe("");
  });

  it("allows only the approved staging project on a preview hostname", () => {
    const result = resolveBackendConfig({
      hostname: "deploy-preview-10--factur4pp.netlify.app",
      supabaseUrl: PREVIEW_SUPABASE_URL,
      anonKey,
    });
    expect(result.configReady).toBe(true);
    expect(result.supabaseUrl).toBe(PREVIEW_SUPABASE_URL);
    expect(result.chatApiUrl).toBe(`${PREVIEW_SUPABASE_URL}/functions/v1/chat-api`);
  });

  it("rejects an arbitrary non-production Supabase project on a preview hostname", () => {
    const result = resolveBackendConfig({
      hostname: "deploy-preview-10--factur4pp.netlify.app",
      supabaseUrl: "https://another-project.supabase.co",
      anonKey,
    });
    expect(result.configReady).toBe(false);
    expect(result.supabaseUrl).toBe(INVALID_SUPABASE_URL);
    expect(result.chatApiUrl).toBe("");
  });

  it("fails closed when preview credentials are missing", () => {
    const result = resolveBackendConfig({
      hostname: "deploy-preview-10--factur4pp.netlify.app",
      supabaseUrl: undefined,
      anonKey: undefined,
    });
    expect(result.configReady).toBe(false);
    expect(result.supabaseUrl).toBe(INVALID_SUPABASE_URL);
    expect(result.chatApiUrl).toBe("");
  });

  it("rejects the production project on localhost and unknown hosts", () => {
    for (const hostname of ["localhost", "127.0.0.1", "factur4pp.netlify.app.evil.example"]) {
      const result = resolveBackendConfig({ hostname, supabaseUrl: PRODUCTION_SUPABASE_URL, anonKey });
      expect(result.configReady).toBe(false);
      expect(result.supabaseUrl).toBe(INVALID_SUPABASE_URL);
    }
  });

  it("rejects malformed URLs and placeholder anon keys", () => {
    const malformed = resolveBackendConfig({ hostname: "preview.example", supabaseUrl: "not-a-url", anonKey });
    const placeholder = resolveBackendConfig({
      hostname: PRODUCTION_NETLIFY_HOST,
      supabaseUrl: PRODUCTION_SUPABASE_URL,
      anonKey: "PEGAR_AQUI",
    });
    expect(malformed.configReady).toBe(false);
    expect(placeholder.configReady).toBe(false);
  });
});

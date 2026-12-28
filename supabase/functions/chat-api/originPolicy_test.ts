import { originAllowed } from "./originPolicy.ts";

Deno.test("allows the production site", () => {
  if (!originAllowed("https://factur4pp.netlify.app")) throw new Error("production origin should be allowed");
});

Deno.test("allows canonical Deploy Preview aliases for this site", () => {
  for (const origin of [
    "https://deploy-preview-10--factur4pp.netlify.app",
    "https://deploy-preview-13--factur4pp.netlify.app",
  ]) {
    if (!originAllowed(origin)) throw new Error(`expected allowed origin: ${origin}`);
  }
});

Deno.test("rejects other hosts and non-canonical preview origins", () => {
  for (const origin of [
    "https://factur4pp.netlify.app.evil.example",
    "https://deploy-preview-13--other-site.netlify.app",
    "http://deploy-preview-13--factur4pp.netlify.app",
    "https://deploy-preview-abc--factur4pp.netlify.app",
    "https://random.netlify.app",
  ]) {
    if (originAllowed(origin)) throw new Error(`unexpectedly allowed origin: ${origin}`);
  }
});

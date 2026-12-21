import { isAllowedOrigin } from "./originRules.ts";

Deno.test("allows the production origin", () => {
  if (!isAllowedOrigin("https://factur4pp.netlify.app")) {
    throw new Error("Production origin should be allowed");
  }
});

Deno.test("allows numbered deploy previews, including future previews", () => {
  for (const origin of [
    "https://deploy-preview-2--factur4pp.netlify.app",
    "https://deploy-preview-4--factur4pp.netlify.app",
    "https://deploy-preview-5--factur4pp.netlify.app",
    "https://deploy-preview-125--factur4pp.netlify.app",
  ]) {
    if (!isAllowedOrigin(origin)) throw new Error("Expected allowed origin: " + origin);
  }
});

Deno.test("allows requests without an Origin header", () => {
  if (!isAllowedOrigin("")) throw new Error("Missing Origin should remain supported");
});

Deno.test("rejects lookalike hosts and non-preview Netlify deploys", () => {
  for (const origin of [
    "https://deploy-preview-5--factur4pp.netlify.app.evil.example",
    "https://deploy-preview-5--other-site.netlify.app",
    "https://branch--factur4pp.netlify.app",
    "http://deploy-preview-5--factur4pp.netlify.app",
    "https://deploy-preview-5--factur4pp.netlify.app:444",
    "https://factur4pp.netlify.app.evil.example",
    "null",
  ]) {
    if (isAllowedOrigin(origin)) throw new Error("Unexpectedly allowed origin: " + origin);
  }
});

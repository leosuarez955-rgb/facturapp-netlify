const PRODUCTION_ORIGIN = "https://factur4pp.netlify.app";
const NETLIFY_PREVIEW_ORIGIN = /^https:\/\/deploy-preview-[1-9][0-9]*--factur4pp\.netlify\.app$/;

/**
 * Allow the production site and numbered Netlify deploy previews for this site.
 * Browser Origin values are serialized origins (scheme + host + optional port),
 * so requiring URL.origin to equal the input rejects paths, credentials and ports.
 * Requests without an Origin header remain supported for non-browser clients.
 */
export function isAllowedOrigin(origin: string): boolean {
  if (origin === "") return true;

  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== "https:" || parsed.origin !== origin) return false;
    return origin === PRODUCTION_ORIGIN || NETLIFY_PREVIEW_ORIGIN.test(origin);
  } catch {
    return false;
  }
}

const EXACT_ALLOWED_ORIGINS = new Set([
  "https://factur4pp.netlify.app",
]);

const NETLIFY_PREVIEW_ORIGIN = /^https:\/\/deploy-preview-\d+--factur4pp\.netlify\.app$/;

/** Allow production and only this Netlify site's canonical Deploy Preview hosts. */
export function originAllowed(origin: string): boolean {
  return !origin || EXACT_ALLOWED_ORIGINS.has(origin) || NETLIFY_PREVIEW_ORIGIN.test(origin);
}

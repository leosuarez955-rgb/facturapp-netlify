const PWNED_PASSWORDS_RANGE_URL = "https://api.pwnedpasswords.com/range/";
const PWNED_PASSWORDS_TIMEOUT_MS = 10_000;

function isAbortError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "name" in error &&
    (error as { name?: unknown }).name === "AbortError";
}

export async function verificarPasswordNoFiltrada(password: string): Promise<void> {
  if (password.length < 12) {
    throw new Error("La contraseña debe tener al menos 12 caracteres.");
  }

  if (!globalThis.crypto?.subtle) {
    throw new Error("Este navegador no permite verificar la seguridad de la contraseña. Actualizá el navegador e intentá nuevamente.");
  }

  const digest = await globalThis.crypto.subtle.digest(
    "SHA-1",
    new TextEncoder().encode(password),
  );
  const hash = Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  const prefix = hash.slice(0, 5);
  const suffix = hash.slice(5);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), PWNED_PASSWORDS_TIMEOUT_MS);
  let responseBody: string;

  try {
    const response = await fetch(`${PWNED_PASSWORDS_RANGE_URL}${prefix}`, {
      method: "GET",
      headers: { "Add-Padding": "true" },
      cache: "no-store",
      signal: controller.signal,
    });

    if (response.status === 429) {
      throw new Error("HTTP_429");
    }
    if (!response.ok) {
      throw new Error("HTTP_STATUS");
    }

    responseBody = await response.text();
  } catch (error) {
    if (isAbortError(error)) {
      throw new Error("La verificación de seguridad está tardando demasiado. No se pudo completar la operación; intentá nuevamente.");
    }
    if (error instanceof Error && error.message === "HTTP_429") {
      throw new Error("El servicio de verificación recibió demasiadas consultas. Esperá unos minutos e intentá nuevamente.");
    }
    if (error instanceof Error && error.message === "HTTP_STATUS") {
      throw new Error("El servicio de verificación de contraseñas no está disponible. No se pudo completar la operación; intentá nuevamente más tarde.");
    }
    throw new Error("No pudimos comprobar si la contraseña aparece en filtraciones conocidas. No se pudo completar la operación; intentá nuevamente.");
  } finally {
    clearTimeout(timeoutId);
  }

  const matches = responseBody.split(/\\r?\\n/);
  const isCompromised = matches.some((line) => {
    const [candidate, countText] = line.trim().split(":");
    return candidate?.toUpperCase() === suffix && Number(countText) > 0;
  });

  if (isCompromised) {
    throw new Error("Esta contraseña aparece en filtraciones conocidas. Elegí una contraseña diferente que no uses en otros servicios.");
  }
}

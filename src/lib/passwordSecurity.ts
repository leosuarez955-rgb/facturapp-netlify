const PWNED_PASSWORDS_RANGE_URL = "https://api.pwnedpasswords.com/range/";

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

  let response: Response;
  try {
    response = await fetch(`${PWNED_PASSWORDS_RANGE_URL}${prefix}`, {
      method: "GET",
      headers: { "Add-Padding": "true" },
      cache: "no-store",
    });
  } catch {
    throw new Error("No pudimos comprobar si la contraseña aparece en filtraciones conocidas. No se creó la cuenta; intentá nuevamente.");
  }

  if (!response.ok) {
    throw new Error("El servicio de verificación de contraseñas no está disponible. No se creó la cuenta; intentá nuevamente más tarde.");
  }

  const matches = (await response.text()).split(/\\r?\\n/);
  const isCompromised = matches.some((line) => {
    const [candidate, countText] = line.trim().split(":");
    return candidate?.toUpperCase() === suffix && Number(countText) > 0;
  });

  if (isCompromised) {
    throw new Error("Esta contraseña aparece en filtraciones conocidas. Elegí una contraseña diferente que no uses en otros servicios.");
  }
}

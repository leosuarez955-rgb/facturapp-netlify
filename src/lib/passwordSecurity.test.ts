import { afterEach, describe, expect, it, vi } from "vitest";
import { verificarPasswordNoFiltrada } from "./passwordSecurity";

const password = "ClaveSeguraDePrueba2026!";

async function hashPassword(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("verificación de contraseñas filtradas", () => {
  it("rechaza contraseñas menores a 12 caracteres sin consultar el servicio", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(verificarPasswordNoFiltrada("corta")).rejects.toThrow(/12 caracteres/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("envía solo el prefijo SHA-1 y rechaza una contraseña encontrada", async () => {
    const hash = await hashPassword(password);
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(`${"A".repeat(35)}:0\r\n${hash.slice(5)}:4\r\n`, { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(verificarPasswordNoFiltrada(password)).rejects.toThrow(/filtraciones conocidas/);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`);
    expect(options.headers).toEqual({ "Add-Padding": "true" });
    expect(options.signal).toBeInstanceOf(AbortSignal);
    expect(url).not.toContain(hash);
    expect(JSON.stringify(options)).not.toContain(password);
  });

  it("acepta una contraseña no encontrada o una entrada de padding con contador cero", async () => {
    const hash = await hashPassword(password);
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(`${hash.slice(5)}:0\r\n`, { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(verificarPasswordNoFiltrada(password)).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith(
      `https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`,
      expect.objectContaining({
        headers: { "Add-Padding": "true" },
        signal: expect.any(AbortSignal),
      }),
    );
  });

  it("falla de forma segura si el servicio no responde", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network error")));

    await expect(verificarPasswordNoFiltrada(password)).rejects.toThrow(/No se pudo completar la operación/);
  });

  it("informa si el servicio responde con un error HTTP", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 503 })));

    await expect(verificarPasswordNoFiltrada(password)).rejects.toThrow(/no está disponible/);
  });

  it("explica específicamente cuando el servicio limita las consultas (HTTP 429)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 429 })));

    await expect(verificarPasswordNoFiltrada(password)).rejects.toThrow(/demasiadas consultas/);
  });

  it("reconoce AbortError aunque provenga de otro contexto JavaScript", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue({ name: "AbortError" }));

    await expect(verificarPasswordNoFiltrada(password)).rejects.toThrow(/tardando demasiado/);
  });

  it("cancela la consulta si supera el tiempo máximo", async () => {
    // La operación criptográfica se resuelve de inmediato para que el reloj falso
    // mida exclusivamente el timeout de red, no el scheduling de WebCrypto.
    vi.spyOn(crypto.subtle, "digest").mockResolvedValue(new Uint8Array(20).buffer);
    vi.useFakeTimers();

    let receivedSignal: AbortSignal | undefined;
    const fetchMock = vi.fn((_url: string, options: RequestInit) => {
      receivedSignal = options.signal as AbortSignal;
      return new Promise<Response>((_resolve, reject) => {
        receivedSignal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const pending = verificarPasswordNoFiltrada(password);
    const resultado = expect(pending).rejects.toThrow(/tardando demasiado/);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await vi.advanceTimersByTimeAsync(10_000);

    await resultado;
    expect(receivedSignal?.aborted).toBe(true);
  });
});

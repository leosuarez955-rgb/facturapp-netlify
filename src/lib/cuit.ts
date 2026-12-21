/**
 * Normalize only common CUIT presentation separators.
 * Unexpected characters are preserved so validation rejects them instead of silently stripping them.
 */
export function normalizarCuit(value: string): string {
  return Array.from(value.trim()).filter((character) => character.trim() !== "" && character !== "." && character !== "-").join("");
}

export function validarCuit(value: string): boolean {
  const cuit = normalizarCuit(value);
  if (!/^[0-9]{11}$/.test(cuit)) return false;

  const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const sum = weights.reduce((total, weight, index) => total + Number(cuit[index]) * weight, 0);
  const remainder = 11 - (sum % 11);
  const expectedDigit = remainder === 11 ? 0 : remainder === 10 ? 9 : remainder;

  return expectedDigit === Number(cuit[10]);
}

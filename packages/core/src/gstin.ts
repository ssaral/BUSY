/** GSTIN and PAN format checks. Implements GST-ID-01 (docs/compliance/gst.md). */
import { gstState } from "./gst-states.ts";
import { err, ok, type Result } from "./result.ts";

const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const GSTIN_PATTERN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z][A-Z][0-9A-Z]$/;
const PAN_PATTERN = /^[A-Z]{5}\d{4}[A-Z]$/;

export type GstinError =
  | { readonly code: "GSTIN_FORMAT"; readonly input: string }
  | { readonly code: "GSTIN_STATE"; readonly stateCode: string }
  | { readonly code: "GSTIN_CHECKSUM"; readonly expected: string };

/** The check character for the first 14 characters of a GSTIN (Luhn mod 36). */
export function gstinCheckCharacter(first14: string): string {
  let total = 0;
  for (let i = 0; i < 14; i++) {
    const value = ALPHABET.indexOf(first14.charAt(i));
    if (value < 0) throw new RangeError("GSTIN may contain only digits and capital letters");
    const product = value * (i % 2 === 0 ? 1 : 2);
    total += Math.floor(product / 36) + (product % 36);
  }
  return ALPHABET.charAt((36 - (total % 36)) % 36);
}

/**
 * Checks a GSTIN's shape, state code and check character. Returns it trimmed and in capitals.
 * Passing means the number is well formed, not that it is registered.
 */
export function validateGstin(input: string): Result<string, GstinError> {
  const gstin = input.trim().toUpperCase();
  if (!GSTIN_PATTERN.test(gstin)) return err({ code: "GSTIN_FORMAT", input });
  const stateCode = gstin.slice(0, 2);
  if (!gstState(stateCode)) return err({ code: "GSTIN_STATE", stateCode });
  const expected = gstinCheckCharacter(gstin.slice(0, 14));
  return gstin.endsWith(expected) ? ok(gstin) : err({ code: "GSTIN_CHECKSUM", expected });
}

/** The PAN inside a GSTIN (characters 3 to 12). */
export function panFromGstin(gstin: string): string {
  return gstin.slice(2, 12);
}

export function isPan(value: string): boolean {
  return PAN_PATTERN.test(value);
}

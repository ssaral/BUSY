/**
 * Result type for operations that can fail because of user input or business rules.
 *
 * Convention for packages/core:
 * - Expected failures (invalid input, unbalanced voucher, insufficient stock) return `err(...)`.
 * - Programmer errors (broken invariants that indicate a bug) throw.
 */
export type Result<T, E> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}

/** Passwords and tokens (ADR 0014). Only hashes are ever stored. */
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

export interface HashCost {
  readonly n: number;
  readonly r: number;
  readonly p: number;
}
/** OWASP's recommended scrypt setting that needs 32 MB: N=2^15, r=8, p=3. */
export const DEFAULT_COST: HashCost = { n: 2 ** 15, r: 8, p: 3 };
const KEY_BYTES = 32;

function derive(password: string, salt: Buffer, { n, r, p }: HashCost): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const options = { N: n, r, p, maxmem: 256 * n * r };
    // The same password can be typed as different code points; normalising makes them equal.
    scrypt(password.normalize("NFKC"), salt, KEY_BYTES, options, (error, key) =>
      error ? reject(error) : resolve(key),
    );
  });
}

export async function hashPassword(password: string, cost = DEFAULT_COST): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, cost);
  return [
    "scrypt",
    cost.n,
    cost.r,
    cost.p,
    salt.toString("base64url"),
    key.toString("base64url"),
  ].join("$");
}

export async function checkPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, n, r, p, salt, key] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !key) return false;
  const expected = Buffer.from(key, "base64url");
  const cost = { n: Number(n), r: Number(r), p: Number(p) };
  const actual = await derive(password, Buffer.from(salt, "base64url"), cost);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** A 256-bit random token to give out once. */
export const newToken = (): string => randomBytes(32).toString("base64url");
/** Tokens are already random, so a fast hash is enough. */
export const hashToken = (token: string): string =>
  createHash("sha256").update(token).digest("hex");

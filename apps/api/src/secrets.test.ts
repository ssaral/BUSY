import { describe, expect, it } from "vitest";
import { checkPassword, DEFAULT_COST, hashPassword, hashToken, newToken } from "./secrets.ts";

const cheap = { n: 16, r: 1, p: 1 };

describe("passwords and tokens", () => {
  it("accepts the right password only, and never stores it", async () => {
    const stored = await hashPassword("correct horse", cheap);
    expect(stored).not.toContain("horse");
    expect(await checkPassword("correct horse", stored)).toBe(true);
    expect(await checkPassword("correct horsf", stored)).toBe(false);
    expect(await checkPassword("anything", "not a hash")).toBe(false);
  });

  it("gives equal passwords different hashes", async () => {
    expect(await hashPassword("same", cheap)).not.toBe(await hashPassword("same", cheap));
  });

  it("works at the strength used in production", async () => {
    const stored = await hashPassword("x", DEFAULT_COST);
    expect(stored).toMatch(/^scrypt\$32768\$8\$3\$/);
    expect(await checkPassword("x", stored)).toBe(true);
  });

  it("makes long random tokens and keeps only their hash", () => {
    const [a, b] = [newToken(), newToken()];
    expect(a).not.toBe(b);
    expect(a).toHaveLength(43);
    expect(hashToken(a)).toMatch(/^[0-9a-f]{64}$/);
  });
});

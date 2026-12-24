import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type Clock, createUuidV7Generator, isUuid, uuidV7Timestamp } from "./ids.ts";

const zeros = (length: number) => new Uint8Array(length);
const ones = (length: number) => new Uint8Array(length).fill(255);
const fixed = (now: number): Clock => ({ now: () => now });

describe("createUuidV7Generator", () => {
  it("writes the time, version and variant where RFC 9562 puts them", () => {
    // Timestamp from the RFC's own UUIDv7 example.
    expect(createUuidV7Generator(fixed(0x017f22e279b0), zeros).next()).toBe(
      "017f22e2-79b0-7000-8000-000000000000",
    );
    expect(createUuidV7Generator(fixed(0x017f22e279b0), ones).next()).toBe(
      "017f22e2-79b0-77ff-bfff-ffffffffffff",
    );
  });

  it("keeps increasing within one millisecond and past the counter limit", () => {
    const ids = createUuidV7Generator(fixed(1_800_000_000_000), ones);
    const made = Array.from({ length: 5000 }, () => ids.next());
    expect(new Set(made).size).toBe(5000);
    expect([...made].sort()).toEqual(made);
  });

  it("keeps increasing whatever the clock does", () => {
    fc.assert(
      fc.property(fc.array(fc.nat(2_000_000_000), { minLength: 2, maxLength: 50 }), (times) => {
        let i = 0;
        const ids = createUuidV7Generator({ now: () => times[i++] ?? 0 }, zeros);
        const made = times.map(() => ids.next());
        expect(made.every(isUuid)).toBe(true);
        for (let n = 1; n < made.length; n++) {
          expect((made[n] ?? "") > (made[n - 1] ?? "")).toBe(true);
        }
      }),
      { numRuns: 1000 },
    );
  });

  it("refuses a broken clock or random source", () => {
    expect(() => createUuidV7Generator(fixed(Number.NaN), zeros).next()).toThrow(RangeError);
    expect(() => createUuidV7Generator(fixed(1), () => new Uint8Array(3)).next()).toThrow(
      RangeError,
    );
  });
});

describe("reading IDs", () => {
  it("recovers the timestamp", () => {
    const id = createUuidV7Generator(fixed(1_800_000_000_123), ones).next();
    expect(uuidV7Timestamp(id)).toBe(1_800_000_000_123);
  });

  it("recognises UUID text", () => {
    expect(isUuid("017f22e2-79b0-7cc3-98c4-dc0c0c07398f")).toBe(true);
    expect(isUuid("017F22E2-79B0-7CC3-98C4-DC0C0C07398F")).toBe(false);
    expect(isUuid("not-an-id")).toBe(false);
  });
});

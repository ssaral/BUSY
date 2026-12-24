/**
 * Identity and time, injected so the engine stays pure (docs/RULES.md R8, R16; ADR 0003).
 */

/** Supplies the current time. Apps pass a real clock; tests pass a fixed one. */
export interface Clock {
  /** Milliseconds since the Unix epoch, UTC. */
  now(): number;
}

/** Supplies new record IDs. */
export interface IdGenerator {
  next(): string;
}

/** Fills and returns `length` random bytes. Apps pass a cryptographically secure source. */
export type RandomBytes = (length: number) => Uint8Array;

const MAX_TIMESTAMP = 2 ** 48 - 1;
const MAX_SEQUENCE = 0xfff;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/**
 * Creates a UUIDv7 generator (RFC 9562, section 5.7). IDs from one generator always increase:
 * a 12-bit counter orders IDs made in the same millisecond, and the last timestamp is reused if
 * the clock goes backwards.
 */
export function createUuidV7Generator(clock: Clock, randomBytes: RandomBytes): IdGenerator {
  let lastTimestamp = -1;
  let sequence = 0;
  return {
    next() {
      const now = clock.now();
      if (!Number.isSafeInteger(now) || now < 0 || now > MAX_TIMESTAMP) {
        throw new RangeError(`Clock returned an invalid time: ${now}`);
      }
      const bytes = randomBytes(10);
      if (bytes.length !== 10) throw new RangeError("RandomBytes returned the wrong length");
      if (now > lastTimestamp) {
        lastTimestamp = now;
        // Start in the lower half so there is room to count up within the millisecond.
        sequence = (((bytes[0] ?? 0) << 8) | (bytes[1] ?? 0)) & 0x7ff;
      } else if (sequence < MAX_SEQUENCE) {
        sequence += 1;
      } else {
        lastTimestamp += 1;
        sequence = 0;
      }
      const time = lastTimestamp.toString(16).padStart(12, "0");
      const counter = sequence.toString(16).padStart(3, "0");
      const tail = [...bytes.slice(2)];
      tail[0] = ((tail[0] ?? 0) & 0x3f) | 0x80;
      const tailHex = tail.map((b) => b.toString(16).padStart(2, "0")).join("");
      return `${time.slice(0, 8)}-${time.slice(8)}-7${counter}-${tailHex.slice(0, 4)}-${tailHex.slice(4)}`;
    },
  };
}

/** True for a lower-case UUID in the standard text form. */
export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

/** The creation time inside a UUIDv7, in epoch milliseconds. Use for ordering hints only. */
export function uuidV7Timestamp(id: string): number {
  return Number.parseInt(id.slice(0, 8) + id.slice(9, 13), 16);
}

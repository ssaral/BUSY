/** Every test runs on the same day, so none starts to fail when a financial year ends. */
import { vi } from "vitest";

// Only the date stands still; timers run as usual.
vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-24T10:00:00+05:30") });

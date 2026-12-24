import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addDays, dateOnly, financialYearPeriod } from "./dates.ts";
import { type Paise, paise, sum } from "./money.ts";
import { quantity, wholeUnits } from "./quantity.ts";
import type { StockItem, ValuationMethod } from "./stock-items.ts";
import type { StockMovement } from "./stock-movements.ts";
import { compareMovements, stockBalances } from "./stock-movements.ts";
import { stockSummary } from "./stock-reports.ts";
import { testItems, testMasters } from "./testing.ts";
import { positionOn, valueItem, valueStock } from "./valuation.ts";

const soap = testItems.get("soap") as StockItem;
const start = dateOnly("2026-04-01");
const end = dateOnly("2027-03-31");
const runs = { numRuns: 1000 };

type Step =
  | { kind: "in"; day: number; godown: string; units: number; value: number }
  | { kind: "out"; day: number; godown: string; units: number }
  | { kind: "move"; day: number; from: string; to: string; units: number };

const day = fc.nat(300);
const godown = fc.constantFrom("main", "north");
const units = fc.integer({ min: 1, max: 500 });
const anyStep: fc.Arbitrary<Step> = fc.oneof(
  fc.record({ kind: fc.constant("in" as const), day, godown, units, value: fc.nat(10_000_000) }),
  fc.record({ kind: fc.constant("out" as const), day, godown, units }),
  fc.record({ kind: fc.constant("move" as const), day, from: godown, to: godown, units }),
);
const anySteps = fc.array(anyStep, { maxLength: 30 });

const toMovements = (steps: Step[]): StockMovement[] =>
  steps.flatMap((step, i): StockMovement[] => {
    const base = {
      documentId: `d${String(i).padStart(3, "0")}`,
      lineId: "l",
      date: addDays(start, step.day),
      itemId: "soap",
    };
    if (step.kind === "in") {
      return [
        {
          ...base,
          godownId: step.godown,
          kind: "purchase",
          quantity: wholeUnits(step.units),
          value: paise(step.value),
        },
      ];
    }
    if (step.kind === "out") {
      return [{ ...base, godownId: step.godown, kind: "sale", quantity: wholeUnits(-step.units) }];
    }
    return [
      { ...base, godownId: step.from, kind: "transfer", quantity: wholeUnits(-step.units) },
      { ...base, godownId: step.to, kind: "transfer", quantity: wholeUnits(step.units) },
    ];
  });
const total = (movements: StockMovement[]) =>
  stockBalances(movements).reduce((t, b) => t + b.quantity, 0);

/** Drops sales that would take the item's total stock below zero. */
function keepNonNegative(movements: StockMovement[]): StockMovement[] {
  let held = 0;
  return [...movements].sort(compareMovements).filter((m) => {
    if (m.kind === "transfer") return true;
    if (held + m.quantity < 0) return false;
    held += m.quantity;
    return true;
  });
}

describe("rules that hold for any stock movements", () => {
  it("creates or destroys stock only through goods in and goods out", () => {
    fc.assert(
      fc.property(anySteps, (steps) => {
        const expected = steps.reduce(
          (t, s) => t + (s.kind === "in" ? s.units : s.kind === "out" ? -s.units : 0),
          0,
        );
        expect(total(toMovements(steps))).toBe(wholeUnits(expected));
      }),
      runs,
    );
  });

  it("has godown stock adding up to the valued quantity of the item", () => {
    fc.assert(
      fc.property(anySteps, (steps) => {
        const movements = toMovements(steps);
        const valued = positionOn(valueStock(movements, testMasters).get("soap"), end);
        expect(valued.quantity).toBe(quantity(total(movements)));
      }),
      runs,
    );
  });

  it.each<ValuationMethod>(["average", "fifo"])(
    "never values real stock below zero with %s",
    (valuation) => {
      fc.assert(
        fc.property(anySteps, (steps) => {
          const entries = valueItem({ ...soap, valuation }, toMovements(steps)).entries;
          for (const { after } of entries) {
            if (after.quantity >= 0) expect(after.value).toBeGreaterThanOrEqual(0);
            if (after.quantity === 0) expect(after.value).toBe(0);
          }
        }),
        runs,
      );
    },
  );

  it.each<ValuationMethod>(["average", "fifo"])(
    "accounts for every paisa of cost with %s when stock never goes negative",
    (valuation) => {
      fc.assert(
        fc.property(anySteps, (steps) => {
          const movements = keepNonNegative(toMovements(steps));
          const { entries } = valueItem({ ...soap, valuation }, movements);
          const cost = (sign: 1 | -1): Paise =>
            sum(entries.filter((e) => Math.sign(e.movement.quantity) === sign).map((e) => e.cost));
          const closing = entries.at(-1)?.after.value ?? 0;
          expect(cost(1) - cost(-1)).toBe(closing);
        }),
        runs,
      );
    },
  );

  it("does not change value when stock moves between godowns", () => {
    fc.assert(
      fc.property(anySteps, (steps) => {
        const movements = toMovements(steps);
        const value = (list: StockMovement[]) =>
          positionOn(valueStock(list, testMasters).get("soap"), end).value;
        expect(value(movements)).toBe(value(movements.filter((m) => m.kind !== "transfer")));
      }),
      runs,
    );
  });

  it("has a stock summary whose columns add up", () => {
    fc.assert(
      fc.property(anySteps, (steps) => {
        const rows = stockSummary(
          valueStock(toMovements(steps), testMasters),
          financialYearPeriod(2026),
        );
        for (const { opening, inward, outward, corrections, closing } of rows) {
          expect(opening.quantity + inward.quantity - outward.quantity).toBe(closing.quantity);
          expect(opening.value + inward.value - outward.value + corrections).toBe(closing.value);
        }
      }),
      runs,
    );
  });
});

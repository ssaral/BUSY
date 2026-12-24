import { dateOnly, paise, rate, wholeUnits } from "@distro/core";
import { describe, expect, it } from "vitest";
import { element } from "../xml.ts";
import {
  amount,
  creditDays,
  date,
  fromSide,
  percentBp,
  periodEnd,
  quantityWithUnit,
  rateWithUnit,
  reference,
  TallyValueError,
  toSide,
} from "./values.ts";

const node = (text: string) => element("R", [element("T", text)]);

describe("Tally values", () => {
  it("reads negative amounts as debits", () => {
    expect(toSide(amount(node("-1180.00"), "T") ?? paise(0))).toEqual({
      side: "Dr",
      amount: 118_000,
    });
    expect(toSide(amount(node("90.5"), "T") ?? paise(0))).toEqual({ side: "Cr", amount: 9_050 });
    expect(fromSide("Dr", paise(118_000))).toBe("-1180.00");
    expect(fromSide("Cr", paise(5))).toBe("0.05");
  });

  it("refuses amounts it cannot read exactly", () => {
    for (const bad of ["12.345", "1e5", "$ 5", "10 @ 80"]) {
      expect(() => amount(node(bad), "T")).toThrow(TallyValueError);
    }
    expect(amount(node("12.5000"), "T")).toBe(1_250);
    expect(amount(node(""), "T")).toBeUndefined();
  });

  it("reads quantities and prices with their units", () => {
    expect(quantityWithUnit(node(" 1,200 Pcs"), "T")).toEqual({
      quantity: wholeUnits(1200),
      unit: "Pcs",
    });
    expect(quantityWithUnit(node("24 Pcs = 2 Box"), "T")).toEqual({
      quantity: wholeUnits(24),
      unit: "Pcs",
    });
    expect(quantityWithUnit(node("2.500 Kg"), "T")).toEqual({ quantity: 2_500, unit: "Kg" });
    expect(rateWithUnit(node("125.50/Pcs"), "T")).toEqual({ rate: rate(1_255_000), unit: "Pcs" });
  });

  it("refuses compound quantities rather than misreading them", () => {
    expect(() => quantityWithUnit(node("2 Box 5 Pcs"), "T")).toThrow(TallyValueError);
  });

  it("reads dates, credit periods and expiry", () => {
    const from = dateOnly("2026-01-31");
    expect(date(node("20260430"), "T")).toBe("2026-04-30");
    expect(() => date(node("20260431"), "T")).toThrow(TallyValueError);
    expect(creditDays(node("45 Days"), "T")).toBe(45);
    expect(periodEnd(node("30 Days"), "T", from)).toBe("2026-03-02");
    expect(periodEnd(node("1 Month"), "T", from)).toBe("2026-02-28");
    expect(periodEnd(node("31-Dec-2027"), "T", from)).toBe("2027-12-31");
    expect(periodEnd(node("5-Jan-28"), "T", from)).toBe("2028-01-05");
  });

  it("reads percentages and empty references", () => {
    expect(percentBp(node("2.5"), "T")).toBe(250);
    expect(percentBp(node("18.00%"), "T")).toBe(1800);
    expect(reference(node("Not Applicable"), "T")).toBeUndefined();
    expect(reference(node("Main Location"), "T")).toBe("Main Location");
  });
});

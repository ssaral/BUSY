# Engine design

How `packages/core` fits together. `RULES.md` says what must be true; this file says how the engine makes it true. Read it before changing the engine.

## Shape

The engine is a set of pure functions. Callers pass in plain data (masters, vouchers, a date) and get plain data back. It never reads a clock, a database or the network.

```
values      money, quantity, rate, dates, ids
masters     groups, ledgers, company, units, stock items, godowns, batches, price lists
documents   voucher, orders, stock vouchers, number series, lifecycle
derivation  gst, invoice (item lines -> ledger lines + stock movements)
reports     ledger, day book, trial balance, P&L, balance sheet, outstanding, stock, valuation
```

Each layer may use only the layers above it.

## Values

| Value      | Stored as                         | Example           | Why                                             |
| ---------- | --------------------------------- | ----------------- | ----------------------------------------------- |
| `Paise`    | integer paise                     | `₹118.50` = 11850 | R1, ADR 0002                                    |
| `Quantity` | integer thousandths               | `2.5 Kg` = 2500   | Kg and litre sales need 3 decimals              |
| `Rate`     | integer ten-thousandths of a rupee | `₹0.0125` = 125   | Cheap items sold in bulk have rates under a paisa |
| Percentage | integer basis points              | `18%` = 1800      | ADR 0002                                        |
| `DateOnly` | `YYYY-MM-DD` string               | `2026-12-24`      | No time zone; sorts correctly as text (R17)     |
| ID         | UUIDv7 string                     |                   | ADR 0003                                        |

`amount = quantity x rate` is computed in `BigInt` and rounded once, to the paisa, half away from zero.

## The voucher

One `Voucher` type covers every accounting voucher. It has a header, **ledger lines** (side and positive amount), optional **bill allocations** on party lines and, for invoices and notes, **item lines**.

```
draft -> provisional -> posted -> cancelled
              \-> rejected (stays on the device; never enters the books)
```

- Altering a posted voucher returns a **new version** (`version + 1`). The caller stores both. Reports call `effectiveVouchers`, which keeps the latest version of each voucher and drops cancelled ones.
- Cancelling is also a new version. The number is kept.
- Reports count only `posted` vouchers unless the caller asks for provisional ones too, as an offline device does.

## Accounts and stock cannot disagree (R6)

For Sales, Purchase, Credit Note and Debit Note, the user enters **item lines**. `buildInvoice` derives everything else from them:

```
item lines + party + GST details
   -> taxable value per line (quantity x rate - discount)
   -> tax per line (CGST + SGST, or IGST)
   -> ledger lines (party, sales or purchase, tax ledgers, round-off)
   -> stock movements (item, godown, batch, quantity in or out)
```

The voucher keeps its item lines, and posting derives the ledger lines again and compares them. A voucher whose ledger lines do not match its items is refused.

## GST

- Place of supply against the supplier's state decides CGST + SGST or IGST.
- Rates are data on the stock item with effective-from dates. No rate is written in code.
- Tax is computed per line and rounded to the paisa. For intra-state supplies each half is computed from half the rate, so CGST always equals SGST.
- The invoice total is rounded to the rupee and the difference goes to the round-off ledger. This is a setting.
- Every rule has an ID in `compliance/gst.md`. All of them still need CA review.

## Stock

- Stock is the sum of **movements** (R5). There is no stored balance to edit.
- A delivery note moves stock. An invoice made from that delivery note does not move it again.
- Negative stock is allowed and reported, never blocked (ADR 0005).
- Valuation is computed per item across all our own godowns, so a transfer between godowns never changes the value of stock.

## Errors

User mistakes return `Result` with **every** problem found, each with a stable `code`. The apps turn codes into English. Only programmer mistakes throw.

## Proof

Example tests check known answers. Property tests check rules that must hold for any input: vouchers balance, trial balances balance, transfers net to zero, cancelling removes exactly one voucher's effect. The sample distributor checks whole reports against figures worked out by hand.

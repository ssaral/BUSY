# Vision

> Working codename: **Distro**. The repository is called `BUSY`, but BUSY is the trademark of a competing product (BUSY Infotech / IndiaMART), so the product needs its own name before launch. Until then, code uses the `@distro/*` package scope.

## The final goal

An accounting, inventory and field-sales platform that an Indian **distributor or wholesaler** with **multiple godowns** and a **field sales team** can run their entire business on, from anywhere, even when the internet is down, and that their CA is happy to work with.

When it is done, a distributor should be able to:

1. Record purchases, sales, returns, receipts, payments and stock transfers across several godowns, with batch and expiry tracking, faster than in Tally.
2. Let salespeople book orders, check live stock and collect payments from a phone in a shop with poor signal.
3. Work in the office during an internet outage and have everything sync correctly afterwards.
4. Check sales, stock and outstanding from home or while travelling, on the web or phone.
5. Generate GST-compliant invoices, e-invoices and e-way bills, and prepare GSTR-1, GSTR-3B and GSTR-2B reconciliation.
6. Move their books in from Tally or BUSY, and hand data back to a CA who uses Tally or BUSY, without retyping anything.
7. Trust that the books are correct: every change is audited, posted entries are never silently edited, and nothing is lost.

## Who it is for (first)

**Distributors and wholesalers** (FMCG, pharma, electrical, hardware, consumer goods and similar) with roughly 2 to 50 staff, 1 to 10 godowns, 2 to 30 salespeople, and a few hundred to a few thousand invoices a month. Most currently use Tally or BUSY on one office PC, plus WhatsApp and paper order books for the field team.

Other segments (retailers, small manufacturers, service businesses) come later. The core engine is designed so they can be added, but **do not build for them now**.

## Why they would switch

| Their pain today                                            | What we do                                                          |
| ----------------------------------------------------------- | ------------------------------------------------------------------- |
| Tally lives on one PC; remote access needs hosting tricks   | Cloud backend with web and mobile access built in                   |
| Cloud tools stop working when the internet drops            | Offline-first desktop and mobile apps that sync later               |
| Salespeople phone or WhatsApp orders; office retypes them   | Field app books orders straight into the system                     |
| Stock by godown and batch expiry is hard to see quickly     | Godown-wise, batch-wise and expiry reports as first-class features  |
| Fear of losing years of data and the CA refusing a new tool | One-click import from Tally and BUSY, and clean export back to them |

## What we must be as good as Tally at

- **Speed of data entry.** Keyboard-first. An accountant entering 200 vouchers a day must not slow down.
- **Correctness.** Books must balance to the paisa. Reports must match Tally's for the same data.
- **Reliability.** Never lose data. Survive bad internet, power cuts and crashed PCs.

## What success looks like

- **Milestone M1, engine proven:** our engine reproduces a real (anonymized) Tally company's trial balance, stock summary and party outstanding to the paisa.
- **Milestone M2, online pilot:** a pilot distributor's accountant runs a full day's work in the web app alongside Tally.
- **Milestone M3, offline and field:** two offline office PCs and a field team sync correctly over a week.
- **Milestone M4, compliance:** a CA signs off on a month of GST returns produced by the system.
- **Milestone M5, launch:** three pilot distributors run their live books on it for a full month.

## Non-goals for now

- Payroll, HR, manufacturing (BOM/production), job work, POS retail billing, multi-currency, consolidated group accounts.
- Our own scripting or customization language (like Tally's TDL).
- Supporting every possible business. Depth for distributors beats breadth.

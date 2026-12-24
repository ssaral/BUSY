# Stage 2: Inventory and distribution engine

**Goal:** extend `packages/core` with everything a distributor needs to track stock across godowns and batches, price it, value it, and move it through orders, invoices, returns and transfers, with accounts and stock always in agreement.

**Read first:** `docs/RULES.md` (R5 to R7 especially), `docs/DOMAIN.md` (inventory terms), Stage 1 code.

## Scope

**In:** units, stock items, godowns, batches, item lines on vouchers, stock movements, valuation, price levels, orders, stock reports.

**Out:** manufacturing (BOM, production), serial-number tracking (later, if pilots need it), schemes and complex discounts (later), I/O of any kind.

## Checklist

### Masters

- [x] **S2.01** Units of measure: simple units (Pcs, Kg, Ltr) with decimal places, compound units (Box of 12 Pcs, Case of 24 Pcs), conversion between them; GST UQC code per unit
- [ ] **S2.02** Stock groups and stock categories
- [ ] **S2.03** Stock items: name, alias, part number, group, base unit and alternate unit, HSN/SAC code, GST rate (with effective-from dates, since rates change), MRP, standard cost and selling price, reorder level and quantity, flags for batch tracking and expiry
- [ ] **S2.04** Godowns: hierarchy (a godown can contain sub-godowns), one default godown, flag for "third-party stock" (stock held for others, excluded from our valuation)
- [ ] **S2.05** Batches: batch number, manufacturing date, expiry date, per item; stock is tracked per item + godown + batch

### Vouchers with stock

- [ ] **S2.06** Item lines on Sales, Purchase, Credit Note, Debit Note: item, godown, batch, quantity, unit, rate, discount, taxable value, GST per line; ledger lines are derived from item lines (sales/purchase ledger, tax ledgers, party), so accounts and stock cannot disagree
- [ ] **S2.07** Stock-only vouchers: Stock Journal (transfer between godowns, and adjustments), Physical Stock (count, generates the difference), Delivery Note and Receipt Note (goods moved before invoicing)
- [ ] **S2.08** Stock movements: every inventory effect is a movement record (item, godown, batch, quantity in or out, value, source voucher and version); stock balances are always computed from movements, never stored as an editable number
- [ ] **S2.09** Negative stock: allowed but flagged (offline devices can oversell; see `decisions/0005`); report lists every item, godown and batch that went negative, and when

### Pricing and orders

- [ ] **S2.10** Price levels (for example Wholesale, Retail, Distributor) with date-effective price lists per item; party default price level; line discount percentage
- [ ] **S2.11** Sales Orders and Purchase Orders: order lines with quantities; converting an order to delivery note or invoice in full or in part; pending-order quantities per line; order status (open, partly fulfilled, fulfilled, closed short)

### Valuation and reports

- [ ] **S2.12** Valuation methods: weighted average (default) and FIFO, per item; closing stock value feeds the P&L and balance sheet from Stage 1
- [ ] **S2.13** Stock reports: stock summary (quantity and value), godown-wise stock, batch-wise stock with expiry, items expiring within N days, item movement analysis, reorder status, pending sales and purchase orders
- [ ] **S2.14** Gross profit per invoice and per item (sales value minus cost at the valuation method)

### Proof

- [ ] **S2.15** Property tests: stock is never created or destroyed except by inward/outward vouchers; godown transfers net to zero across godowns; sum of godown stock equals item stock; valuation never goes below zero for non-negative stock
- [ ] **S2.16** Extend the "sample distributor" fixture with a month of stock: purchases into two godowns, transfers, sales with batches, a sales return, a purchase return, a physical stock count; expected reports written by hand

## Exit criteria

- The sample distributor fixture produces correct stock summary, godown-wise stock, batch/expiry report, P&L and balance sheet (closing stock now computed, not input).
- Property tests pass at 1,000+ cases.

## Notes

- Quantities use the fixed-scale Quantity type from S1.02. Never floating point.
- Keep orders separate from invoices: an order never affects accounts or stock. This is what lets salespeople book orders offline safely.

# 0010: Stock valuation by moving average or FIFO, per item and across godowns

- **Status:** Proposed (the owner and CA should confirm)
- **Date:** 2026-12-24
- **Stage / task:** S2.12

## Context

Closing stock value feeds the profit and loss account and the balance sheet, and the cost of each sale feeds profit per invoice. Tally offers several methods. Its default is called "Avg. Cost". We have no real Tally data yet to see exactly how it averages.

## Decision

- Each item is valued by **weighted average** (default) or **FIFO**.
- The average is a **moving** one: every purchase updates it, and every sale is costed at the average on that day.
- An item is valued across all our own godowns together. A transfer never changes value. Stock held for others is left out.
- Customer returns come back at the current cost. Returns to suppliers leave at the current cost; any difference from the refund shows up in profit.
- On one day, goods coming in count before goods going out.
- Goods sold before they arrive (negative stock) are costed at the last known cost, then at the item's standard cost. The next purchase corrects the value.

## Alternatives considered

- **Periodic average (total cost divided by total quantity for the year):** simple, but the cost of a sale would change every time something is bought later, so profit per invoice would never settle.
- **Valuing each godown separately:** more detail, but a transfer would then change profit.

## Consequences

- Our stock value may differ from Tally's for the same data if Tally averages by period. Stage 3 reconciliation will show this. If it does, add a periodic method instead of changing this one.
- Entering an old purchase late changes the cost of later sales. Reports are recomputed from movements, so they stay consistent.

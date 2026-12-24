# Made-up Tally files

**Written by hand from public documentation, not exported from TallyPrime.** They show that our code handles the structure we expect. They do not prove that Tally writes files this way: real exports are needed for that (S3.02, S3.03).

| File | What it is |
| ---- | ---------- |
| `masters.xml` | Groups, ledgers, units, items with batches, godowns and a custom voucher type |
| `vouchers.xml` | Invoice-mode and voucher-mode entries, a transfer, a cancelled and an optional voucher |
| `trial-balance.xml`, `stock-summary.xml`, `bills.xml` | Reports for 30 April 2026, worked out by hand |
| `expected.json` | What the importer should make of the first two files |

By hand: sale 10 soap at 80 = 800 + 72 + 72 = 944. Cost of soap is 5,000 / 100 = 50, so 90 are left at 4,500. Bank 20,000 - 1,000 rent + 500 received = 19,500. The customer owes 944 - 500 = 444.

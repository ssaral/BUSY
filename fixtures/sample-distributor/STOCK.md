# Sample distributor's stock, April 2026

A separate made-up month that adds stock, worked out by hand. **For the CA to check with the first sample (S1.20).** The code copy is `packages/core/src/sample-stock.fixture.ts`.

Soap (18% GST) and syrup (5%, batch S1) are valued at weighted average. Rice (exempt) is valued first in, first out. All parties are in Maharashtra.

## What happened

| Date | Document | Details |
| ---- | -------- | ------- |
| 1 | Receipt | Capital 5,00,000 into the bank |
| 2 | Purchase SUP/1 | Soap 100 at 50 into Main and 100 at 50 into North; syrup 60 at 40; rice 100 Kg at 30. Goods 15,400 + CGST 960 + SGST 960 = 17,320 |
| 5 | Transfer | 40 soap from North to Main |
| 6 | Purchase SUP/2 | Soap 100 at 56; rice 50 Kg at 33. Goods 7,250 + CGST 504 + SGST 504 = 8,258 |
| 8 | Sale S/1 | Soap 120 at 80; syrup 20 at 60; rice 110 Kg at 40. Goods 15,200 + CGST 894 + SGST 894 = 16,988 |
| 12 | Credit note | Customer returns 10 soap at 80. Goods 800 + CGST 72 + SGST 72 = 944 |
| 15 | Debit note | 20 soap returned to supplier at 56. Goods 1,120 + tax 201.60 = 1,321.60, rounded to 1,322 |
| 20 | Physical stock | Main has 108 soap; the books say 110 |

## Stock

**Soap.** After both purchases: 300 pieces costing 5,000 + 5,000 + 5,600 = 15,600, so 52 each.

| Step | Quantity | Value |
| ---- | -------: | ----: |
| Bought | 300 | 15,600 |
| Sold 120 at cost 52 | 180 | 9,360 |
| Returned 10 at cost 52 | 190 | 9,880 |
| Sent back 20 at cost 52 | 170 | 8,840 |
| Count found 2 fewer | 168 | **8,736** |

Main: 100 + 40 + 100 - 120 + 10 - 20 - 2 = 108. North: 100 - 40 = 60.

**Syrup.** 60 - 20 = 40 at 40 = **1,600**.

**Rice.** Sold 110: 100 at 30 and 10 at 33 = 3,330. Left: 40 at 33 = **1,320**.

**Closing stock: 8,736 + 1,600 + 1,320 = 11,656.**

## Profit

- Sale S/1: 15,200 - (6,240 + 800 + 3,330) = **4,830**
- Credit note: -800 + 520 = **-280**
- Gross profit: sales 14,400 + closing stock 11,656 - purchases 21,530 = **4,526**
- The same another way: 4,830 - 280 - 104 lost in the count + 80 gained on the return to the supplier = 4,526
- Net profit: 4,526 + 0.40 round-off = **4,526.40**

## Balance sheet

- Assets: bank 5,00,000 + customer 16,044 + stock 11,656 = **5,27,700**
- Liabilities: capital 5,00,000 + supplier 24,256 - net GST credit 1,082.40 + profit 4,526.40 = **5,27,700**

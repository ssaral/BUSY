# Sample distributor, April 2026

A made-up company, worked out by hand so the engine has something independent to agree with. **For the CA to check (S1.20).** The code copy is `packages/core/src/sample-distributor.fixture.ts`.

The company is in Maharashtra and starts its books on 1 April 2026 with no opening balances. The customer and supplier are in Maharashtra; "Customer KA" is an unregistered buyer in Karnataka.

## Vouchers

| Date | Voucher | Details | Total (₹) |
| ---- | ------- | ------- | --------: |
| 1 | Receipt | Owner puts capital into the bank | 5,00,000.00 |
| 2 | Contra | Cash withdrawn from the bank | 20,000.00 |
| 3 | Purchase, bill SUP/101 | Goods 2,00,000 + CGST 18,000 + SGST 18,000 | 2,36,000.00 |
| 5 | Sale S/26-27/0001 | Customer: goods 80,000 + CGST 7,200 + SGST 7,200 | 94,400.00 |
| 8 | Sale S/26-27/0002 | Customer KA: goods 12,345.60 at 5% + IGST 617.28 + round-off 0.12 | 12,963.00 |
| 10 | Receipt | From Customer by bank, against S/26-27/0001 | 50,000.00 |
| 12 | Credit note | Customer returns goods 10,000 + CGST 900 + SGST 900 | 11,800.00 |
| 15 | Payment | To Supplier by bank, against SUP/101 | 1,00,000.00 |
| 18 | Debit note | Goods returned to Supplier 5,000 + CGST 450 + SGST 450 | 5,900.00 |
| 20 | Payment | Rent, cash | 15,000.00 |
| 22 | Payment | Freight inward, cash | 2,500.00 |
| 25 | Journal | Supplier allows a discount, against SUP/101 | 1,000.00 |
| 30 | Sale S/26-27/0003 | Cash sale: goods 4,000 + CGST 360 + SGST 360 | 4,720.00 |

## Trial balance at 30 April

| Ledger | Working | Debit | Credit |
| ------ | ------- | ----: | -----: |
| Bank | 5,00,000 - 20,000 + 50,000 - 1,00,000 | 4,30,000.00 | |
| Cash | 20,000 - 15,000 - 2,500 + 4,720 | 7,220.00 | |
| Customer | 94,400 - 50,000 - 11,800 | 32,600.00 | |
| Customer KA | | 12,963.00 | |
| Input CGST | 18,000 - 450 | 17,550.00 | |
| Input SGST | 18,000 - 450 | 17,550.00 | |
| Purchase | 2,00,000 - 5,000 | 1,95,000.00 | |
| Freight | | 2,500.00 | |
| Rent | | 15,000.00 | |
| Capital | | | 5,00,000.00 |
| Supplier | 2,36,000 - 1,00,000 - 5,900 - 1,000 | | 1,29,100.00 |
| Output CGST | 7,200 - 900 + 360 | | 6,660.00 |
| Output SGST | 7,200 - 900 + 360 | | 6,660.00 |
| Output IGST | | | 617.28 |
| Sales | 80,000 + 12,345.60 - 10,000 + 4,000 | | 86,345.60 |
| Discount received | | | 1,000.00 |
| Round-off | | | 0.12 |
| **Total** | | **7,30,383.00** | **7,30,383.00** |

## Profit and loss, with closing stock given as 1,25,000

- Gross profit: 86,345.60 + 1,25,000 - 1,95,000 - 2,500 = **13,845.60**
- Net result: 13,845.60 - 15,000 + 1,000 + 0.12 = **loss of 154.28**

## Balance sheet

- Assets: bank 4,30,000 + cash 7,220 + customers 45,563 + stock 1,25,000 = **6,07,783.00**
- Liabilities: capital 5,00,000 + supplier 1,29,100 - net GST credit 21,162.72 - loss 154.28 = **6,07,783.00**

Net GST credit is input tax 35,100 less output tax 13,937.28. It is shown as a negative figure under Duties & Taxes.

## Outstanding

| Party | Bill | Pending | Due |
| ----- | ---- | ------: | --- |
| Customer (30 days) | S/26-27/0001 | 32,600.00 receivable | 5 May 2026 |
| Customer KA (15 days) | S/26-27/0002 | 12,963.00 receivable | 23 April 2026 |
| Supplier (45 days) | SUP/101 | 1,29,100.00 payable | 18 May 2026 |

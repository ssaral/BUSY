# Domain glossary

Indian accounting, tax and distribution terms used in this codebase. Use these exact names in code (in camelCase or PascalCase), so the code reads like the accountant talks. Where Tally uses a term, we use the same one.

## Accounting

| Term                                          | Meaning                                                                                                                                                                 |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Voucher**                                   | Any recorded transaction (an invoice, a receipt, a journal). Has a type, number, date and lines.                                                                        |
| **Voucher type**                              | Sales, Purchase, Receipt, Payment, Journal, Contra, Credit Note, Debit Note, plus non-accounting types (orders, delivery/receipt notes, stock journal, physical stock). |
| **Ledger**                                    | An account: a party, a bank, cash, sales, an expense, a tax account.                                                                                                    |
| **Group**                                     | A category of ledgers (Sundry Debtors, Bank Accounts, Duties & Taxes). Groups form a tree. Each has a nature: Assets, Liabilities, Income or Expenses.                  |
| **Dr / Cr**                                   | Debit and credit. Every voucher's debits equal its credits.                                                                                                             |
| **Contra**                                    | A transfer between cash and bank accounts (cash deposit, withdrawal, bank to bank).                                                                                     |
| **Credit Note**                               | Issued to a customer for a sales return or reduced price (reduces sales).                                                                                               |
| **Debit Note**                                | Issued to a supplier for a purchase return or price difference (reduces purchases).                                                                                     |
| **Sundry Debtors / Creditors**                | Customers who owe us / suppliers we owe.                                                                                                                                |
| **Party**                                     | A customer or supplier ledger.                                                                                                                                          |
| **Bill-wise details**                         | Tracking each invoice separately so receipts are matched to specific bills.                                                                                             |
| **New Ref / Agst Ref / Advance / On Account** | Bill allocation types: create a new bill; settle against an existing bill; advance payment; unallocated amount.                                                         |
| **Outstanding**                               | Unpaid bills of a party. **Ageing** groups them by how overdue they are.                                                                                                |
| **Round-off**                                 | Difference from rounding an invoice total to the nearest rupee, posted to a round-off ledger.                                                                           |
| **Financial year (FY)**                       | 1 April to 31 March, labelled `2026-27`.                                                                                                                                |
| **Books beginning date**                      | Date from which a company's records start in the system (opening balances are as of this date).                                                                         |
| **Day book**                                  | List of all vouchers for a date range.                                                                                                                                  |
| **Trial balance, P&L, balance sheet**         | Standard financial statements.                                                                                                                                          |
| **Provisional**                               | A voucher created offline that the server has not yet accepted (our term).                                                                                              |
| **Posted**                                    | A voucher accepted into the books; immutable from then on.                                                                                                              |

## Inventory and distribution

| Term                                               | Meaning                                                                                                      |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| **Godown**                                         | A warehouse or storage location. Distributors usually have several.                                          |
| **Stock item**                                     | A product the business buys and sells.                                                                       |
| **Stock group / category**                         | Ways to classify items (by brand, by product type).                                                          |
| **Unit of measure (UOM)**                          | Pcs, Kg, Box. **Compound unit**: Box of 12 Pcs. **UQC**: the GST unit code.                                  |
| **Batch**                                          | A lot of an item with a batch number, manufacturing date and expiry date. Essential in pharma and FMCG.      |
| **Stock journal**                                  | Moves stock between godowns or adjusts it, without a sale or purchase.                                       |
| **Physical stock**                                 | Records an actual count; the system adjusts book stock to match.                                             |
| **Delivery note / receipt note**                   | Goods sent or received before the invoice.                                                                   |
| **Sales order / purchase order**                   | A commitment to sell or buy; does not affect stock or accounts until converted.                              |
| **Price level**                                    | A named price list (Wholesale, Retail, Distributor). Parties can have a default price level.                 |
| **MRP**                                            | Maximum retail price printed on the pack.                                                                    |
| **Scheme**                                         | A trade promotion (buy 10 get 1 free, slab discounts).                                                       |
| **Stockist / distributor / wholesaler / retailer** | The chain from manufacturer to shop. Our users are usually distributors or wholesalers selling to retailers. |
| **Beat / route**                                   | A set of shops a salesperson visits on a given day.                                                          |
| **Collection**                                     | A payment collected from a shop by a salesperson.                                                            |
| **Valuation**                                      | Putting a value on stock: weighted average or FIFO.                                                          |

## GST and compliance

| Term                      | Meaning                                                                                                                            |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| **GSTIN**                 | 15-character GST registration number. First 2 digits are the state code; includes the PAN; last character is a checksum.           |
| **HSN / SAC**             | Classification codes for goods (HSN) and services (SAC); printed on invoices and reported in returns.                              |
| **CGST + SGST / UTGST**   | Central and state (or union territory) tax, charged together on intra-state supplies.                                              |
| **IGST**                  | Integrated tax, charged on inter-state supplies.                                                                                   |
| **Cess**                  | Additional tax on some goods.                                                                                                      |
| **Place of supply**       | Decides whether a supply is intra-state or inter-state.                                                                            |
| **Reverse charge (RCM)**  | The buyer pays the tax instead of the seller, for specified supplies.                                                              |
| **Composition dealer**    | A small taxpayer under a simplified scheme; cannot charge GST on invoices.                                                         |
| **Registration type**     | Regular, composition, unregistered, consumer, SEZ, and others.                                                                     |
| **E-invoice / IRN / IRP** | Invoices reported to the government's Invoice Registration Portal, which returns an Invoice Reference Number and a signed QR code. |
| **E-way bill (EWB)**      | Document required to move goods above a value threshold. Part A has invoice details; Part B has the vehicle.                       |
| **GSTR-1**                | Monthly or quarterly return of outward supplies.                                                                                   |
| **GSTR-3B**               | Monthly summary return with tax payment.                                                                                           |
| **GSTR-2B**               | Auto-drafted statement of inward supplies (from suppliers' GSTR-1), used to claim input tax credit.                                |
| **ITC**                   | Input tax credit: GST paid on purchases, set off against GST collected.                                                            |
| **GSP / ASP**             | GST Suvidha Provider / Application Service Provider: licensed intermediaries for government GST APIs.                              |
| **TDS / TCS**             | Tax deducted / collected at source.                                                                                                |
| **MCA audit trail**       | Requirement that companies' accounting software records every change in an edit log that cannot be disabled.                       |
| **DPDP Act**              | India's Digital Personal Data Protection Act.                                                                                      |

## Integrations

| Term                | Meaning                                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| **TallyPrime**      | The dominant Indian accounting software. Exposes XML over HTTP (default port 9000).                                                         |
| **Tally GUID**      | Tally's unique ID for each object; we store it to avoid duplicates on re-import.                                                            |
| **TDL**             | Tally Definition Language, Tally's customization language. We do not depend on it.                                                          |
| **BUSY**            | Another popular Indian accounting product (BUSY Infotech, owned by IndiaMART). Supports XML data export/import of masters and transactions. |
| **Material centre** | BUSY's term for a godown/location.                                                                                                          |

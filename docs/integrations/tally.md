# TallyPrime integration notes

Status: **based on public documentation only**. Update this file from real sample exports in S3.03. When the samples disagree with this file, the samples win; fix this file and record the lesson at the bottom.

## How Tally exposes data

- TallyPrime can act as an HTTP server that accepts and returns XML. It is enabled in TallyPrime's settings (Help > Settings > Advanced Configuration, or the Connectivity settings, depending on version); the default port is **9000**. At least one company must be open in Tally.
- External programs `POST` an XML envelope to `http://<host>:9000`. Tally can also import XML files placed in its import directory, and users can export reports and data to XML from the UI.
- Tally runs on the customer's Windows PC, usually not reachable from the internet. That is why our cloud never talks to Tally directly; the desktop app on the same PC does (Stage 7).
- Source: TallyPrime developer reference at help.tallysolutions.com (XML integration, XML message formats, TallyPrime as server). Checked 2026-12-11.

## Message envelope

Every request and response is an `ENVELOPE` with a `HEADER` and a `BODY`.

Request header fields:

| Field          | Meaning                                                            |
| -------------- | ------------------------------------------------------------------ |
| `VERSION`      | Message format version (1)                                         |
| `TALLYREQUEST` | `Import`, `Export` or `Execute` (older examples use `Import Data`) |
| `TYPE`         | For exports: `Data`, `Collection`, `Object` or `Function`          |
| `ID`           | Name of the report, collection, object or function                 |

Body: a `DESC` section with `STATICVARIABLES` (for example `SVCURRENTCOMPANY`, `SVFROMDATE`, `SVTODATE`), optional inline TDL, and a `DATA` section with the payload. Responses carry a `STATUS` (1 success, 0 failure) and, on failure, a list of error codes and descriptions.

### Example: import vouchers (shape only; verify against samples)

```xml
<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Import Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>Vouchers</REPORTNAME>
        <STATICVARIABLES><SVCURRENTCOMPANY>Sample Distributor</SVCURRENTCOMPANY></STATICVARIABLES>
      </REQUESTDESC>
      <REQUESTDATA>
        <TALLYMESSAGE>
          <VOUCHER VCHTYPE="Sales" ACTION="Create">
            <DATE>20261211</DATE>
            <VOUCHERNUMBER>D1/26-27/0001</VOUCHERNUMBER>
            <PARTYLEDGERNAME>Sharma Traders</PARTYLEDGERNAME>
            <!-- ledger entries, inventory entries, bill and batch allocations -->
          </VOUCHER>
        </TALLYMESSAGE>
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>
```

Masters are imported the same way with `REPORTNAME` `All Masters`.

## Things to verify from real samples (S3.03)

These are commonly reported by integrators but **not yet verified by us**:

- [ ] **Dates** are `YYYYMMDD` strings.
- [ ] **Sign convention:** in voucher ledger entries, debit amounts appear as negative numbers with `ISDEEMEDPOSITIVE` = `Yes`, credits as positive with `ISDEEMEDPOSITIVE` = `No`. Our engine uses side + positive amount; convert only here.
- [ ] **List tags** end in `.LIST`: for example `ALLLEDGERENTRIES.LIST`, `LEDGERENTRIES.LIST`, `ALLINVENTORYENTRIES.LIST`, `INVENTORYENTRIES.LIST`, `BATCHALLOCATIONS.LIST`, `BILLALLOCATIONS.LIST`. Which ones appear depends on voucher type and "invoice mode" versus "voucher mode".
- [ ] **Quantities and rates** are text with units, like `10 Pcs` and `125.00/Pcs`; parse with the unit.
- [ ] **Amounts** are decimal strings; parse with `parseRupees`-style exact parsing, never `parseFloat`.
- [ ] **Identifiers:** `GUID`, `REMOTEID`, `MASTERID`, `ALTERID` and which is stable across exports and alterations.
- [ ] **Encoding:** whether exports are UTF-8 or UTF-16, and how special characters (`&`, Hindi text) are escaped.
- [ ] **GST details** on ledgers (GSTIN, registration type, state) and on vouchers (place of supply, tax ledgers, HSN).
- [ ] **Predefined groups:** exact names of Tally's 28 predefined groups (15 primary, 13 sub-groups) for S1.05 mapping.
- [ ] **Error responses** for invalid imports (duplicate voucher numbers, unknown ledgers).
- [ ] **Cancelled and optional vouchers:** how they are flagged.

## What our importer assumes (not yet checked against real files)

Everything here comes from public documentation and general knowledge of the format. S3.03 must confirm it.

- Built-in groups are matched by name. Everything else is matched by `GUID`, then by name when there is none.
- Custom voucher types are resolved through their `PARENT`.
- Tally's ledger amounts always win. If our GST or rounding comes out differently, the import says so (`TAX_DIFFERS_FROM_TALLY`) and keeps Tally's figures.
- A voucher that does not balance or names an unknown ledger is left out and reported. Unusual but harmless ones, such as cash in a journal, come in with a warning.
- Input or output tax is told apart by the ledger's name ("Input CGST"). Without the word "input" it is treated as output.
- A ledger with a bad GSTIN is still imported, so its balance is not lost, with a warning.

**Not supported yet:** items measured in compound units ("2 Box 5 Pcs"), foreign currency, payroll, manufacturing journals, rejections in and out, cost centres, and an opening balance on Tally's own `Profit & Loss A/c`. Each is reported when found.

## How to collect samples (owner)

See `fixtures/README.md`. In short: in TallyPrime, export masters and day book vouchers to XML for a period, and export the trial balance, stock summary and outstanding reports for the same period. Anonymize before committing.

## Lessons

Record every surprise here: what we expected, what Tally actually does, and the test that now covers it.

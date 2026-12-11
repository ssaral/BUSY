# Test fixtures

Sample data used by tests: Tally and BUSY exports, expected parsed results, and expected reports.

## The one rule

**Only anonymized data is committed.** This repository may be public. Real customer exports go in `fixtures/private/`, which is git-ignored, and are anonymized before anything is copied out of it.

## Anonymizing an export

Keep the structure and the numbers; replace anything that identifies a person or business:

| Replace                             | With                                                                             |
| ----------------------------------- | -------------------------------------------------------------------------------- |
| Company, party and person names     | Made-up names (`Sharma Traders` becomes `Party 0042`, or a consistent fake name) |
| GSTINs and PANs                     | Fake values with a valid format and checksum for a test state code               |
| Phone numbers, emails, addresses    | Fake values                                                                      |
| Bank account numbers, IFSC          | Fake values                                                                      |
| Narrations that mention real people | Generic text                                                                     |

Keep amounts, dates, quantities, voucher structure, item names (unless they reveal the business), GST rates and HSN codes. Use the same replacement for the same original everywhere so references still match. An anonymizer script belongs in `packages/integrations` (Stage 3).

## Collecting Tally samples (owner, S0.12 and S3.02)

From TallyPrime, for one company and a period of a few months:

1. Export **masters** (all masters) to XML.
2. Export the **day book** for the period (all vouchers) to XML.
3. Export these **reports** for the same period, as XML and as Excel: trial balance, stock summary, godown-wise stock summary, bills receivable and bills payable (outstanding).
4. Note the TallyPrime version (for example 7.1).

Put the raw files in `fixtures/private/tally/<company>/`, anonymize, then commit the anonymized copies to `fixtures/tally/<company>/` with a short `README.md` saying the Tally version and period.

## Collecting BUSY samples (owner, S10.01)

From BUSY: Administration > Data Export Import > Data Export/Import XML. Export masters and transactions with all fields selected, plus the trial balance and stock summary reports for the same period. Note the BUSY version. Same folders pattern under `busy/`.

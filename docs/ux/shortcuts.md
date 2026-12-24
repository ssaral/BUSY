# Keyboard shortcuts

Data entry never needs the mouse. The voucher keys follow Tally, so operators keep their habits.

Defined in: `apps/web/src/documents.ts` (vouchers), `apps/web/src/app.tsx` (everywhere),
`packages/ui/src/entry-form.tsx` (forms), `packages/ui/src/lookup.tsx` (choosing from a list).
Change this page when you change one of them.

## Vouchers

| Key | Opens |
|---|---|
| F4 | Contra |
| F5 | Payment |
| F6 | Receipt |
| F7 | Journal |
| F8 | Sales |
| F9 | Purchase |
| Alt+F6 | Credit Note |
| Alt+F5 | Debit Note |
| Ctrl+F8 | Sales Order |
| Ctrl+F9 | Purchase Order |
| Alt+F8 | Delivery Note |
| Alt+F9 | Receipt Note |
| Alt+F7 | Stock Journal |
| Ctrl+F7 | Physical Stock |

## Everywhere

| Key | Does |
|---|---|
| F2 | Changes the period |
| Alt+G | Go to any screen by typing its name |
| Alt+B | Day Book |
| Escape | Goes back, or closes the dialog. Asks first if something typed is not saved |

## In a form

| Key | Does |
|---|---|
| Enter | Next field; after the last field, saves |
| Shift+Enter | Previous field |
| Ctrl+A or Ctrl+Enter | Saves from anywhere |
| Down, Up | Moves through a list while choosing |
| Alt+C | Creates a missing ledger or item with the name just typed |
| Alt+O | Brings in pending orders or notes of the party |
| Alt+T | Charges and GST details of an invoice |

Dates may be typed short: `11` is the 11th of this month, `11-6` the 11th of June.

## Lists, reports and vouchers

| Key | Does |
|---|---|
| Down, Up, Page Down, Page Up, Home, End | Moves through the rows |
| Enter | Opens the row: a report leads to a ledger, and a ledger to a voucher. On a voucher, alters it |
| Alt+E | Excel |
| Alt+P | PDF |
| Alt+C | Creates a record, on a list of masters |
| Alt+A | Alters the voucher |
| Alt+X | Cancels the voucher, with a reason |

## Different from Tally

- Ctrl+A saves the form instead of selecting text, as in Tally. Entering a field already selects its text.
- F1, F3, F10, F11 and F12 are left to the browser and the operating system.
- F5 is Payment, so it does not reload the page. Use Ctrl+R to reload.

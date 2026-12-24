# @distro/ui

Shared React components, made for the keyboard first. No accounting logic lives here.

| File | What is in it |
|---|---|
| `shortcuts.tsx` | One listener for the whole app. The innermost dialog gets a key first |
| `entry-form.tsx` | Enter moves on, Shift+Enter goes back, Ctrl+A saves |
| `fields.tsx` | Amounts with Indian grouping, quantities, rates, short dates, text, choices |
| `lookup.tsx` | Finding a ledger or item by part of its name or alias, and creating a missing one |
| `overlay.tsx` | Dialogs, notices and menus |
| `styles.css` | Colours, spacing and the look of the parts above, light and dark |

Fields give and take exact whole numbers (paise, thousandths), never decimals.

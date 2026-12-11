---
paths:
  - "apps/web/**"
  - "apps/desktop/**"
  - "apps/mobile/**"
  - "packages/ui/**"
---

# Rules for the apps and UI

- Keyboard first. Every action in the office app must be possible without a mouse. Follow the shortcut map in `docs/ux/shortcuts.md`; add new shortcuts there first.
- Speed is a feature: voucher entry must respond instantly. No spinners while typing; compute GST and totals locally with `@distro/core`.
- Never compute tax, totals, stock or balances in UI code. Call `@distro/core`.
- Show money with Indian grouping (`formatRupees`); accept input through `parseRupees`. Dates display as DD-MM-YYYY.
- Show record state clearly: provisional (not yet synced), posted, rejected (needs attention), cancelled.
- Permissions are enforced by the API; the UI only hides what a role cannot use.
- Design for the real hardware: low-end Windows PCs in offices, low-end Android phones in the field, slow networks.
- Plain English labels, with Indian accounting terms where users expect them (Dr/Cr, Godown, Party).

# Stage 8: Field sales mobile app

**Goal:** an Android-first app that lets a salesperson see parties, prices and godown stock, book orders and collect payments in shops with poor signal, and gives the owner a quick view of sales and outstanding. This, with Stages 6 and 7, reaches **Milestone M3, offline and field**.

**Read first:** `docs/decisions/0005-offline-first-sync.md`, `docs/DOMAIN.md` (beat, route, collection), Stage 6 docs.

## Checklist

- [ ] **S8.01** ADR: Expo version, local database, navigation, minimum Android version
- [ ] **S8.02** Login and device registration; role-limited data (salespeople see only their parties or beat if configured)
- [ ] **S8.03** Offline catalogue: items with images, price level for the selected party, available stock by godown with a "last synced" time
- [ ] **S8.04** Party view: contact, outstanding bills with ageing, last orders, credit limit warning
- [ ] **S8.05** Order booking offline: add items, quantities, schemes/discounts allowed by role; submit to outbox; office sees it in pending orders and converts to invoice (Stage 2 order conversion)
- [ ] **S8.06** Payment collection: cash, UPI, cheque; creates a provisional receipt; shareable receipt PDF (WhatsApp share sheet)
- [ ] **S8.07** Owner view: today's sales, collections, top outstanding, low stock
- [ ] **S8.08** Beats and routes: assign parties to beats, salesperson's day plan, visit check-in (location only with consent; see DPDP notes in Stage 11)
- [ ] **S8.09** Performance and data use: smooth on a low-end Android phone; daily mobile data use measured and kept small
- [ ] **S8.10** (human) Field pilot: two salespeople use the app for a week; office converts their orders

## Exit criteria

- S8.10 done; no lost orders; office reports the app saved retyping time.

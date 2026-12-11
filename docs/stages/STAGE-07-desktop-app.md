# Stage 7: Desktop app and live Tally bridge

**Goal:** a Windows desktop app that runs the office UI against a local database, keeps working offline, syncs with the cloud, and talks directly to TallyPrime on the same PC.

**Read first:** `docs/decisions/0008-tally-busy-integration.md`, `docs/integrations/tally.md`, Stage 6 docs.

## Checklist

- [ ] **S7.01** ADR: Tauri version and local database plugin; how the web UI talks to the local store versus the API (one data-access interface, two implementations)
- [ ] **S7.02** Tauri shell wrapping `apps/web`; Windows installer; auto-update; code signing certificate (human: purchase)
- [ ] **S7.03** Local SQLite schema for the synced subset; migrations that run on app update
- [ ] **S7.04** Offline mode: all voucher entry and reports work with no internet; clear indicator of online/offline and pending-sync count
- [ ] **S7.05** Sync integration using `@distro/sync`; background sync with retry and backoff
- [ ] **S7.06** Local encrypted backup to a folder the user chooses (USB drive or similar), and restore
- [ ] **S7.07** Live Tally bridge: detect TallyPrime on `localhost:9000`, list its companies, map one to ours, push our vouchers to Tally and/or pull Tally's into ours on a schedule or on demand, using `@distro/integrations`; show a sync log
- [ ] **S7.08** (human) Test on real low-end Windows PCs typical of distributor offices (4 GB RAM, Windows 10/11)
- [ ] **S7.09** (human) Offline pilot: one distributor's office runs on the desktop app for a week including at least one internet outage

## Exit criteria

- 48-hour offline test with two desktop installs passes with books matching the server.
- Live Tally bridge keeps a test company in Tally matching ours for a week.

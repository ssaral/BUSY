# 0015: Managed PostgreSQL in India

- **Status:** Proposed (the owner must approve the cost and create the accounts)
- **Date:** 2026-12-24
- **Stage / task:** S4.12

## Context

The books of Indian businesses must be safe, recoverable and kept in India. The team is small and should not run database servers by hand.

## Decision

- **Managed PostgreSQL 17** in an Indian region (for example AWS `ap-south-1` Mumbai or `ap-south-2` Hyderabad), with storage encryption, no public address, and a standby in a second zone before real customers.
- **Daily snapshots kept 35 days, plus point-in-time recovery.** A weekly encrypted dump goes to a separate account in the second Indian region, so one stolen account cannot destroy both.
- **The API runs as a small container** behind a load balancer that handles HTTPS. The web app is static files on the same domain.
- Migrations run as the owner role from the release process. The API only ever gets the restricted login.

## Alternatives considered

- **PostgreSQL on our own virtual machine:** cheaper, but backups, patches and failover become our job.
- **A provider without an Indian region:** ruled out by where the data must live.

## Consequences

- A monthly cost starts with the first server.
- How long books must be kept, and where backups may live, is `NEEDS CA REVIEW` in `docs/compliance/gst.md`.
- The restore drill in `docs/runbooks/restore.md` must be done once before the pilot, then every quarter.

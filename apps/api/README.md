# @distro/api

The cloud API (Fastify and Zod, ADR 0012). It signs users in, checks what they may do, lets `@distro/core` decide, and stores the result in one transaction.

- `app.ts`: every route, with the permission it needs
- `permissions.ts`: what each role may do; the apps use the same table to hide things
- `schemas.ts`: the shape of every request; unknown fields are refused
- `posting.ts`, `reports.ts`, `masters-service.ts`, `tally-service.ts`: gather data, call the engine, save
- `client.ts`: the typed client, and the only thing apps import from here
- `testing.ts`: the whole API inside a test, with no network

An invoice is sent as items only. The server works out GST and postings, so a client cannot send wrong ones.

To run it, see `docs/runbooks/database.md`.

# Database setup

The names inside the database are **random on purpose**, because this is a staging build. They all live in `packages/db/src/names.ts`.

## Development

1. `cp .env.example .env` and fill in the passwords.
2. `docker compose up -d`
3. `node --env-file=.env packages/db/src/cli.ts migrate`
4. `node --env-file=.env packages/db/src/cli.ts create-login`

`reset` deletes everything and migrates again. It only works on a database on the same machine.

`verify` checks that the stored books are complete and balanced. Use it after a restore (`docs/runbooks/restore.md`).

To start the API: `node --env-file=.env apps/api/src/main.ts`. To start the web app beside it: `pnpm --filter @distro/web dev`, then open http://localhost:5173 and create an account. If someone forgets their password: `node --env-file=.env apps/api/src/reset-password.ts their@email`.

## Moving to real names

Change `names.ts` before the first migration on the new server, along with the names in `docker-compose.yml` and `.env.example`. Tests use the same file, so `pnpm check` tells you if something was missed. A database that already exists must be renamed with a new migration instead.

## Tests

`pnpm test` runs PostgreSQL inside the test process (PGlite), with nothing to install. CI runs the same tests on a normal PostgreSQL server through `TEST_DATABASE_URL`.

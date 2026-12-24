# Restoring the database

Practise this before the pilot and every quarter. A backup that has never been restored is only a hope.

**Goals:** lose at most 5 minutes of work, and be running again within 2 hours.

## Drill

1. **Pick a moment** about an hour ago. Note the time, and the newest voucher of one test company before it.
2. **Restore to a new server.** Use the provider's point-in-time recovery, or for a dump file:
   ```bash
   createdb restored
   pg_restore --no-owner --exit-on-error --dbname "$RESTORED_OWNER_URL" backup.dump
   ```
   Create the application login first (`create-login` in `docs/runbooks/database.md`), because roles are not part of a dump. Never restore over the live database.
3. **Check it** as the owner:
   ```bash
   OWNER_DATABASE_URL="$RESTORED_OWNER_URL" node packages/db/src/cli.ts verify
   ```
   It confirms that all migrations ran, that every posted voucher balances, and that every document's versions are complete.
4. **Compare.** Point a private copy of the API at it, open the test company, and check the trial balance and the newest voucher.
5. **Record it below**, then delete the restored server.

## In a real incident

1. Stop the API, so nothing more is written. Keep the damaged database; do not delete it.
2. Restore to just before the damage, and run steps 3 and 4.
3. Point the API at the restored database and start it.
4. Tell customers which period to check, using the audit trail of the damaged database.

## Drills done

| Date | Who | Backup used | Time taken | Result |
| --- | --- | --- | --- | --- |
| | | | | Not done yet: needs a server |

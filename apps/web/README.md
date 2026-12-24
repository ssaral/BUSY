# @distro/web

The office app, used in a browser. `apps/desktop` will wrap the same screens for offline use. Everything can be done from the keyboard; the keys are in [docs/ux/shortcuts.md](../../docs/ux/shortcuts.md). Why these libraries: ADR 0013.

```bash
pnpm --filter @distro/web dev      # on your own computer, with the API running (see apps/api/README.md)
pnpm --filter @distro/web test     # the whole app against the real API and a database, in one process
pnpm --filter @distro/web build    # static files in dist/
```

| Part | What is in it |
|---|---|
| `src/app.tsx` | Sign-in, choosing a company, the top bar, and every address |
| `src/workspace.tsx` | What every screen shares: the open company, its masters, the period, what the user may do |
| `src/entry/` | Voucher entry. `*-draft.ts` is plain logic that turns what was typed into a document |
| `src/masters/` | Creating and altering ledgers, items and the rest |
| `src/screens/` | The other screens |
| `src/report-tables.ts` | Each report as a table, which is what the screen, Excel and PDF all show |
| `src/pdf.ts`, `src/output.ts` | PDF and Excel files, made in the browser |

- The app holds no rules of its own. It asks `@distro/core` for tax, totals and checks while typing, and the API works everything out again when saving.
- What a role may do comes from the API's own table, so a screen is hidden exactly when the API would refuse it.
- PDFs use the built-in fonts, which have no Indian scripts and no rupee sign. Such letters print as `?`, and amounts as "Rs.".
- The built page only runs scripts from its own address (Content-Security-Policy in `vite.config.ts`). The web server must add `frame-ancestors 'none'`, which a page cannot set for itself, and send every unknown address to `index.html`.

# Build session, 24 to 25 December 2026

Notes for the owner's review. The scope was Stages 1 to 5, up to the web app. Desktop and mobile come later.

## Read this first

- **Try it:** `pnpm demo` on your own computer, then open http://localhost:5173 (the README has the sign-in).
- **Do not keep real books in it yet.** No chartered accountant has checked the tax and accounting rules, and the Tally translator has only seen files I made up.
- **Started past the plan's gates, as you asked.** Stage 1 normally ends with a CA review and Stage 3 needs real Tally exports. Both are still open, and no (human) item has been ticked.
- **Nothing was hosted on the server.** Tests ran inside their own process. The code is pushed to the public repository.
- Each task is its own merge on `main`: `git log --first-parent --oneline`.

## What was built

| Stage | State |
| ----- | ----- |
| 1 Accounting engine | Built. Waits for the CA review |
| 2 Stock engine | Built. Waits for the CA review |
| 3 Tally | Built. Waits for real exports and an import into a real Tally |
| 4 Database and API | Built, except hosting (S4.12): needs your approval and a server |
| 5 Web app | Built. Waits for a real accountant's session (S5.12) and a pilot (S5.13) |

## What needs your eye

| Topic | What I chose | Why it needs you |
| ----- | ------------ | ---------------- |
| Tax rounding (GST-TAX-03) | Tax is worked out per line to the paisa, and only the invoice total is rounded to a rupee | CA to confirm |
| Reverse charge and composition (GST-TAX-04) | No tax is added; a composition supplier issues a bill of supply | CA to confirm |
| Invoice contents (GST-INV-02, 04, 05) | Read from the GST Council's rules as they stood on 1 June 2021 | Later changes are not checked. CA to confirm |
| Mixed taxable and exempt goods | One tax invoice, also to a registered buyer | CA to confirm |
| State and UTGST list, unit codes | From general knowledge, marked `UNVERIFIED` | Compare with the GST portal |
| Average cost | A moving average, worked out at each movement | Tally may show slightly different stock values |
| Goods that belong to others | A godown marked "Holds others' stock" is counted but has no value in the accounts | CA to confirm |
| Journals | Refuse cash and bank ledgers, as Tally does by default | Say if your users need them |
| Input and output tax ledgers | Told apart by their names on Tally import | Unusual names need a look after import |
| Sign-in | Email and password, invitation links passed on by hand | OTP, email and "forgot password" need a paid service. Until then an administrator runs `reset-password.ts` |
| Hosting (ADR 0015) | Proposed: managed PostgreSQL in India, daily backups with point-in-time recovery | Your approval, then the restore drill |
| Public repository and license | The code is public and has no license yet | Confirm both (S0.09) |
| Database names | Random on purpose, all in `packages/db/src/names.ts` | Change them before the first real migration |

## Not done, or done only in part

| Item | State | What it needs |
| ---- | ----- | ------------- |
| Real Tally files | Import and export proven only on made-up files | S3.02: anonymized exports |
| Some Tally features | Compound units, foreign currency, payroll, manufacturing, rejections and cost centres are reported, not imported | Say which your pilot uses |
| Indian scripts in PDFs | Print as `?`; amounts show "Rs." | A font with a free license |
| Browsers | Tried only in headless Chrome | Firefox, Safari, a real printer |
| Docker setup | `docker-compose.yml` was not run here. The same schema runs on PostgreSQL 17 in CI | Run it once on your machine |
| One task per branch | S1.08 with S1.09, and most of Stages 4 and 5, shared branches because the parts depend on each other | Nothing |

## How it was checked

- `pnpm check` before every commit and after every merge, and again on GitHub, where the database tests also run on PostgreSQL 17.
- Reports on 100,000 vouchers take under two seconds in CI.
- The built web app was driven by keyboard in a headless browser: an invoice entered, saved and downloaded as PDF, a report as Excel, and the main screens opened.
- Two separate reviews read the finished code, one for accounting and one for security. Each found 12 problems. All 12 accounting problems are fixed; see below for security.

## What the two reviews found

**Accounting, all fixed.** The ones that mattered most:

- One receipt settling several bills was counted against only the first, so receivables were too high.
- An invoice made from a receipt note was refused, and price differences would not have reached the stock value.
- Altering a receipt or an invoice could lose its bills or its delivery details.
- A typed discount was replaced by the price list when another field changed.
- The credit limit was ignored for customers not tracked bill by bill.
- Changing a unit's conversion would have changed past stock. It is now refused once used.

**Security, 12 found.** No way was found for one organisation to see another's data. Fixed:

- An old invitation could let a removed person back in. Invitations now end when the person changes, and can be withdrawn.
- Guessing passwords many at a time got around the five-try lock, and the lock showed which emails have accounts.
- One absurdly large voucher made every report fail. Vouchers now stop at Rs 1,000 crore.
- Two people acting at the same moment could remove the last owner, import a file twice, bill a note twice or loop two groups (ADR 0016). Without the new locks, GitHub's PostgreSQL showed the first two happening; with them, all four tests pass.
- An operator could post a journal disguised as a payment.
- Changes to people were recorded but not shown. The audit trail now has them.
- Large Tally files and long FIFO histories took far too long. 16,000 ledgers and 16,000 items now read in under two seconds.

**Security, still open:**

| Item | Why it matters | Suggested fix |
| ---- | -------------- | ------------- |
| Imports and reports run in the server's only thread | A very large one still makes others wait | Worker threads, before the pilot |
| Sign-up says when an email is already registered | Reveals who has an account, only where sign-up is on | Keep sign-up off (`ALLOW_SIGNUP`), or confirm by email |
| An operator can still post an unusual sales or purchase entry through the API | Not possible on screen, and it is on record | Decide which entries operators may make |

## Your next steps

1. Run `pnpm demo` and enter a few vouchers.
2. Find the CA reviewer (S0.11) and give them `docs/compliance/gst.md`.
3. Get anonymized Tally exports (S0.12).
4. Protect `main` on GitHub (S0.08), confirm the license (S0.09), choose the product name (S0.10).
5. Read ADR 0015 and approve or change the hosting plan.

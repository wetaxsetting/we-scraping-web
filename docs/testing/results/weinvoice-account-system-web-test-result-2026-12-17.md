# WeInvoice Account Screens (UI Spec v1.4 A1–A7, B1–B3, G5, G12) — Web Test Result

**Date:** 2026-12-17
**Type:** TEST RESULT
**Status:** PASS
**Repository:** wecms-web
**Related Record:** [weinvoice-account-system-2026-12-17.md](../../features/weinvoice/weinvoice-account-system-2026-12-17.md)

## Environment

LOCAL (Windows, Node, jsdom for Vitest; `npm run dev` without a backend for the visual check).

## Code / Build Under Test

Branch: `scraping-data` · Commit: NOT COMMITTED (working tree)

## Automated Tests

| Test / Command | Result | Evidence |
|---|---|---|
| `npx vitest run` | PASS | 51 files, 389 tests, 389 passed |
| `lib/weinvoice/accounts.test.ts` — password rule, masking, sign-up / verify / find ID / reset / invite / change-password contracts | PASS | 12/12 |
| `components/auth/AccountDialogs.test.tsx` — idle popup (hidden when active, shown after 60 min, wrong / right password, other tab keeps it away), change-password dialog | PASS | 6/6 |
| `lib/api/weinvoice/subaccounts.api.test.ts` — `/sub-accounts/*` calls, store update, refusal keeps store, `can()` | PASS | 7/7 |
| `components/invoices/InvoiceListPage.downloadBar.test.tsx` — G12 breakdown | PASS | 6/6 |
| `npx tsc --noEmit` | PASS | 0 errors outside stale `.next/types` |
| `npx eslint <touched files>` | PASS | 0 problems |

## UI Verification

`/login` (forgot links), `/signup` (step 1 form + rules), `/reset-password`, `/invite?t=abc` rendered in the browser.
Invite shows the network-error state because no API ran locally.

## Existing Failures

`eslint .`: 7 errors in files this change does not touch (listed in the record).

## New Failures

None.

## Not Tested

End-to-end against the backend (needs V8 + SMTP on SIT): real e-mail code, reset, invitation accept, sub-account
permissions as a signed-in sub.

## Final Result

PASS

## Recommendation

READY FOR MANUAL COMMIT (deploy after the backend DB scripts).

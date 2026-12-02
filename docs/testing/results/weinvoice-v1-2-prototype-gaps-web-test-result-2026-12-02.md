# WeInvoice — v1.2 Prototype Gaps Fix — Web Test Result

**Date:** 2026-12-02
**Type:** TEST RESULT
**Status:** PASS
**Repository:** we-scraping-web
**Related Record:** [UI Spec v1.2 Gaps Found Against the Prototype — Fix (Web)](../../bugs/weinvoice-v1-2-prototype-gaps-fix-2026-12-02.md)

## Scope

F1, F2, F3, F4, F7, D1, D2, D4, J3, J4, J5 on the web side.

## Environment

LOCAL (developer laptop), Node + Vitest (jsdom). No backend, no browser.

## Code / Build Under Test

Branch: `scraping-data` · Commit: NOT COMMITTED.

## Automated Tests

| Test / Command | Result | Evidence |
|---|---|---|
| `npx vitest run` | PASS | 42 files, 330 tests, 0 failed |
| `npx tsc --noEmit` | PASS (source) | 0 errors in source; 44 errors only in stale generated `.next/types/validator.ts` |
| `npx eslint <changed files>` | PASS | no findings |

## Regression Tests

Did a regression test cover the original defect? **YES**

- F1 / F3 / F4 / F7: `ledger.api.test.ts` — 7 new tests failed with the HEAD `ledger.ts` swapped in, pass now.
- F2 / F4: `CatalogPages.test.tsx` — 2 new tests failed with the HEAD `ItemsPage.tsx` + `ledger.ts`, pass now.
- D1 / D2 / D4: `ItemsCell.taxRecon.test.tsx` (8), `invoices.taxRecon.api.test.ts` (5) — new fields / test ids, fail by
  construction on the old code (not executed against it).
- J3–J5: `JournalPage.vatRecon.test.tsx` (3), `journal.api.test.ts` new describe — same.
- `InvoiceScreenV12.test.tsx` "list cell…" changed on purpose: D1 shows every line, not 3 preview names.

## Existing Failures

None in Vitest. `tsc` `.next/` errors are pre-existing generated cache (old WeCMS routes).

## New Failures

None.

## Not Tested

UI in a browser (no running backend with V5 / V6); real backend responses.

## Final Result

PASS

## Recommendation

READY FOR MANUAL COMMIT.

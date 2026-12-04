# WeInvoice Auto Journal — Empty Export Message — Test Result

**Date:** 2026-12-04
**Type:** TEST RESULT
**Status:** PASS (automated) — UI not run in a browser
**Repository:** wecms-web (`we-scraping-web`)
**Related Record:** [weinvoice-journal-export-empty-message-2026-12-04](../../issues/weinvoice-journal-export-empty-message-2026-12-04.md)

## Scope

`pickExport` in `components/tax/JournalPage.tsx` (same filter as before + a reason when empty) and the three toast
messages `jn.nothing_approved` (new text), `jn.nothing_all_exported`, `jn.nothing_export` in VI / EN / KO.

## Environment

LOCAL (Windows, Vitest 2.1.9 + jsdom).

## Code / Build Under Test

Branch: `scraping-data` · Base commit: `6954e7d` · Commit: NOT COMMITTED.

## Automated Tests

| Test / Command | Result | Evidence |
|---|---|---|
| `npx vitest run components/tax` | PASS | 5 files, 22 tests (new `JournalPage.exportEmpty.test.tsx` 5/5) |
| `npx vitest run` (full suite) | PASS | 45 files, 345 tests, 0 failed |
| `npx tsc --noEmit -p .` | PASS for source | 0 errors outside the stale `.next/types` (pre-existing noise) |
| `npx eslint components/tax/JournalPage.tsx components/tax/JournalPage.exportEmpty.test.tsx` | PASS | exit 0 |

## Regression Tests

Not a defect fix (audit: NO DEFECT). The test pins (1) the unchanged spec filter — default approved only, "Gồm cả CT
đã xuất", unticked option — and (2) the reason for each empty case, incl. the reported one (all drafts →
`not_approved`).

## UI Verification

NOT RUN — needs the backend login. Scenario 41 of [test-scenarios.md](../../features/weinvoice/test-scenarios.md) on SIT.

## New Failures

None.

## Final Result

PASS (automated). Browser check NOT RUN.

## Recommendation

READY FOR MANUAL COMMIT.

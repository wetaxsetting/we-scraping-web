# WeInvoice Auto Journal — Voucher Detail Account Picker — Test Result

**Date:** 2026-12-04
**Type:** TEST RESULT
**Status:** PASS (automated) — UI not run in a browser
**Repository:** wecms-web (`we-scraping-web`)
**Related Record:** [weinvoice-journal-voucher-detail-account-picker-fix-2026-12-04](../../bugs/weinvoice-journal-voucher-detail-account-picker-fix-2026-12-04.md)

## Scope

`components/tax/AccountPicker.tsx` compact mode: inside an open dialog the dropdown is rendered into that dialog
(`position: absolute`, coordinates relative to the dialog); on the page it stays in `document.body` (`fixed`).

## Environment

LOCAL (Windows, Vitest 2.1.9 + jsdom). No SIT/UAT.

## Code / Build Under Test

Branch: `scraping-data` · Base commit: `e6a0789` · Commit: NOT COMMITTED.

## Automated Tests

| Test / Command | Result | Evidence |
|---|---|---|
| `npx vitest run components/tax/AccountPicker.dialog.test.tsx` on the **old** `AccountPicker` (HEAD) | FAIL as expected | dialog case: `expected false to be true` (list not inside the dialog); page case passed |
| same test on the fixed code | PASS | 2/2 |
| `npx vitest run` (full suite) | PASS | 44 files, 340 tests, 0 failed |
| `npx tsc --noEmit -p .` | PASS for source | 0 errors outside the stale `.next/types` (pre-existing noise) |
| `npx eslint components/tax/AccountPicker.tsx components/tax/AccountPicker.dialog.test.tsx` | PASS | exit 0 |
| `node scripts/check-doc-links.mjs` | PASS (in-repo) | in-repo broken 0; out-of-repo 2 pre-existing (`CLAUDE.md` → `../CLAUDE.md`) |

## Regression Tests

Did a regression test cover the original defect? **YES**
- Test file: `components/tax/AccountPicker.dialog.test.tsx`
- Test case: "inside a dialog: renders the list inside the dialog and a pick reaches onChange" — fails on the old code,
  passes on the fix. jsdom ignores `pointer-events`, so the test pins the cause (list outside the Radix dialog) rather
  than the blocked click itself.
- "on the page: keeps the fixed dropdown in document.body" protects the list view (unchanged behaviour).

## UI Verification

NOT RUN — needs the backend login. Positioning near the dialog edges must be checked by eye: scenario 40 of
[test-scenarios.md](../../features/weinvoice/test-scenarios.md) on SIT.

## Database Verification

NOT APPLICABLE.

## New Failures

None.

## Final Result

PASS (automated). Browser check NOT RUN.

## Recommendation

READY FOR MANUAL COMMIT — then scenario 40 on SIT.

# WeInvoice — Separate GDT Login Field — Test Result

**Date:** 2026-12-04
**Type:** TEST RESULT
**Status:** PASS (automated) — UI not run in a browser
**Repository:** wecms-web (`we-scraping-web`)
**Related Record:** [weinvoice-gdt-connect-login-field-2026-12-04](../../issues/weinvoice-gdt-connect-login-field-2026-12-04.md)

## Scope

`splitGdtLogin` and the "Kết nối MST mới" dialog in `components/connections/ConnectionsPage.tsx`: new optional
field "Tên đăng nhập Cục Thuế", sent to `addConnection` as `username` (→ `gdt_username`); `<MST>-U…` typed into
the MST box is split.

## Environment

LOCAL (Windows, Vitest 2.1.9 + jsdom). `DATA_SOURCE` mocked to `api`, `addConnection` spied (no backend call).

## Code / Build Under Test

Branch: `scraping-data` · Base commit: `b340c31` · Commit: NOT COMMITTED.

## Automated Tests

| Test / Command | Result | Evidence |
|---|---|---|
| `npx vitest run components/connections` | PASS | 2 files, 9 tests (new `ConnectionsPage.gdtLogin.test.tsx` 8/8) |
| New test file against the old `ConnectionsPage.tsx` (HEAD) | FAIL as expected | 8/8 failed — the regression is caught |
| `npx vitest run` (full suite) | PASS | 46 files, 353 tests, 0 failed |
| `npx tsc --noEmit -p .` | PASS for source | 0 errors outside the stale `.next/types` |
| `npx eslint` on the 2 changed component files | PASS | exit 0 |

## Regression Tests

Covers the reported case: `1201496252-U002` in the MST box now reaches `addConnection` with
`{taxId: "1201496252", username: "1201496252-U002"}` and no "MST không hợp lệ". A malformed MST is still blocked
before any request.

## Not Tested

- Browser UI and a real GDT login — NOT RUN (needs backend + a GDT sub-account; do not test with a wrong password
  on a real account, GDT locks it after 5 failures). Scenario 42 of
  [test-scenarios.md](../../features/weinvoice/test-scenarios.md) on SIT.

## New Failures

None.

## Final Result

PASS (automated).

## Recommendation

READY FOR MANUAL COMMIT.

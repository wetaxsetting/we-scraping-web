# WeInvoice Unlimited Tax Codes per User — Test Result

**Date:** 2026-11-16
**Type:** TEST RESULT
**Status:** PASS (automated) · UI NOT RUN
**Repository:** we-scraping-web
**Related Record:** [weinvoice-unlimited-tax-codes-per-user-2026-11-16](../../issues/weinvoice-unlimited-tax-codes-per-user-2026-11-16.md)

## Scope

Connections screen and `quota.max` handling without a configured maximum. Backend side: `we-scraping-api`
`docs/issues/weinvoice-unlimited-tax-codes-per-user-2026-11-16.md` (202 WeInvoice tests PASS).

## Environment

LOCAL (Windows, `node_modules`).

## Code / Build Under Test

Branch: `scraping-data` · Commit: NOT COMMITTED.

## Automated Tests

| Test / Command | Result | Evidence |
|---|---|---|
| `npx vitest run components/connections` | PASS | 1/1 (new) |
| same with the source files stashed (old behaviour) | FAIL as expected | "Unable to find … Đang quản lý 6 MST" |
| `npx vitest run lib/api/weinvoice/sync.api.test.ts` | PASS | 29/29 (1 new) |
| `npx vitest run` | PASS | 22 files, 200 tests |
| `tsc --noEmit` (source), `eslint` changed files | PASS | 0 errors |

## UI Verification

NOT RUN — web and backend were not running on this machine.

## Final Result

PASS (automated)

## Recommendation

READY FOR MANUAL COMMIT; after restarting the backend, add a 6th tax code once on LOCAL.

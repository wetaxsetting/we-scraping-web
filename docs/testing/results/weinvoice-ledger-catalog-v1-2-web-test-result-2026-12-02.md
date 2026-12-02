# WeInvoice Catalogue Screens v1.2 (web) — Test Result

**Date:** 2026-12-02
**Type:** TEST RESULT
**Status:** PASS (automated) · UI NOT RUN
**Repository:** we-scraping-web
**Related Record:** [weinvoice-ledger-catalog-v1-2-2026-12-02](../../features/weinvoice/weinvoice-ledger-catalog-v1-2-2026-12-02.md)

## Scope

Web share of UI Spec v1.2 parts F–G: Hệ thống tài khoản, Vật tư hàng hoá dịch vụ, Nhóm VTHH, Đơn vị tính screens and
their data access `lib/api/weinvoice/ledger.ts` (wire mapping, cache, server-built Excel). Backend side:
`we-scraping-api` `docs/features/addon-service/weinvoice/weinvoice-ledger-catalog-v1-2-2026-12-02.md`.

## Environment

LOCAL (Windows, `node_modules`). No dev server, no backend.

## Code / Build Under Test

Branch: `scraping-data` · Commit: NOT COMMITTED · API URL/environment: none (mocked axios transport in tests).

## Automated Tests

| Test / Command | Result | Evidence |
|---|---|---|
| `npx vitest run lib/api/weinvoice/ledger.api.test.ts components/catalog` | PASS | 2 files, 12/12 (new) |
| `npx vitest run` (whole suite) | PASS | 38 files, 292 tests |
| `npx eslint` on the changed / new files | PASS | 0 problems |
| `npx tsc --noEmit -p .` | PASS (source) | 0 errors outside `.next/types`; stale `.next/types/validator.ts` lines for removed pages — pre-existing |

## Regression Tests

New feature, no defect to reproduce. The whole suite (invoice screens, downloads, connections, sync) passes unchanged.

## Test Scenarios

| Scenario | Expected | Actual | Result |
|---|---|---|---|
| Items list | Active items only, sorted by code | HH00001, HH00002; stopped item hidden | PASS |
| Items export | Server Excel of exactly the rows on screen, in screen order | `POST …/catalog/items/export {ids:["2","1"]}` | PASS |
| Server validation error | Shown on the form, form stays open | "Mã đã tồn tại" under the code field | PASS |
| New unit | Posted with `id ""` so the server numbers it | `{id:"", name:"Hộp"}` | PASS |
| Groups list | Code sample + item count | Row shows HH00001 and 2 | PASS |
| Mock mode | "Needs the server", no request | Message shown, 0 requests | PASS |
| Wire mapping | `acc_edited` key list ↔ record, conversion rate number, unit names | As expected; reload after save, none after field errors | PASS |
| Excel file name | Taken from Content-Disposition | `Danh_muc_VTHH_0319232069.xlsx` | PASS |

## API Verification

Request shapes checked against the backend controller through the mocked transport only. Real endpoint calls: NOT RUN.

## UI Verification

NOT RUN — no browser session against a backend (screens need the backend's V5 tables).

## Database Verification

BLOCKED — depends on the backend's manual DBA script V5 (see backend record); not applied in any environment the AI
can reach, and the AI does not run shared-environment SQL.

## Existing Failures

None in this suite.

## New Failures

None.

## Not Tested

- Browser run of the four screens (layout at 375 / 1440, Excel import of a real file, account tree editing).
- End-to-end with a real backend.

## Final Result

PASS (automated) · UI and DB NOT RUN / BLOCKED.

## Recommendation

READY FOR DBA (backend V5), then a browser check on SIT; code itself READY FOR MANUAL COMMIT.

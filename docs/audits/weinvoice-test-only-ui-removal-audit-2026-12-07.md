# WeInvoice — Test-Only UI and Endpoints (Remove for Real Use) — Audit

**Date:** 2026-12-07
**Type:** AUDIT / INVESTIGATION
**Current Work Classification:** AUDIT
**Finding Classification:** ISSUE (test-only feature left on for real users) + FEATURE decision for simulated screens
**Status:** COMPLETE
**Repository:** we-scraping-web (with api + engine trace)
**Investigation Status:** COMPLETE
**Approval Status:** APPROVED — option 2 only (user, 2026-12-07: "Xoá code test"); labels removal approved later the same day, labels only (structure kept) — [record](../issues/weinvoice-roadmap-and-simulation-labels-cleanup-2026-12-07.md)
**Implementation Status:** COMPLETE (option 2, READY FOR MANUAL COMMIT) — [web](../issues/weinvoice-test-data-loader-removal-2026-12-07.md) · [api](../../../we-scraping-api/docs/issues/weinvoice-test-data-loader-removal-2026-12-07.md)

## Request (user, 2026-12-07)

Screenshot of "Tải lên hoá đơn" (`/sources/upload`) with the yellow "Bộ dữ liệu test · MVP · TestData" banner and
its "Nạp bộ dữ liệu test" button: "check bỏ chổ này và các chỗ để test giúp t" — find this and every other
test-only place so they can be removed.

## Observed Behavior

The upload screen shows a test-data banner meant for the PO prototype (TestData folder). Real users see it.

## Expected Behavior

No test-only control is visible to real users; test-only endpoints are off or removed.

## Scope

Web screens and menus, API endpoints/flags, engine worker request types that exist only for testing.

## Investigation Plan

1. Web: grep test-data / MVP / demo / mock controls reachable in the real (API) mode.
2. API: `TEST_DATA` request type, `test_data_enabled` flag, endpoints.
3. Engine: `weinvoice_worker` TEST_DATA handler.

## Findings

### 1. "Bộ dữ liệu test" (the screenshot) — a test feature end to end

| Layer | Where | What |
|---|---|---|
| Web | `components/upload/TestDataPanel.tsx`, used at `components/upload/UploadPage.tsx:253` | yellow banner + "Nạp bộ dữ liệu test" |
| Web | `lib/api/weinvoice/testdata.ts` | `testDataAvailable()` (reads `GET /me` → `test_data_enabled`), `POST /test-data/load`, report mapper |
| Web | `lib/api/weinvoice/http.ts:131` | request type `"test_data"` |
| Web | `locales/{vi,en,ko}.json` | `upload.td.*` labels |
| API | `WeInvoiceMailUploadController` `POST /test-data/load` → `UploadService.loadTestData` | queues engine `TEST_DATA` |
| API | `WeInvoiceProperties.testDataEnabled`, `application.yml:631`, `.env*.example` `WECMS_WEINVOICE_TEST_DATA_ENABLED`, `MeResponse` / `MeService` | the switch |
| Engine | `web/weinvoice_worker.py` `do_test_data`, `WEINVOICE_TEST_DATA_DIR` | loads the TestData folder of the server |

The panel shows only because the server runs with `WECMS_WEINVOICE_TEST_DATA_ENABLED=true` (the screenshot is
`we-scraping.wetax.com.vn`). Turning the key off hides it with no code change; the code stays.

Keep regardless: reading `list_raw.nguon = 'test_data'` (`InvoiceCodes.java:119`, `PackRepository.java:224`) —
invoices already loaded that way must keep their "uploaded" label and stay out of "Bảng kê gốc".

### 2. Screens showing simulated (fake) data to real users — "MVP" banners

`components/checks/SimBanner.tsx` ("MVP: … là MÔ PHỎNG"), on:

| Screen | Route | Data |
|---|---|---|
| Kiểm tra hoá đơn | `/checks/invoices` | simulated registry |
| Rủi ro NCC | `/checks/supplier-risk` | simulated registry |
| Tờ khai đã nộp | `/tax/filed` | simulated tax portal |
| Tra cứu MST | `/tools/taxpayer-lookup` | simulated registry |

Plus `/settings/users` (sub-accounts): "simulated invite", not on the backend. These are P3–P6 screens still
on the mock layer in API mode (CLAUDE.md "Data layer"). They are not test tools, but a real user sees invented
data there.

### Not test-only (keep)

The de-dup info line under the drop zone (spec §3.2); the `phase` "MVP" value in `lib/weinvoice/nav.ts`
(internal marker, not shown); the `mock` data-source switch (`NEXT_PUBLIC_WEINVOICE_DATA_SOURCE`, SIT runs `api`).

## Recommended Implementation (for approval)

1. **Now, no code:** SIT/prod host `.env` → `WECMS_WEINVOICE_TEST_DATA_ENABLED=` (blank = off), restart the API.
   Panel disappears, endpoint answers "not available".
2. **Remove the code (web + api + engine):** delete `TestDataPanel`, `testdata.ts`, `upload.td.*`, the
   `"test_data"` type; API endpoint, flag, `MeResponse.testDataEnabled`, env keys, `TEST_DATA` queueing;
   engine `do_test_data` + `WEINVOICE_TEST_DATA_DIR`. Keep reading `nguon='test_data'`.
3. **Simulated screens (decision needed):** (a) hide them from the menu / show "Sắp có" (ComingSoon) until a
   backend exists, or (b) keep with the banner.

Data already loaded from TestData stays in the DB (deleting it is a separate decision).

## Affected Repositories

we-scraping-web, we-scraping-api, engine (`scan-captcha-project`). DB impact: NONE.

## Required Tests

Web: upload page renders without the panel; nav/route tests for hidden screens if 3a. API: `/me` without the
flag, endpoint gone (`EndpointAuthorizationCoverageTest` allow-list). Engine: worker tests without `TEST_DATA`.

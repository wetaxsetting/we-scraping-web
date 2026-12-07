# WeInvoice — Remove the Test-Data Loader (Web)

**Date:** 2026-12-07
**Type:** ISSUE
**Current Work Classification:** ISSUE
**Status:** READY FOR MANUAL COMMIT
**Repository:** we-scraping-web
**Approval Status:** APPROVED (user, 2026-12-07: "Xoá code test")
**Implementation Status:** COMPLETE
**Test Status:** PASS
**Evidence:** [audit](../audits/weinvoice-test-only-ui-removal-audit-2026-12-07.md) ·
[api record](../../../we-scraping-api/docs/issues/weinvoice-test-data-loader-removal-2026-12-07.md)

## Problem

"Tải lên hoá đơn" shows the yellow "Bộ dữ liệu test · MVP · TestData" card with "Nạp bộ dữ liệu test".

## Scope

Delete `components/upload/TestDataPanel.tsx`, `lib/api/weinvoice/testdata.ts`, its tests, the `td.*` locale keys
(vi/en/ko), the `"test_data"` request type; remove the panel from `UploadPage`. Keep the language tests that share
`testdata-me.api.test.ts` (move to a `me` test file).

## Out of Scope

Simulated screens (SimBanner), the `mock` data source.

## Database Impact

NONE (no `.sql` in web).

## Implementation

- Deleted `components/upload/TestDataPanel.tsx`, `lib/api/weinvoice/testdata.ts`, `lib/api/weinvoice/testdata-me.api.test.ts`.
- `components/upload/UploadPage.tsx`: panel + import removed.
- `lib/api/weinvoice/http.ts`: `"test_data"` request type removed.
- `locales/{vi,en,ko}.json`: 17 `td.*` keys removed each.
- New `lib/api/weinvoice/me.api.test.ts`: the 3 language-preference tests that lived in the deleted file.

## API Impact

Consumes nothing new; `/me` `test_data_enabled` no longer read (API removed it).

## Verification

vitest 46 files / 349 tests PASS; `tsc` 0 source errors; eslint clean on touched folders. Browser: NOT RUN.

## Test Evidence

Test result:
[WeInvoice — Remove the Test-Data Loader (Web) — Test Result](../testing/results/weinvoice-test-data-loader-removal-web-test-result-2026-12-07.md)

Final test result: PASS

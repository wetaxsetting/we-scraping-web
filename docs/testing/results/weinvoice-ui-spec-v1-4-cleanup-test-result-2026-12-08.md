# UI Spec v1.4 Interface Cleanup — Test Result

**Date:** 2026-12-08
**Type:** TEST RESULT
**Status:** PASS
**Repository:** we-scraping-web
**Related Record:** [UI Spec v1.4 interface cleanup](../../issues/weinvoice-ui-spec-v1-4-cleanup-2026-12-08.md)

## Scope

UI / locale cleanup from UI Spec v1.4 (sections D, E, F1–F2, F9, G, H): Kết nối Cục Thuế, sync progress, invoice
list, Tự động hạch toán, email, providers, taxpayer lookup, sub-accounts, download dialog.

## Environment

LOCAL (Windows, Node, vitest + jsdom). No SIT / UAT.

## Code / Build Under Test

Branch: `scraping-data` · Commit: NOT COMMITTED (working tree on top of `22c5f19`) · API: mock (`DATA_SOURCE` default)
and mocked HTTP in the api-mode tests.

## Automated Tests

| Test / Command | Result | Evidence |
|---|---|---|
| `npx vitest run` | PASS | 48 files, 356 tests passed, 0 failed |
| `npx vitest run components/soon` (new `UiSpecV14Cleanup.test.tsx`, 4 tests) | PASS | 2 files, 7 tests |
| `npx vitest run components/invoices` | PASS | 7 files, 47 tests (after updating 4 assertions, below) |
| `npx tsc --noEmit -p .` | PASS | 0 errors outside `.next/types` (stale generated route validator, pre-existing) |
| `npx eslint components lib app` | PASS (no new) | 5 errors + 1 warning, all pre-existing: `set-state-in-effect` in DateField, InteractiveDateRangePicker (2), SearchSelect, LocaleProvider; `<img>` in InfoIcon |
| Locale key parity vi ↔ en ↔ ko for the keys touched | PASS | every added key in all 3 files; en/ko extra legacy keys pre-existing |

## Regression Tests

- `components/soon/UiSpecV14Cleanup.test.tsx`: Connections page has no captcha / KMS / engine / intro card; sync dialog
  shows the 4 steps and no captcha; Email, Providers, Taxpayer lookup, Sub-accounts carry no demo / MVP / internal
  notes; lookup guide is one line; Tự động hạch toán has the Dashboard toggle (stored in
  `localStorage["weinvoice.jn.kpi"]`) and no 3-step strip / warning box. Fails on the previous code (intro cards contain "captcha", "KMS", "engine").
- `InvoiceListPage.serverPaging.test.tsx`: first request `size: 15`; KPI cards absent until "Dashboard" is pressed,
  choice stored in `localStorage["weinvoice.inv.kpi"]`.
- `InvoiceListPage.downloadBar.test.tsx`: no hint line; the bar shares its row with the period chips; "Đã chọn n hoá
  đơn" row appears when a row is ticked.

Assertions changed (behaviour changed on purpose): `size: 20` → `15` (serverPaging, 3 places, `NCC 21` → `NCC 16`),
hint / selected-text lines (downloadBar), Excel ask text now the v1.4 wording ("… chưa tải XML").

## UI Verification

NOT RUN — the app needs a real login against the backend; no browser session was available and passwords are not
entered by the assistant.

## Existing Failures

None in the test suite. Lint / `.next/types` errors listed above predate this change.

## New Failures

None.

## Not Tested

- Visual layout at 375 / 1440 (download bar now wraps on the period row).
- Journal KPI strip itself: the test renders `JournalPage` without journal data, so only the toggle is exercised.

## Final Result

PASS

## Recommendation

READY FOR MANUAL COMMIT

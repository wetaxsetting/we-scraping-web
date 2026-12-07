# WeInvoice — Remove Roadmap / MVP Labels — Test Result

**Date:** 2026-12-07
**Type:** TEST RESULT
**Status:** PASS
**Repository:** we-scraping-web
**Related Record:** [WeInvoice — Remove Roadmap / MVP Labels](../../issues/weinvoice-roadmap-and-simulation-labels-cleanup-2026-12-07.md)

## Scope

Sidebar phase badges + "UI Spec v1.0" footer removed; ComingSoon without phase pill / roadmap note, title
"Sắp ra mắt"; command palette without "Lộ trình Px" hint and partner → taxpayer-lookup results; Tờ khai đã nộp and
Tra cứu NNT → ComingSoon; partner check (Kiểm tra hoá đơn) and supplier status (Rủi ro NCC) → "Sắp ra mắt" card;
SimBanner deleted; `bulk.note` line removed; 186 + 1 unused locale keys removed in vi/en/ko.

## Environment

LOCAL only.

## Code / Build Under Test

Branch: `scraping-data` · Commit: NOT COMMITTED.

## Automated Tests

| Test / Command | Result | Evidence |
|---|---|---|
| `npx vitest run` | PASS | 47 files, 352 tests passed |
| `npx vitest run components/soon/RoadmapLabels.test.tsx` on the OLD `ComingSoon.tsx`, `Sidebar.tsx`, `vi.json` (HEAD copies, restored afterwards) | FAIL as expected | 3/3 failed — the test catches the old labels |
| `npx tsc --noEmit -p .` | PASS for source | 0 errors outside stale `.next/types` |
| `npx eslint components/sync components/checks components/layout components/soon "app/(dashboard)"` | PASS | no output |

## Regression Tests

`components/soon/RoadmapLabels.test.tsx` — ComingSoon pages (`/tools/taxpayer-lookup`, `/tax/filed`,
`/tools/pdf-merge`, `/reports/listing`) show "Sắp ra mắt" with no `MVP` / `Lộ trình` / `Function List` / `WBS` /
`UI Spec` / `MÔ PHỎNG` / `P1–P7`; the sidebar has none of them; `ComingSoonCard` has no run button.

## Not Tested

Browser: NOT RUN — the local app redirects every route to `/login` (API mode) and the session has no test login.
The 4 routes answered 200 via the login redirect only.

## Final Result

PASS

## Recommendation

READY FOR MANUAL COMMIT

## Re-run after the correction (2026-12-07, labels only)

Scope: the 4 screens restored from `4857ad7` with only `SimBanner` (+ `filed.note`) removed; `ComingSoonCard`
removed; partner results back in the command palette; only label keys removed from the locales.
Branch `scraping-data` · Commit: NOT COMMITTED (on top of `283ff4e`).

| Test / Command | Result | Evidence |
|---|---|---|
| `npx vitest run` | PASS | 47 files, 352 tests passed |
| `npx vitest run components/soon` | PASS | 3/3 — ComingSoon (`/tools/pdf-merge`, `/reports/listing`), sidebar, and InvoiceCheckPage / SupplierRiskPage / FiledPage / TaxpayerLookupPage render with no MVP / roadmap text and no "Bản chính thức: weinvoice-api" |
| same, with the 4 screens + `vi.json` + `SimBanner.tsx` from `4857ad7` (restored afterwards) | FAIL as expected | 2/3 failed |
| `npx tsc --noEmit -p .` | PASS for source | 0 errors outside stale `.next/types` |
| `npx eslint components app lib` | 5 errors, 1 warning — pre-existing | same 6 on the committed state (`git stash`): `set-state-in-effect` in DateField, InteractiveDateRangePicker, SearchSelect, LocaleProvider; `<img>` in InfoIcon |

Browser: NOT RUN (login required). Final result of the re-run: PASS.

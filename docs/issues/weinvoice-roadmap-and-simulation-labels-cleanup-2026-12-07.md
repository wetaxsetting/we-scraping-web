# WeInvoice — Remove Roadmap / MVP Labels and Hide Simulated Data

**Date:** 2026-12-07
**Type:** ISSUE
**Current Work Classification:** ISSUE
**Status:** READY FOR MANUAL COMMIT
**Repository:** we-scraping-web
**Approval Status:** APPROVED (user, 2026-12-07: screenshots + "giúp t luôn cái này"; choice "Đổi thành Sắp ra mắt")
**Implementation Status:** COMPLETE
**Test Status:** PASS
**Evidence:** [audit](../audits/weinvoice-test-only-ui-removal-audit-2026-12-07.md) §2 ·
follows [test-data loader removal](weinvoice-test-data-loader-removal-2026-12-07.md)

## Problem

Real users see internal / prototype text:

- yellow "MVP: … là MÔ PHỎNG" banners (Tờ khai đã nộp, Kiểm tra hoá đơn, Rủi ro NCC, Tra cứu NNT);
- phase badges `P3` / `P4` / `P5` in the sidebar, "Lộ trình P3" pill on roadmap pages, "Lộ trình Px" hints in the
  command palette;
- roadmap page text "Có trong lộ trình — chưa thuộc phạm vi MVP" and "Phạm vi & thứ tự theo Function List v0.3 /
  WBS v0.2.";
- "Bản chính thức: weinvoice-api đăng nhập cổng (mật khẩu lưu KMS)…" under Tờ khai đã nộp;
- "WeInvoice · UI Spec v1.0" at the foot of the sidebar.

## Decision (user)

Simulated-data parts become **"Sắp ra mắt"**; parts using real invoice data stay.

| Part | Data | Target |
|---|---|---|
| Tờ khai đã nộp (`/tax/filed`) | simulated tax portal (`taxportal.ts`) | ComingSoon page |
| Tra cứu người nộp thuế (`/tools/taxpayer-lookup`) | simulated registry (`registry.ts`) | ComingSoon page |
| Kiểm tra hoá đơn — "Đối chiếu thông tin đối tác với CQT" | simulated registry | "Sắp ra mắt" card; direction toggle moves to the period card |
| Kiểm tra hoá đơn — biến động / thiếu XML / ngày ký | invoices | unchanged |
| Rủi ro NCC — "Trạng thái nhà cung cấp" (+ detail drawer) | simulated registry | "Sắp ra mắt" card |
| Rủi ro NCC — "Thuế suất bất thường" | invoices | unchanged |
| Command palette partner results → taxpayer lookup | simulated registry | removed |

## Scope

Sidebar badge + footer, `ComingSoon` (pill, title text, note), command palette hint, the 4 screens above,
`SimBanner` deleted, locale keys `sim.*`, `soon.phase`, `soon.note` (+ keys left unused by the deleted screens).

## Out of Scope

- "Tài khoản con" (`/settings/users`, `sub.note` "MVP: lời mời … mô phỏng") — not in the screenshots; reported as
  follow-up.
- `lib/api/weinvoice/registry.ts`, `taxportal.ts`, `checks.ts` (API seam with `TODO(dev)`, kept for when a backend
  exists).
- Code comments that cite "UI Spec v1.x" (not visible).

## Database Impact

NONE.

## API Impact

NONE.

## Implementation

- `components/layout/Sidebar.tsx`: phase badge and "WeInvoice · UI Spec v1.0" footer removed.
- `components/soon/ComingSoon.tsx`: phase pill and "Function List / WBS" note removed; `soon.title` =
  "Sắp ra mắt" / "Coming soon" / "출시 예정".
- `components/layout/CommandPalette.tsx`: non-MVP pages hint "Sắp ra mắt" instead of "Lộ trình Px"; partner results
  (they opened the simulated taxpayer lookup) and the taxpayer-lookup default entry removed.
- `app/(dashboard)/tax/filed/page.tsx`, `app/(dashboard)/tools/taxpayer-lookup/page.tsx` → `ComingSoon`;
  `components/tax/FiledPage.tsx`, `components/tools/TaxpayerLookupPage.tsx` deleted.
- `components/checks/ComingSoonCard.tsx` (new): card with "Sắp ra mắt" pill, no action.
- `components/checks/InvoiceCheckPage.tsx`: partner check → `ComingSoonCard`; the purchase/sales toggle and the
  invoice count moved to the period card (they still drive the 3 review items).
- `components/checks/SupplierRiskPage.tsx`: supplier status table, chips, search, pagination and detail drawer →
  `ComingSoonCard`; "Thuế suất bất thường" unchanged.
- `components/checks/SimBanner.tsx` deleted.
- `components/sync/SyncPages.tsx`: "Bản chính thức chạy nền trên máy chủ…" line removed.
- `locales/{vi,en,ko}.json`: `sim.*`, `soon.phase`, `soon.note`, `pal.g.partners`, `pal.partner_hint`, `bulk.note`
  and the `filed.*` / `tp.*` / `risk.*` / `chk.*` keys nothing references any more (186 + 1 per file).
- Kept: `lib/api/weinvoice/registry.ts`, `taxportal.ts`, `checks.ts` (`checkValidity`, `supplierRisk`) — API seam
  for when a real registry / portal exists; now unused by screens.

## UI Impact

See Implementation. Real-data checks unchanged.

## Verification

vitest 47 files / 352 tests PASS (new `RoadmapLabels.test.tsx` fails 3/3 on the old code); tsc 0 source errors;
eslint clean. Browser: NOT RUN (login required).

## Test Evidence

Test result:
[Roadmap / MVP labels cleanup — Test Result](../testing/results/weinvoice-roadmap-and-simulation-labels-cleanup-test-result-2026-12-07.md)

Final test result: PASS

## Known Limitations / Follow-up

- "Tài khoản con" (`/settings/users`) still shows "MVP: lời mời … mô phỏng" and simulates invites.
- `header.backup_hint`, `jn.mst.sim` contain "MVP" / "MÔ PHỎNG" but no screen uses them; `mail.oauth_title`
  "(mô phỏng)" and the "simulate email" button appear only in mock mode.

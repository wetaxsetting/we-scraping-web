# WeInvoice — Remove Roadmap / MVP Labels

**Date:** 2026-12-07
**Type:** ISSUE
**Current Work Classification:** ISSUE
**Status:** READY FOR MANUAL COMMIT
**Repository:** we-scraping-web
**Approval Status:** APPROVED (user, 2026-12-07: screenshots + "giúp t luôn cái này"; corrected the same day: "t muốn bạn xóa các phần tô vàng thôi. còn cấu trúc nó sau thì dữ nguyên vậy")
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

**Remove only the highlighted (yellow) labels; keep every screen's structure and content.**

The first pass (commit `283ff4e`, pushed to `scraping-data`) went further: on the user's earlier choice "Đổi thành
'Sắp ra mắt'" it replaced 4 screens / checks with "Sắp ra mắt" (Tờ khai đã nộp, Tra cứu NNT → ComingSoon; partner
check in Kiểm tra hoá đơn and supplier status in Rủi ro NCC → a "Sắp ra mắt" card; partner results dropped from the
command palette). The user corrected this: only the labels go. The correction restores those screens from
`4857ad7` and removes only the labels from them.

## Scope

Sidebar phase badge + footer, `ComingSoon` phase pill / title text / note, command palette "Lộ trình Px" hint,
the "MVP … MÔ PHỎNG" banners (`SimBanner`) on the 4 screens, `filed.note`, `bulk.note`, and their locale keys.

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

Final state (after the correction):

- `components/layout/Sidebar.tsx`: phase badge and "WeInvoice · UI Spec v1.0" footer removed.
- `components/soon/ComingSoon.tsx`: phase pill and "Function List / WBS" note removed; `soon.title` (the line
  "Có trong lộ trình — chưa thuộc phạm vi MVP") now reads "Sắp ra mắt" / "Coming soon" / "출시 예정".
- `components/layout/CommandPalette.tsx`: non-MVP pages hint "Sắp ra mắt" instead of "Lộ trình Px"; everything
  else as before (partner results and the taxpayer-lookup entry kept).
- `components/checks/InvoiceCheckPage.tsx`, `components/checks/SupplierRiskPage.tsx`,
  `components/tax/FiledPage.tsx`, `components/tools/TaxpayerLookupPage.tsx`: same content as before, only the
  `<SimBanner>` removed; `FiledPage` also loses the "Bản chính thức: weinvoice-api …" line (`filed.note`).
- `components/checks/SimBanner.tsx` deleted (no user left).
- `components/sync/SyncPages.tsx`: "Bản chính thức chạy nền trên máy chủ…" line removed.
- `locales/{vi,en,ko}.json`: removed `sim.registry`, `sim.portal`, `soon.phase`, `soon.note`, `bulk.note`,
  `filed.note`, and the `td.*` keys left over from the test-data loader removal (17); `soon.title` reworded.
- Correction relative to `283ff4e`: `/tax/filed` and `/tools/taxpayer-lookup` routes render their screens again;
  `components/checks/ComingSoonCard.tsx` removed; the 186 `filed.*` / `tp.*` / `risk.*` / `chk.*` /
  `pal.g.partners` / `pal.partner_hint` keys restored.

## UI Impact

Labels gone; layouts, tables, buttons and data unchanged. The screens on simulated data (registry / tax portal) still
show simulated data — without the banner saying so (user's choice).

## Verification

vitest 47 files / 352 tests PASS. `RoadmapLabels.test.tsx` (3 tests) now also renders the 4 restored screens and
fails 2/3 with the bannered versions; tsc 0 source errors; eslint: only the 5 existing `set-state-in-effect`
errors in untouched shared components. Browser: NOT RUN (login required).

## Test Evidence

Test result:
[Roadmap / MVP labels cleanup — Test Result](../testing/results/weinvoice-roadmap-and-simulation-labels-cleanup-test-result-2026-12-07.md)

Final test result: PASS

## Known Limitations / Follow-up

- The 4 screens above still show simulated registry / tax-portal data, now with no banner telling the user so.
- Still contain "MVP" text, not in the highlighted parts so not touched: "Tài khoản con" `sub.note`, Tra cứu NNT
  `tp.rec_note` ("MVP: nhập tay. Bản chính thức: …"), Rủi ro NCC drawer `sim.source` ("… (MVP)"); unused keys
  `header.backup_hint`, `jn.mst.sim`.

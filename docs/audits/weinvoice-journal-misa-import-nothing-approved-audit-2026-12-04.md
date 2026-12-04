# WeInvoice Auto Journal — "Tải file nhập" (MISA) Says Nothing Approved — Audit

**Date:** 2026-12-04
**Type:** AUDIT / INVESTIGATION
**Current Work Classification:** AUDIT
**Investigation Status:** COMPLETE
**Finding Classification:** NO DEFECT — expected behaviour (UI Spec v1.2); message could be more helpful
**Approval Status:** APPROVED — option 1 (user "Đổi câu báo", 2026-12-04)
**Implementation Status:** COMPLETE (READY FOR MANUAL COMMIT) — [issue record](../issues/weinvoice-journal-export-empty-message-2026-12-04.md)
**Repository:** wecms-web (`we-scraping-web`); backend `we-scraping-api` read only as far as the UI needs

## Observed Behavior

Thuế & kê khai › Tự động hạch toán (SIT `wecms-wetax…/tax/journal`, MST 1803379922?, 620 chứng từ in the period, 616
Cần xem, 4 Tự động): with "Nhập vào" = **MISA**, pressing **Tải file nhập** shows the toast
"Chưa có hoá đơn nào được duyệt để xuất" (`jn.nothing_approved`) and no file is downloaded (user screenshot 2026-12-04).

## Expected Behavior

Pending investigation — decide whether the message is correct for the data on screen (which vouchers count as
"approved/duyệt" for export, whether the "Chỉ xuất hoá đơn đã duyệt" / "Gồm cả CT đã xuất" options and the selection
are applied as the user expects), or whether the button should export.

## Scope

`JournalPage.tsx` export bar (Nhập vào, Tải file nhập, options), the export call in `lib/api/weinvoice/journal.ts`, and
the backend endpoint's filter only as far as needed to explain the message.

## Initial Evidence

Screenshot: KPI Đã duyệt 0 / Tự động 4 / Cần xem 616; option "Chỉ xuất hoá đơn đã duyệt" ticked; "Duyệt tất cả (0/377)".

## Investigation Plan

1. Trace the button handler and where `jn.nothing_approved` is raised (client pre-check or backend answer).
2. Check which statuses count as approved and how the options change that.
3. Compare with the UI Spec v1.2 prototype.

## Frontend Trace

- `JournalPage.tsx` `runExport(fmt)` (~line 340): `ids = exportIds()`; empty → toast `jn.nothing_approved` and stop.
  The message is a **client pre-check**; no request is sent.
- `exportIds()` keeps a voucher only when: XML source unchanged (`!srcChanged`), has an exchange rate (`!noRate`),
  not already exported unless "Gồm cả CT đã xuất" is ticked, and — while **"Chỉ xuất hoá đơn đã duyệt"** is ticked
  (`onlyApproved`, default `true`) — the voucher is **approved** (`approved` = vouchers whose status is not `draft`).
- Voucher statuses: `draft` (Nháp) · `approved` · `exported`. A voucher only leaves `draft` through Duyệt (row
  checkbox, "Duyệt tất cả", "Duyệt & mở HĐ tiếp").
- Screenshot: every row shows **Nháp**, "Duyệt tất cả (**0**/377)" → 0 approved vouchers in the list; option ticked →
  `exportIds()` is empty → the toast is the correct outcome. ("Tự động 4" is the count of vouchers that matched a rule,
  not approved ones.)

## Spec Comparison

UI Spec v1.2 prototype `JournalPage.tsx`: identical — `useState(true)` for `onlyApproved`, the same filter
(`exportGroups`, line 195) and the same `jn.nothing_approved` toast (lines 202, 227).

## Backend Trace

`POST …/journal/export` (`JournalService.export`): no status filter — exports any voucher id it receives (skips
cancelled / replaced invoices and foreign-currency ones without a rate) and marks them exported. So unticking
"Chỉ xuất hoá đơn đã duyệt" exports drafts too; the approval rule lives only in the UI option.

## Root Cause

Not a defect. Nothing in the list is approved and the default option exports approved vouchers only, exactly as the
spec defines (the 3-step guide on the screen: 1. kiểm tra, 2. duyệt, 3. tải file nhập).

What the user sees is still unhelpful: the toast does not say how to proceed, and the button stays enabled although
the result is known in advance.

## Recommended Implementation (optional, needs a decision)

1. **Message (small, recommended):** say what to do —
   "Chưa có hoá đơn nào được duyệt. Duyệt hoá đơn (tick ô ở cột đầu hoặc "Duyệt tất cả") hoặc bỏ tick "Chỉ xuất hoá đơn
   đã duyệt" để xuất cả nháp." (VI/EN/KO), and when vouchers are hidden for another reason (no exchange rate, XML changed,
   already exported) name that reason instead.
2. **Do nothing** — keep the spec behaviour.
Not recommended: changing the default of "Chỉ xuất hoá đơn đã duyệt" (spec-defined, and it stops unchecked drafts from
reaching the accounting software).

## Impact

wecms-web only; API / DB: NONE. Tests: a component test for the message choice if (1) is approved.

**Approval:** APPROVED 2026-12-04, option 1 (user: "Đổi câu báo"). Implementation: [issue record](../issues/weinvoice-journal-export-empty-message-2026-12-04.md).

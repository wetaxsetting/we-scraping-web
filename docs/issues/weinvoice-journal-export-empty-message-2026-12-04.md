# WeInvoice Auto Journal — Say Why Nothing Can Be Exported

**Date:** 2026-12-04
**Type:** ISSUE
**Status:** READY FOR MANUAL COMMIT
**Implementation Status:** COMPLETE
**Test Status:** PASS (automated); browser NOT RUN
**Approval Status:** APPROVED (user "Đổi câu báo", 2026-12-04)
**Repository:** wecms-web (`we-scraping-web`)
**Database Impact:** NONE
**API Impact:** NONE
**Source audit:** [weinvoice-journal-misa-import-nothing-approved-audit-2026-12-04](../audits/weinvoice-journal-misa-import-nothing-approved-audit-2026-12-04.md)

## Problem

"Tải file nhập" / "Bảng kê" with nothing exportable always shows "Chưa có hoá đơn nào được duyệt để xuất", whatever
the reason, and does not tell the user what to do. Behaviour itself is correct (spec v1.2).

## Scope

`runExport` in `components/tax/JournalPage.tsx`: when the export list is empty, show the reason and the next step:
1. vouchers exist but none approved (option "Chỉ xuất hoá đơn đã duyệt" ticked) → approve, or untick the option;
2. every eligible voucher was already exported → tick "Gồm cả CT đã xuất";
3. otherwise (XML changed / no exchange rate / empty list) → generic reason.
VI / EN / KO keys.

## Out of Scope

Export filter, defaults, backend.

## Implementation

- New `pickExport(invIds, meta, {withExported, onlyApproved})` (exported for tests) replaces the inline `exportIds`;
  same filter, plus `reason` when empty: `not_approved` (vouchers left after the exported filter, none approved),
  `all_exported` (all eligible already exported), `other` (XML changed / no rate / none).
- `runExport` shows `jn.nothing_approved` / `jn.nothing_all_exported` / `jn.nothing_export`. `jn.nothing_approved`
  text now gives the next step. The existing `jn.fx_skip` toast for foreign-currency vouchers is unchanged.

## Files Changed

- `components/tax/JournalPage.tsx`
- `components/tax/JournalPage.exportEmpty.test.tsx` (new)
- `locales/vi.json`, `locales/en.json`, `locales/ko.json`
- `docs/features/weinvoice/test-scenarios.md` (scenario 41)

## UI Impact

Toast text only; which vouchers are exported is unchanged.

## Verification

- `npx vitest run` 45 files / 345 tests PASS; new test 5/5. tsc (source) and eslint PASS.
- Browser: NOT RUN — scenario 41 on SIT.

## Test Evidence

Test result:
[Empty Export Message Test Result](../testing/results/weinvoice-journal-export-empty-message-test-result-2026-12-04.md)

Final test result:    PASS (automated)
Regression coverage:  PASS (filter pinned)

## Known Limitations / Follow-up

- Message only; a voucher list mixing reasons gets the first matching one (not_approved before all_exported).

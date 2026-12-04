# WeInvoice Auto Journal — Account Picker Unusable in the Voucher Detail — Fix

**Date:** 2026-12-04
**Type:** BUG FIX
**Status:** READY FOR MANUAL COMMIT
**Implementation Status:** COMPLETE
**Test Status:** PASS (automated); browser NOT RUN
**Approval Status:** APPROVED (user "Sửa luôn", 2026-12-04)
**Repository:** wecms-web (`we-scraping-web`)
**Source audit:** [weinvoice-journal-voucher-detail-account-edit-audit-2026-12-04](../audits/weinvoice-journal-voucher-detail-account-edit-audit-2026-12-04.md)

## Problem

In the voucher detail dialog of Tự động hạch toán, a Nháp voucher's TK Nợ / TK Có cannot be changed: the account list
opens but picking a row or typing in its search box does nothing.

## Current Behavior

`AccountPicker` (compact) portals its dropdown to `document.body`; the Radix modal dialog blocks pointer events, focus
and scroll outside its content (see audit).

## Expected Behavior

Picking an account sets the line's TK, marks it "Sửa tay" and shows the "Lưu thành quy tắc?" bar (UI Spec v1.2).

## Scope

`components/tax/AccountPicker.tsx` (compact mode): inside an open dialog, render the dropdown into that dialog element,
positioned relative to it; outside a dialog unchanged. Tests.

## Out of Scope

`editLine`, the learn bar, the rule dialog, API / DB.

## Database Impact

NONE (frontend).

## Root Cause

Verified in the audit: the compact dropdown was portalled to `document.body`, outside the Radix modal that wraps the
voucher detail, so the modal blocked its clicks, focus and wheel scroll. `editLine` was never reached.

## Implementation

`AccountPicker` (compact) on open looks for `closest('[role="dialog"]')`:
- in a dialog: portal into that dialog, `position: absolute`, top/left relative to the dialog's rect (the dialog is
  `fixed` + translated, so it is the containing block); opens upward when there is less room below; clamped inside
  the dialog so `overflow-hidden` does not clip it;
- on the page: `document.body` + `fixed` as before (flip rule now "less room below than above", same result in practice).
Added `data-testid="acc-picker-pop"` on the dropdown.

## Files Changed

- `components/tax/AccountPicker.tsx`
- `components/tax/AccountPicker.dialog.test.tsx` (new)
- `docs/features/weinvoice/test-scenarios.md` (scenario 40)

## API Impact

NONE.

## UI Impact

Voucher detail TK Nợ / TK Có dropdowns become usable; list view unchanged.

## Verification

- Automated: full suite 44 files / 340 tests PASS; new dialog test fails on the old code and passes on the fix.
- tsc (source) and eslint PASS.
- Regression review: non-compact pickers (bulk dialog, rule dialog, posting defaults) untouched; scroll/resize close
  listener unchanged.
- Browser: NOT RUN — scenario 40 on SIT.

## Regression Test

Test file:          components/tax/AccountPicker.dialog.test.tsx
Test case:          inside a dialog: renders the list inside the dialog and a pick reaches onChange
Behavior protected: the voucher-detail account list lives inside the dialog, so picks and typing reach the picker

## Test Evidence

Test result:
[Voucher Detail Account Picker Test Result](../testing/results/weinvoice-journal-voucher-detail-account-picker-test-result-2026-12-04.md)

Final test result:    PASS (automated)
Regression coverage:  PASS

## Known Limitations / Follow-up

- Not checked in a browser yet (dialog edge positioning, wheel scroll) — SIT.
- The 400 px dropdown height is an estimate (same as before); a very short dialog clamps it to the top edge.

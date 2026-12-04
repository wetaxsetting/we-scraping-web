# WeInvoice Auto Journal — Voucher Detail Account Edit (Draft) — Audit

**Date:** 2026-12-04
**Type:** AUDIT / INVESTIGATION
**Current Work Classification:** AUDIT
**Investigation Status:** COMPLETE
**Finding Classification:** BUG — account picker unusable inside the voucher detail dialog
**Approval Status:** APPROVED (user "Sửa luôn", 2026-12-04)
**Implementation Status:** COMPLETE (READY FOR MANUAL COMMIT) — [bug record](../bugs/weinvoice-journal-voucher-detail-account-picker-fix-2026-12-04.md)
**Repository:** wecms-web (`we-scraping-web`)

## Observed Behavior

Thuế & kê khai › Tự động hạch toán, voucher MV1C26TAA-1888 (Mua vào, trạng thái xử lý **Nháp**), opening the voucher
detail (chi tiết HĐ): the line's TK Nợ dropdown opens and lists accounts (e.g. 153 Công cụ, dụng cụ), but choosing one
does not change the line — TK Nợ / TK Có cannot be edited (user screenshot 2026-12-04, As-Is).

## Expected Behavior

To-Be (user screenshot, prototype v1.2): choosing 153 on line 6 sets TK Nợ = 153, the reason column shows "Sửa tay"
(yellow), and a bar "Lưu thành quy tắc? <đối tác> + tên hàng "<item>" → TK 153" appears.

## Scope

Voucher detail modal (`VoucherDetail` in `components/tax/JournalPage.tsx`), its account pickers and the edit handler
it calls; the data-layer call (`lib/api/weinvoice/journal.ts`) as far as the UI needs.

## Initial Evidence

Two screenshots (As-Is / To-Be) from the user, 2026-12-04.

## Investigation Plan

1. Trace the pick in the detail: AccountPicker → `onEdit` → edit map / API call → re-render.
2. Compare with the list view (`LedgerRows`), where edits work, and with the v1.2 spec source.
3. Check the API-mode path (`journal.ts`) for what a line edit sends and whether the response is applied.

## Frontend Trace

- Detail cell: `VoucherDetail` → `accCell` → `AccInput` (`JournalPage.tsx` ~1036) → `AccountPicker` with **`compact`**.
  `disabled={lock}`: a Nháp voucher is not locked, so the picker is enabled (the dropdown opens — matches As-Is).
- `AccountPicker` `compact` renders its dropdown with `createPortal(…, document.body)` at `position: fixed`
  (`components/tax/AccountPicker.tsx`), so it can float over the table's scroll container.
- `VoucherDetail` is wrapped in our shared `Modal` → `components/ui/dialog.tsx` = **Radix `Dialog` (modal)**.
- Pick handler: `AccInput.onChange` → `onEdit([{id, side}], v)` → `editLine` (~line 300) — the same handler the list
  view uses. It already marks the line edited ("Sửa tay", `jn.why_manual`) and sets the learn bar
  (`setLearn`, "Lưu thành quy tắc?") that the To-Be screenshot shows. In the list view (no dialog) editing works.

## Root Cause

A Radix modal dialog treats everything outside its content element as outside the modal. The dropdown is portalled
to `document.body`, i.e. outside the dialog, so:

1. Radix sets `pointer-events: none` on `body` while the dialog is open → the dropdown is visible but its rows do not
   receive clicks (the highlighted row in the As-Is screenshot is the current value 156, not a hover).
2. Radix's focus trap pulls focus back into the dialog → the "Gõ số TK hoặc tên…" search box cannot keep focus, so typing
   does not filter either.
3. Radix also locks scroll outside the dialog → the list cannot be scrolled with the wheel (expected from the same
   mechanism; not observed separately).

So `onChange` never fires and `editLine` is never reached. Everything after the pick already exists.

Root cause of the divergence from the spec: the UI Spec v1.2 prototype uses its own `components/ui/Modal.tsx`
(a plain `createPortal` div, no focus trap / pointer lock), so its body-portalled picker works there. Our port kept the
prototype's `AccountPicker` but runs it inside the shadcn/Radix `Modal`.

Evidence that this is the known Radix behaviour in this repo: `components/shared/DateField.tsx` (~line 280–335)
documents the same problem for its portalled calendar inside a `DialogContent` ("the popover would render visually but
its day buttons would be inert") and works around it.

## Reproduction

Not reproduced in an automated test: jsdom + `fireEvent` ignore `pointer-events` and the project has no
`@testing-library/user-event`. Conclusion based on code tracing and the documented DateField case; confirm in a browser.

## Affected Repositories / Impact

- wecms-web only. API impact: NONE. DB impact: NONE.
- Same picker elsewhere: `BulkModal` uses `AccountPicker` without `compact` (dropdown rendered inside the dialog) → not
  affected. Rule dialog `AccountPicker`s are not `compact` → not affected.

## Recommended Implementation

In `AccountPicker` (compact mode), when the trigger sits inside an open dialog
(`ref.current.closest('[role="dialog"]')`), portal the dropdown **into that dialog element** instead of `document.body`:
it is then inside the modal for pointer events, focus trap and scroll lock. Because `DialogContent` is
`fixed … -translate-x-1/2 -translate-y-1/2` (the transform makes it the containing block for `position: fixed`), position
the dropdown relative to the dialog's rect (top/left minus the dialog's `getBoundingClientRect()`), flip up when there is
no room below, and clamp inside the dialog. Outside a dialog keep today's `document.body` behaviour.

Alternative (DateField pattern): keep the body portal, add `pointerEvents: "auto"` and stop propagation of
pointer/mouse/focus events on the dropdown. Smaller, but it depends on Radix internals (focus trap, scroll lock) and must
be checked for the search box focus and wheel scrolling.

## Required Tests

- Component test: `AccountPicker compact` inside `Modal` → dropdown is a descendant of the `[role="dialog"]` element;
  clicking a row calls `onChange`; typing in the search box filters.
- Regression: list view (no dialog) still portals to body and works; `VatRecon`/journal tests stay green.
- Manual (browser, SIT): voucher detail of a Nháp voucher → pick 153 on a line → TK shows 153, "Sửa tay", learn bar;
  search box takes typing; list scrolls; dropdown near the dialog bottom opens upward.

## Risks

Low; one shared component. Positioning near dialog edges is the part to check by eye.

**Approval:** APPROVED 2026-12-04 (user: "Sửa luôn"). Implementation: [bug record](../bugs/weinvoice-journal-voucher-detail-account-picker-fix-2026-12-04.md).

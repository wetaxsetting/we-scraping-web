# WeInvoice Journal Rule — Searchable Partner Picker

**Date:** 2026-12-04
**Type:** ISSUE
**Status:** READY FOR MANUAL COMMIT
**Implementation Status:** COMPLETE
**Test Status:** PASS (automated); browser NOT RUN
**Approval Status:** APPROVED (user "Sửa luôn", 2026-12-04)
**Repository:** wecms-web (`we-scraping-web`)
**Database Impact:** NONE
**API Impact:** NONE
**Source audit:** [weinvoice-journal-rule-partner-search-audit-2026-12-04](../audits/weinvoice-journal-rule-partner-search-audit-2026-12-04.md)

## Problem

Thuế & kê khai › Tự động hạch toán › "Thêm quy tắc": the Đối tác field is a native `<input list>` + `<datalist>`
(UI Spec v1.1). It cannot be searched by name the way users expect (browser-dependent, not accent-insensitive),
has no "— Any partner —" row, and free text typed into it is saved as `partnerTaxId`, so a rule can silently
match nothing.

## Scope

1. Port `components/tax/PartnerPicker.tsx` from UI Spec v1.2 (`WeInvoice_UI_Source_v1.2.zip`).
2. `JournalPage.tsx` › `RuleModal`: replace the input/datalist with `PartnerPicker`; selecting sets both
   `partnerTaxId` and `partnerName`; clearing sets both to `undefined`.
3. Locale key `jn.partner_empty` (VI/EN/KO) for the empty list — spec reused `jn.picker_empty`
   ("No matching account"), which names the wrong thing.
4. Tests.

## Out of Scope

Rule matching logic, API, DB, other pickers.

## Root Cause

Verified in the audit: the v1.2 `PartnerPicker` was never ported, so the dialog kept the v1.1 `<input list>` +
`<datalist>`, and its `onChange` stored any typed text as `partnerTaxId`.

## Implementation

- `PartnerPicker` ported from the v1.2 source with small changes: `̀-ͯ` escape instead of literal combining
  marks; `testId` / `data-value` on the button; × also shown for a saved tax ID not in the list (shown as the raw
  tax ID); Enter calls `preventDefault`; empty list uses new key `jn.partner_empty` (spec reused `jn.picker_empty` =
  "no matching **account**").
- `RuleModal`: field wrapper is a `<div>` instead of `<label>` (a label forwards clicks inside the open list to the
  button and would close it). `onChange` sets `partnerTaxId` and `partnerName` together; a saved partner that no longer
  has invoices is prepended to the list with its stored name so it stays visible.

## Files Changed

- `components/tax/PartnerPicker.tsx` (new)
- `components/tax/PartnerPicker.test.tsx` (new)
- `components/tax/JournalPage.tsx` (import + Đối tác field)
- `locales/vi.json`, `locales/en.json`, `locales/ko.json` (`jn.partner_empty`)
- `docs/features/weinvoice/test-scenarios.md` (scenario 39)

## API Impact

NONE.

## UI Impact

Rule dialog Đối tác field only: searchable dropdown as in UI Spec v1.2.

## Integration Impact

NONE.

## Verification

- Automated: `npx vitest run` 43 files / 338 tests PASS; new `PartnerPicker.test.tsx` 8/8 PASS.
- Lint (changed files) PASS; tsc 0 source errors (only stale `.next/types` noise, pre-existing).
- Regression review: `AccountPicker` and the rest of `RuleModal` untouched; save path (`partnerTaxId` trim,
  `partnerName` fallback to `names`) unchanged; direction change still clears both fields.
- Manual / browser: NOT RUN (needs backend login) — scenario 39 on SIT.

## Test Evidence

Test result:
[Journal Rule Partner Picker Test Result](../testing/results/weinvoice-journal-rule-partner-picker-test-result-2026-12-04.md)

Final test result:    PASS (automated)
Regression coverage:  PASS

## Known Limitations / Follow-up

- Not checked in a browser yet (SIT).
- The list only holds partners seen in this tax ID's invoices/rules (spec note "{n} đối tác có hoá đơn của MST này").

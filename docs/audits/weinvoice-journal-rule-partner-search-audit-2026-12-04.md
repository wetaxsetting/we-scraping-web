# WeInvoice Journal Rule — Partner Picker Search — Audit

**Date:** 2026-12-04
**Type:** AUDIT / INVESTIGATION
**Current Work Classification:** AUDIT
**Finding Classification:** ISSUE — UI Spec v1.2 component not ported (plus a small input defect, below)
**Investigation Status:** COMPLETE
**Approval Status:** APPROVED (user "Sửa luôn", 2026-12-04)
**Implementation Status:** COMPLETE (READY FOR MANUAL COMMIT) — [weinvoice-journal-rule-partner-picker-2026-12-04](../issues/weinvoice-journal-rule-partner-picker-2026-12-04.md)
**Repository:** wecms-web (`we-scraping-web`)

## Observed Behavior

Thuế & kê khai › Tự động hạch toán › "Thêm quy tắc" (`jn.rule_add`): the **Đối tác** (Partner) field is a plain
dropdown listing every partner (tax ID + name). The user cannot type to search (screenshot 2026-12-04, wetax SIT).

## Expected Behavior

To-Be (user screenshot): the Partner field opens a list with a search box "Type tax ID or partner name…",
first option "— Any partner —", filtering by tax ID or name.

## Scope

The partner field of the add/edit journal rule dialog in `components/tax/JournalPage.tsx`.

## Initial Evidence

- i18n key `jn.rule_add` used only in `components/tax/JournalPage.tsx`.

## Investigation Plan

1. Find how the partner field is rendered and where its options come from.
2. Check whether a searchable select component already exists in the repo.
3. Recommend the change; stop for approval.

## Findings

- `components/tax/JournalPage.tsx` (`RuleModal`, ~line 947) renders the partner as a native
  `<input list="jn-partners">` + `<datalist>` whose option **value is the tax ID** and label the name.
  The dark popup in the As-Is screenshot is the browser's datalist popup. Its filtering is browser-defined
  (not accent-insensitive, no "Any partner" row, no styling).
- **Defect:** `onChange` writes whatever is typed straight into `partnerTaxId`. Typing a name
  (e.g. "Samsung") stores `partnerTaxId = "Samsung"`; the rule then matches no invoice and nothing warns
  the user (the duplicate / validity checks do not verify the tax ID is a known partner).
- The To-Be screenshot is PO UI Spec **v1.2**: `docs/WeInvoice_UI_Spec_v1.2/WeInvoice_UI_Source_v1.2.zip` ›
  `weinvoice-web/components/tax/PartnerPicker.tsx` (new in v1.2, 87 lines; change list
  `00_THAY_DOI_v1.1_v1.2.md` mục E). It is a button + popover with a search box ("Type tax ID or partner
  name…", key `jn.partner_search`), "— Any partner —" (`jn.r.any_partner`), accent-insensitive filter on
  tax ID or name, Enter picks the first match, Esc closes, X clears. v1.2 `JournalPage` uses it as
  `<PartnerPicker value={r.partnerTaxId ?? ""} onChange={(v) => set({ partnerTaxId: v || undefined })} partners={partners} width={300} />`.
- Its sibling `AccountPicker.tsx` (same v1.2 change) is already ported here; `PartnerPicker` was not.

## Root Cause

The v1.2 `PartnerPicker` was not ported; the screen still uses the v1.1 native datalist.

## Recommended Implementation

1. Port `components/tax/PartnerPicker.tsx` from the v1.2 source zip (adapt imports/tokens to this repo).
2. In `RuleModal` replace the `<input list>` + `<datalist>` with `PartnerPicker`; on change set
   `partnerTaxId` and `partnerName` (`names.get(id)`), keep `data-testid="rule-partner"` for tests.
3. i18n keys `jn.partner_search` and `jn.r.any_partner` already exist in `locales/vi.json` and `en.json`.
4. Tests: filter by tax ID, by name without accents, "Any partner" clears, typed text never becomes a tax ID.

- Affected repositories: wecms-web only. API / DB impact: NONE (partners come from vouchers + rules already loaded).
- Risk: low; one dialog.

**Approval:** APPROVED 2026-12-04 (user: "Sửa luôn"). Implementation: [issue record](../issues/weinvoice-journal-rule-partner-picker-2026-12-04.md).

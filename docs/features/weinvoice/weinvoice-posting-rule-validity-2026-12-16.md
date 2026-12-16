# WeInvoice: Posting Rule Validity, Default Account Versions, Journal Rules Page (UI Spec v1.4 F4–F8)

**Date:** 2026-12-16
**Type:** FEATURE
**Current Work Classification:** FEATURE
**Status:** READY FOR MANUAL COMMIT
**Approval Status:** APPROVED (user, 2026-12-16: chose "Quy tắc định khoản F4–F8")
**Implementation Status:** COMPLETE (web) · **Test Status:** PASS (Vitest / tsc / eslint; browser not run) · **Depends on:** backend V7 DB script (READY FOR DBA)
**Repository:** wecms-web (`we-scraping-web`) — backend counterpart: `wecms-api/docs/features/addon-service/weinvoice/weinvoice-posting-rule-validity-2026-12-16.md` (backend repository)

## Purpose

UI Spec v1.4 `00_THAY_DOI_v1.3_v1.4.md` §F4–F8 (file 02 §3.25):

- **F4** column **Hiệu lực** ("dd/mm/yyyy → nay", tags Hết hiệu lực / Sắp áp dụng) + filter Đang áp dụng (default) · Sắp
  áp dụng · Hết hiệu lực · Mọi hiệu lực, relative to the viewed period.
- **F5** rule dialog: 1. Điều kiện · 2. Hạch toán · **3. Hiệu lực** (Từ ngày – Đến ngày) · 4. Xem trước; duplicate warning
  only when periods overlap.
- **F6** editing a used rule asks "Áp dụng từ ngày …" (recommended) / "Sửa cho mọi thời gian".
- **F7** default accounts inside the rules panel ("Mặc định — khi không khớp quy tắc nào"), versions chosen by buttons
  ("Từ đầu → 31/10/2026 · 01/11/2026 → nay"); edit asks "Áp dụng từ ngày …" / "Sửa cho khoảng hiệu lực đang chọn".
- **F8** new page **Quy tắc định khoản** `/tax/journal-rules/`, indented sub-item under "Tự động hạch toán": "← Tự động
  hạch toán", period picker (Tháng / Quý / Năm; opening from the link keeps the period), full-page table 20 rows / page, all
  actions, default-account block.

## Scope

`components/tax/*` (journal page panel, rule dialog, new rules page), `app/(dashboard)/tax/journal-rules/`, nav,
`lib/api/weinvoice/journal*`, locales VI/EN/KO, tests.

## Out of Scope

Backend rules (backend record); account system (A–C, G5).

## Database Impact

None on this side (backend declares it).

## Testing Plan

Vitest: validity column + filter by period, dialog step 3 + date validation, apply-from question on used rules, default
versions selector + edit question, new page paging 20 and period kept from the link, API wire mapping.

## Implementation

- **Data layer** (`lib/api/weinvoice/journal.ts`): `JournalRule` + `validFrom`, `validTo`, `used`; wire `valid_from` /
  `valid_to` / `apply_from`; `saveRule(p, r, id, applyFrom?)`; helpers `validityOf` (active · upcoming · expired vs the
  period), `validOn`, `periodsOverlap`, `addDays`; `ruleMatches` (preview) skips lines of invoices outside the rule period.
  `lib/api/weinvoice/ledger.ts`: `DefaultVersion`, `listDefaultVersions`, `saveDefaultVersion(taxId, versionFrom, d, applyFrom?)`.
- **F4** `RulesPanel`: column **Hiệu lực** ("dd/mm/yyyy → nay", "Từ đầu → …", tag Hết hiệu lực / Sắp áp dụng), filter
  Đang áp dụng (default) · Sắp áp dụng · Hết hiệu lực · Mọi hiệu lực; "Không có quy tắc khớp bộ lọc".
- **F5** rule dialog: 1. Điều kiện · 2. Hạch toán · **3. Hiệu lực** (Hiệu lực từ ngày – Đến ngày, "Để trống = không giới hạn.
  Căn cứ: ngày lập hoá đơn.", end < start blocks saving) · 4. Xem trước; duplicate warning only when periods overlap.
- **F6** saving a **used** rule whose conditions / accounts changed opens `ApplyFromModal`: "Áp dụng từ ngày" (date
  defaults to the period start, must be after the rule start and inside its period) or "Sửa cho mọi thời gian"; only dates /
  on-off or an unused rule → saved directly.
- **F7** `DefaultsBlock` (new) inside the rules panel: "Mặc định — khi không khớp quy tắc nào", one button per version
  ("Từ đầu → 31/10/2026 · 01/11/2026 → nay"; opens on the version valid on the period end), edit → "Áp dụng thay đổi tài
  khoản mặc định thế nào?" (Áp dụng từ ngày / Sửa cho khoảng hiệu lực đang chọn), "Khôi phục mặc định". The separate
  defaults card of the journal screen is removed.
- **F8** page `/tax/journal-rules` (`JournalRulesPage`): "← Tự động hạch toán" (keeps the period), title "Quy tắc định khoản",
  "Xem quy tắc áp dụng cho kỳ:" Tháng / Quý / Năm (opens on `?kind=&n=&year=` from the link), full-page table 20 rows / page,
  every action, the defaults block. Nav: sub-item **Quy tắc định khoản** indented under Tự động hạch toán (`NavItem.sub`).
  The panel on the journal screen links to it ("Quy tắc định khoản →"); the journal screen reads the same query back.
- "Lưu thành quy tắc" from a hand edit: valid from the first day of the period on screen (§3.25).
- Labels: the v1.4 source keys copied verbatim (`jr.*`, `jn.go_rules`, `nav.i.journal_rules`, updated `jn.r.warn_dup`) VI / EN / KO.

Note: the rules page loads the period through `useJournal` (same call as the journal screen), so opening it also saves Nháp
vouchers for invoices of the period without one — as opening the journal screen does.

## Files Changed

- `components/tax/JournalPage.tsx` (panel, dialog, removed defaults card, period query), new `components/tax/DefaultsBlock.tsx`,
  new `components/tax/JournalRulesPage.tsx`, new `app/(dashboard)/tax/journal-rules/page.tsx`
- `lib/api/weinvoice/journal.ts`, `lib/api/weinvoice/ledger.ts`, `lib/weinvoice/nav.ts`, `components/layout/Sidebar.tsx`
- `locales/vi.json`, `locales/en.json`, `locales/ko.json`
- Tests: new `components/tax/JournalRules.validity.test.tsx` (10); `lib/api/weinvoice/journal.api.test.ts` (wire shape + 3 fields)

## API Impact

Consumes `POST /rules` (`valid_from`, `valid_to`, `apply_from`), `RuleView.valid_from/valid_to/used`,
`GET/PUT /ledger/posting-default-versions` (backend record).

## Verification

### Automated Tests

`npx vitest run`: **50 files, 371 tests, all pass** (10 new: validity of a rule vs the period, overlap, preview by issue date,
period query both ways, version label / selection, VI/EN/KO keys; panel: column + default filter + link + version buttons;
used rule → "Áp dụng từ ngày" → body `apply_from`; unused rule saved in place; rules page 20 rows + pager). `npx tsc --noEmit`
clean (stale `.next/types` only). `eslint` clean on changed files (1 pre-existing error in untouched `lib/i18n/LocaleProvider.tsx`).

### Manual Verification

**Not run in a browser** — needs the backend with the V7 DB script applied and a real login.

## Result

READY FOR MANUAL COMMIT (after the backend DB script).

## Test Evidence

[weinvoice-posting-rule-validity-web-test-result-2026-12-16.md](../../testing/results/weinvoice-posting-rule-validity-web-test-result-2026-12-16.md)

## Known Limitations / Follow-up

- Browser check at 375 / 1440 pending.
- Command palette has no hint text for the new page (`pal.hint.journal_rules` not in the spec).

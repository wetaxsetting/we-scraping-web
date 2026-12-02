# WeInvoice — UI Spec v1.2 Gaps Found Against the Prototype — Fix (Web)

**Date:** 2026-12-02
**Type:** BUG FIX
**Current Work Classification:** BUG
**Status:** READY FOR MANUAL COMMIT
**Repository:** we-scraping-web
**Approval Status:** APPROVED (user, 2026-12-02: "Sửa F1, F3, F4", then "sửa tất cả phù hợp vs prototype")
**Implementation Status:** COMPLETE
**Test Status:** PASS

Evidence: audit `we-scraping-api/docs/audits/modules/weinvoice-v1-2-full-recheck-against-prototype-audit-2026-12-02.md`.
API side: `we-scraping-api/docs/bugs/weinvoice-v1-2-prototype-gaps-fix-2026-12-02.md`.

## Problem

The audit found 17 places where the built WeInvoice differs from UI Spec v1.2 / its prototype. The user approved
fixing them to match the prototype.

## Scope (web side)

| Item | Planned change |
|---|---|
| F3 | Item import "update": a column absent from the file keeps the stored value (type, VAT rate…) instead of resetting it (`lib/api/weinvoice/ledger.ts`) |
| F4 | Item import: rows the server rejects are shown in the result with their errors, not dropped |
| F2 | Items screen footer shows the item change history |
| F7 | Item import accepts MISA type names "Vật tư hàng hoá" (goods) and "Chỉ là diễn giải" |
| D1 | Items hover list: every line, numbered i/n, with the line kind (as the prototype `ItemsCell`) |
| D2 | Items popup: reconciled line tax, tax-mismatch warning, CK % fallback |
| D4 | Totals / KPIs: foreign-currency invoice without a rate flagged, not counted 1:1 |
| J3 | Journal: kind chip on each voucher header (`jn.kind.<caseKey>`) |
| J4 | Journal recon totals: LTSuat sum row |
| J5 | Journal recon per rate: ⚠ when XML tax ≠ base × rate (`jn.vat.xml_self`) |

API-only items (F1, F5, F6, D3, D5) are in the API record.

## Out of Scope

J1 (TT133), J2 (MST status — prototype data is simulated), M2 (MISA import check). See the API record.

## Database Impact

NONE (no SQL in this repository).

## Testing Plan

Vitest next to each changed module; `npx vitest run`, `npx tsc --noEmit`.

## Root Cause (verified)

| Item | Cause |
|---|---|
| F1 | Account import sent `active: true` / a default nature even when the column was absent |
| F3 | `parseImport` defaulted type to goods and VAT to "" and the group to the type's default for existing items |
| F4 | `applyImport` returned only `saved`; server `rows[].errors` were dropped |
| F2 | Footer read `it.history`, never filled; `itemHistory()` unused |
| F7 | `TYPE_FROM` had no MISA names |
| D1 | `ItemsCell` tooltip showed the 3 preview names only |
| D2 | Popup line tax from XML / amount × rate; warning only on the total |
| D4 | `toVnd` treated a missing rate as 1 |
| J3–J5 | Kind chip, LTSuat row and XML self check not rendered (API fields missing) |

## Implementation

- **F1** `lib/api/weinvoice/ledger.ts` `parseAccountImport()` (absent column / unknown cell → `undefined`, i.e. keep
  stored); `components/tax/AccountsPage.tsx` uses it (local `NATURE_FROM_VI` removed).
- **F3** `ledger.ts` `parseImport`: duplicate / skip check first; in update mode type, group, VAT rate, tax reduction,
  unit, name, descriptions and status fall back to the stored item (absent column **and** empty cell); a new row still
  takes its type defaults.
- **F4** `applyImport` returns `{saved, failed}`; `components/catalog/ItemsPage.tsx` import dialog marks refused rows
  "Lỗi" with the reason, stays open with a red summary (`cat.import_partial`, new in VI/EN/KO) and an error toast.
- **F2** `ItemsPage` item form loads `itemHistory()`; footer "Cập nhật lần cuối {d}" with the last 8 entries as tooltip.
- **F7** `TYPE_FROM`: "Vật tư hàng hoá" → goods, "Chỉ là diễn giải" → service (only type of the 5 in §3.17 without an
  inventory account — closest fit).
- **D1** `components/invoices/ItemsCell.tsx`: first hover loads the invoice detail once (API mode, row without lines;
  retries on a later hover after a failure); tooltip lists every line `i/n` with its kind. List query unchanged.
- **D2** `ItemsCell`: warning from the backend `vat` verdict (`abnormal` or `ok_total = false`), else the old total
  check; CK falls back to `discount_rate %`. `invoices.ts` maps `tax_xml`, `discount_rate`, `vat` → `vatCheck`;
  `lib/weinvoice/types.ts` optional fields. `it.diff` wording as the prototype.
- **D4** `invoices.ts` `toVnd` = 0 without a rate, `totalsByCurrency` counts `missingRate`, wire `missing_rate`
  mapped; `components/invoices/InvoiceTotals.tsx` shows `inv.fx_missing_n`.
- **J3/J4/J5** `lib/api/weinvoice/journal.ts` maps `tax_pct`, `ok_sum`; `components/tax/JournalPage.tsx`: kind chip
  `jn.kind.<caseKey>`, 4th recon row `jn.vat.t.sum` (✓ / ✗ / —), ⚠ `jn.vat.xml_self` when |XML tax − base × rate| >
  unit. `StateCell`, `VatRecon` exported for tests.

## Files Changed

`components/catalog/ItemsPage.tsx`, `components/tax/AccountsPage.tsx`, `components/tax/JournalPage.tsx`,
`components/invoices/ItemsCell.tsx`, `components/invoices/InvoiceTotals.tsx`, `lib/api/weinvoice/ledger.ts`,
`lib/api/weinvoice/invoices.ts`, `lib/api/weinvoice/journal.ts`, `lib/weinvoice/types.ts`, `locales/{vi,en,ko}.json`
(`cat.import_partial` new, `it.diff` text). Tests: `ledger.api.test.ts`, `CatalogPages.test.tsx`,
`InvoiceScreenV12.test.tsx` (D1 changes its expected tooltip on purpose), `invoices.v12.api.test.ts`,
`journal.api.test.ts`, new `ItemsCell.taxRecon.test.tsx`, `JournalPage.vatRecon.test.tsx`,
`invoices.taxRecon.api.test.ts`.

Not part of this fix (other uncommitted work in the tree): `.env.example`, `.idea/`, `ConnectionsPage(.test)`,
`sync.ts`, `sync.api.test.ts`, the `conn.count` locale lines.

## API Impact

Consumes the new backend fields (`vat`, `items[].tax_xml`, `items[].discount_rate`, `by_currency[].missing_rate`,
journal `tax_pct`, `ok_sum`, error `WBE3048`); falls back to the old behaviour when an older backend omits them.

## UI Impact

As listed in Implementation; no new screens.

## Database Impact

NONE (frontend). Backend record: `we-scraping-api/docs/bugs/weinvoice-v1-2-prototype-gaps-fix-2026-12-02.md` (no SQL).

## Verification

### Automated Tests

- `npx vitest run` → 42 files, 330 / 330 PASS. `npx tsc --noEmit` → 0 errors in source (44 errors only in the stale
  generated `.next/types/validator.ts`, pre-existing build cache). `npx eslint` on the changed files → clean.
- Result: PASS

### Regression Test

Test files: `lib/api/weinvoice/ledger.api.test.ts` (F1, F3, F4, F7), `components/catalog/CatalogPages.test.tsx` (F2, F4),
`components/invoices/ItemsCell.taxRecon.test.tsx` (D1, D2, D4), `lib/api/weinvoice/invoices.taxRecon.api.test.ts` (D2, D4),
`components/tax/JournalPage.vatRecon.test.tsx` (J3–J5), `journal.api.test.ts` (J4/J5 wire).
Behavior protected: imports never overwrite stored values for absent columns; refused rows are shown; history shown;
reconciled tax + warning; missing-rate exclusion; journal recon rows. F1/F3/F4/F7/F2 tests failed on the HEAD code
(files swapped back and compared); D/J tests fail by construction (new fields / test ids).

### Manual Verification

- Environment: LOCAL — NOT RUN (UI not opened in a browser; needs the backend with V5 / V6 applied).

## Test Evidence

Test result:
[v1.2 Prototype Gaps Fix — Web Test Result](../testing/results/weinvoice-v1-2-prototype-gaps-web-test-result-2026-12-02.md)

Final test result:    PASS
Regression coverage:  PASS

## Result

Fixed in code; READY FOR MANUAL COMMIT.

## Known Limitations / Follow-up

- J1 (TT133 regime), J2 (MST status at invoice date — prototype data is simulated), M2 (MISA import check) not done.
- UI not verified in a browser.

# WeInvoice — Auto Journal rebuilt per UI Spec v1.2 (part E) — Web

**Date:** 2026-12-02
**Type:** FEATURE
**Current Work Classification:** FEATURE
**Status:** READY FOR DBA
**Repository:** we-scraping-web
**Approval Status:** NOT REQUIRED (user, 2026-12-02: "vậy dev phần này giúp t" + PO mail: "3. Auto Journal (rebuilt): saved vouchers, item-level posting & rules, VAT reconciliation, MISA import files")
**Implementation Status:** COMPLETE (code + automated tests) — waiting on the backend DB scripts (V5, V6) and a run against a real backend
**Test Status:** PASS (automated) · NOT RUN (browser against a real backend)

Backend counterpart (owns the rules, the vouchers, the export files and the SQL):
`we-scraping-api/docs/features/addon-service/weinvoice/weinvoice-auto-journal-v1-2-2026-12-02.md`.
Source: UI Spec v1.2 §E (`00_THAY_DOI_v1.1_v1.2.md`), `02_Yeu_cau_nghiep_vu.md` §3.9, §3.13–3.15, §3.18; reference UI
`components/tax/JournalPage.tsx` (v1.2 layout) with a stubbed data layer.

## Purpose

Replace the v1.0 mock journal (one proposal per invoice, nothing saved) with the v1.2 screen on top of the backend:
saved vouchers, item-level posting, rules, VAT reconciliation, import files.

## Requirement (web share)

- Screen per spec §3.9d: period + Mua / Bán tabs, KPIs, "Gộp theo TK" / "Từng dòng hàng" table, search + filters
  (view only), voucher detail popup (edit accounts per line / several lines / whole invoice, line class, rate, VAT source,
  approve & next, re-propose), rules panel (list, ↑↓, enable, duplicate, add / edit with preview), "Xử lý lại ▾",
  "Nhập vào ▾" (general / MISA / FAST), Bảng kê.
- Account cells use `AccountPicker` (active leaf accounts of the MST chart — parts F–G).
- Excel / ZIP built by the backend; the browser only saves the file.
- API mode only (mock mode: "needs the server", like the catalogue screens).

## Current System Behavior

`components/tax/JournalPage.tsx` + `lib/api/weinvoice/journal.ts` — v1.0 mock (in-memory proposal, browser-side rules).

## Implementation

- `lib/api/weinvoice/journal.ts` — rewritten for API mode: wire types → screen types (`toVoucher`, `toView`), per-period
  cache + `useJournal` hook, `openJournal` (`POST /open`, drafts proposed and saved by the server), voucher edits
  (`editVoucher`, `setLineClass`, `setVoucherRate`, `setVatSrc`, `unlockVoucher`, `removeVoucher` — each replaces only that
  voucher in the cache), `setVoucherStatus`, `bulkSetAccount`, `reprocess`, rules (`listRules`, `saveRule`, `setRuleEnabled`,
  `moveRule`, `duplicateRule`, `removeRule`), client-side `ruleMatches` / `ruleInsertAt` for the rule preview, and
  `exportJournal` (server file; `generic` sent as `general`; voucher count from `X-Voucher-Count`; reload after import
  formats only). Mock mode → `WBE3000` ("needs the server"), like the catalogue screens.
- `lib/api/weinvoice/http.ts` — `wiDownload` also returns the response headers (lower-cased).
- `components/tax/JournalPage.tsx` — v1.2 screen ported from the reference UI onto the data layer above: period + Mua / Bán,
  KPIs, grouped / per-line table, filters, voucher popup (accounts per line / several lines / whole invoice, line class,
  rate, VAT source, approve & next, re-propose, unlock), rules panel + rule modal (preview, learn-from-edit suggestion),
  "Xử lý lại ▾", export menu (Bảng kê / general / MISA / FAST; skips source-changed, missing-rate and exported vouchers
  unless chosen). Account cells use the chart of accounts from `ledger.ts` (active leaf accounts only). Server errors go
  through `guarded` (toast `jn.err`).
- `locales/{vi,en,ko}.json` — journal keys from the reference UI + `jn.err`, `jn.exported_vouchers`, `inv.fx_missing_n`.

## Files Changed

`components/tax/JournalPage.tsx`, `lib/api/weinvoice/journal.ts`, `lib/api/weinvoice/http.ts`,
`lib/api/weinvoice/journal.api.test.ts` (new), `locales/vi.json`, `locales/en.json`, `locales/ko.json`,
`docs/features/weinvoice/README.md` (route row).

## API Impact

Consumes the backend journal endpoints (`/api/v1/weinvoice/companies/{mst}/journal/*`) — contract in the backend
`interface-specification.md` §"Auto journal".

## Database Impact

NONE (frontend) — database dependency only: backend scripts V5 (chart of accounts) and V6 (`winv_jrnl_rule`,
`winv_jrnl_vchr`), see the backend record.

## Verification

### Automated Tests

- Test: `journal.api.test.ts` 11 / 11; whole suite `npx vitest run` 39 files / 303 tests; eslint clean on the changed files;
  `tsc` clean outside stale `.next/types`.
- Result: PASS

### Manual Verification

- Environment: LOCAL
- Steps: none — no backend with V5 / V6.
- Result: NOT RUN

## Test Evidence

Test result:
[WeInvoice Auto Journal v1.2 (web) — Test Result](../../testing/results/weinvoice-auto-journal-v1-2-web-test-result-2026-12-02.md)

Final test result: PASS (automated) · UI NOT RUN

## Result

Screen and data layer done for API mode. Waiting on the backend DB scripts and a browser check against a real backend.

## Known Limitations / Follow-up

- UI not run in a browser (needs backend + V5 / V6).
- MST status at invoice date column stays empty (no data source — see backend record).
- FAST export = general format until the PO sends the template.

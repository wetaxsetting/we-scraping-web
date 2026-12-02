# WeInvoice — Chart of Accounts and Item Catalogue per UI Spec v1.2 (parts F–G) — Web

**Date:** 2026-12-02
**Type:** FEATURE
**Current Work Classification:** FEATURE
**Status:** IN PROGRESS
**Repository:** we-scraping-web
**Approval Status:** NOT REQUIRED (user, 2026-12-02: "vậy dev phần này giúp t" + PO mail: "4. New Catalog screens: Chart of Accounts · Items · Item Groups · Units")
**Implementation Status:** COMPLETE (code + automated tests) — waiting on the backend DB script (V5) and a run against a real backend
**Test Status:** PASS (automated) · NOT RUN (browser against a real backend)

Backend counterpart (owns the endpoints, the Excel files and the SQL):
`we-scraping-api/docs/features/addon-service/weinvoice/weinvoice-ledger-catalog-v1-2-2026-12-02.md`.
Source: UI Spec v1.2 (PO, 27/11/2026) — engine repo `docs/WeInvoice_UI_Spec_v1.2/00_THAY_DOI_v1.1_v1.2.md` §F–G,
`02_Yeu_cau_nghiep_vu.md` §3.16 (Hệ thống tài khoản), §3.17 (VTHH · Nhóm VTHH · Đơn vị tính), reference UI source
`WeInvoice_UI_Source_v1.2.zip` (`components/tax/AccountsPage.tsx`, `components/tax/AccountPicker.tsx`,
`components/catalog/{ItemsPage,UnitsPage,GroupsPage,shared}.tsx`, `lib/api/{accounts,catalog}.ts`). Part E
(auto-journal rebuild) is a separate step of the same request and reuses `AccountPicker` and the chart loaded here.

> **Docs-first note (honest):** this web record was written after the web code of this step started; the cross-repo
> plan and scope were recorded first in the backend record above (same date). Recorded here so the deviation is
> visible, per CLAUDE.md §2a.

## Purpose

v1.2 turns the four "Danh mục" screens from roadmap pages (ComingSoon, nav badge P5) into MVP screens. Each managed MST
has its own chart of accounts and item catalogue, stored on the server per (user, MST).

## Requirement (web share)

| Spec | Web |
|---|---|
| §3.16 chart tree (parent/child), nature, track object, EN/KO names, stop/resume (cascade), delete rules, import from Excel, export, restore TT99 | `components/tax/AccountsPage.tsx` |
| §3.17 items: type picker, code = group prefix + 5 digits, default accounts by type (hand-edited kept on type change, highlighted), units + conversions, bulk edit, import / export, duplicate | `components/catalog/ItemsPage.tsx` |
| §3.17 groups: code, name, prefix, item count; no delete while used | `components/catalog/GroupsPage.tsx` |
| §3.17 units: name, aliases on invoices, usage count, suggestions from invoice lines | `components/catalog/UnitsPage.tsx` |
| Account dropdown limited to active leaf accounts | `components/tax/AccountPicker.tsx` (also used by part E) |
| A3 nav: catalog group | `lib/weinvoice/nav.ts` phase P5 → MVP |

## Current System Behavior (before)

The four routes `/tax/accounts`, `/tax/items`, `/tax/item-groups`, `/tax/units` rendered `ComingSoon`; nav marked them P5.

## Implementation

- **Data access** `lib/api/weinvoice/ledger.ts` — API only (mock mode answers `WBE3000`, the screens say the catalogue
  needs the server). Keeps the MST's chart + catalogue in a cache loaded by `useLedger(taxId, {catalog})`
  (`useSyncExternalStore`), so the screens read synchronously as in the prototype; every write re-reads what it changed.
  Wire mapping once at the boundary: `accEdited` record ↔ key list (values are the server's `ACC_KEYS`, e.g. `revAcc`),
  conversion `rate` string → number, unit ids are assigned by the server (client ids are sent as `""`).
- **Excel**: the prototype wrote workbooks in the browser (`XLSX.writeFile`) — forbidden here. Lists and import templates
  are built by the backend (`GET /ledger/accounts/export[?template]`, `POST /catalog/items/export {ids}`,
  `GET /catalog/units/export`) and saved with `downloadBlob`. The item export sends the ids **of the rows on screen in
  their order** (filters + sort), so the file equals the view. Reading an uploaded file stays client-side (`readXlsxQuiet`).
- **Screens** ported from the prototype v1.2 (scratch scripts, then hand-fixed): page shell + `LedgerGate`
  (no MST / needs server / load failed + retry / loading) in `components/catalog/shared.tsx`; all mutations async through
  `guarded()` (error toast, no stuck busy state); save buttons disabled while saving; item form validates locally first
  (`validateItem`) and shows server field errors on the form; quick-add unit from the item form waits for the server id.
- Web components replace the prototype ones (`PageLayout`/`PageHeader`/`Pagination`/`SearchInput` default exports,
  `LabeledCheckbox`, `useDialog`, `Modal`, `Popover`, `Select`); prototype button variant `secondary` → web `brand`,
  sizes `md` / `wb-sm`.
- Routes `app/(dashboard)/tax/{accounts,items,item-groups,units}/page.tsx` render the screens; nav phase → MVP.
- Locales VI/EN/KO: `cat.no_company`, `cat.need_server`, `cat.load_failed`, `cat.retry`, `cat.err.group_required`,
  `cat.err.type_invalid`, `cat.err.vat_invalid`, `cat.err.rdc_invalid` (server error keys without a label before).

## Files Changed

`lib/api/weinvoice/ledger.ts` (new) · `components/catalog/{shared,ItemsPage,UnitsPage,GroupsPage}.tsx` (new) ·
`components/tax/{AccountsPage,AccountPicker}.tsx` (new) · `app/(dashboard)/tax/{accounts,items,item-groups,units}/page.tsx` ·
`lib/weinvoice/nav.ts` · `locales/{vi,en,ko}.json` · tests `lib/api/weinvoice/ledger.api.test.ts`,
`components/catalog/CatalogPages.test.tsx` (new).

## API Impact

Consumes the endpoints listed in the backend record (`/api/v1/weinvoice/companies/{mst}/ledger/*`, `/catalog/*`,
including the three Excel endpoints added for this screen set). No change to existing endpoints.

## UI Impact

Four new MVP screens under Thuế → Danh mục; nav badges no longer say P5.

## Database Impact

NONE (frontend) — database dependency only: the backend's manual DBA script V5 (`winv_*` chart / catalogue tables),
see the backend record. The screens show "load failed" until it is applied in the target environment.

## Integration Impact

Part E (auto-journal) will post to the chart and the posting defaults stored here.

## Verification

### Automated Tests

- `npx vitest run lib/api/weinvoice/ledger.api.test.ts components/catalog` — PASS, 12/12.
- `npx vitest run` (whole suite) — PASS, 38 files / 292 tests.
- `tsc --noEmit` — PASS for app code (only pre-existing stale `.next/types/validator.ts` entries for removed WeCMS routes).
- `eslint` on the changed files — PASS (0 errors, 0 warnings).

### Test Scenarios

| Scenario | Result |
|---|---|
| Items list: only active, sorted by code | PASS (test) |
| Export sends exactly the on-screen ids in screen order | PASS (test) |
| Server field error (duplicate code) shown on the form, form stays open | PASS (test) |
| New unit posted with empty id (server numbers it) | PASS (test) |
| Groups list shows prefix sample + item count | PASS (test) |
| Mock mode → "needs the server", no request | PASS (test) |
| Wire mapping (accEdited, conversion rate, unit names), mock mode WBE3000, Excel download name from Content-Disposition | PASS (test) |

### Manual Verification

- Environment: none — NOT RUN. Needs a backend with V5 applied; the local engine DB does not have it and the AI does not
  run shared-environment SQL.

## Test Evidence

Test result:
[WeInvoice Catalogue Screens v1.2 (web) — Test Result](../../testing/results/weinvoice-ledger-catalog-v1-2-web-test-result-2026-12-02.md)

Final test result:    PASS (automated) · UI NOT RUN · DB BLOCKED (backend V5)
Regression coverage:  NOT APPLICABLE (new feature) — full suite unchanged and green

## Result

Pending — part E of the same request is still in progress.

## Known Limitations / Follow-up

- Not run in a browser against a real backend (see Manual Verification).
- The test for "duplicate code" needed a chart containing every default account: with a thin chart the form blocks the
  save locally (`jn.acc_missing`) — correct behaviour, noted so nobody "fixes" it.

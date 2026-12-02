# WeInvoice Auto Journal v1.2 (web) — Test Result

**Date:** 2026-12-02
**Type:** TEST RESULT
**Status:** PASS (automated) · UI NOT RUN
**Repository:** we-scraping-web
**Related Record:** [weinvoice-auto-journal-v1-2-2026-12-02](../../features/weinvoice/weinvoice-auto-journal-v1-2-2026-12-02.md)

## Scope

Web share of UI Spec v1.2 part E: `components/tax/JournalPage.tsx` (v1.2 screen) and its data access
`lib/api/weinvoice/journal.ts` (wire mapping, per-period cache, server actions, server-built export files), plus
`wiDownload` returning response headers (`X-Voucher-Count`). Backend side:
`we-scraping-api/docs/testing/results/weinvoice-ledger-catalog-auto-journal-v1-2-api-test-result-2026-12-02.md`.

## Environment

LOCAL (Windows, `node_modules`). No dev server, no backend.

## Code / Build Under Test

Branch: `scraping-data` · Commit: NOT COMMITTED · API URL/environment: none (mocked axios transport in tests).

## Automated Tests

| Test / Command | Result | Evidence |
|---|---|---|
| `npx vitest run lib/api/weinvoice/journal.api.test.ts` | PASS | 11 / 11 (new) |
| `npx vitest run` (whole suite) | PASS | 39 files, 303 tests |
| `npx eslint` on `JournalPage.tsx`, `journal.ts`, `journal.api.test.ts`, `http.ts` | PASS | 0 problems |
| `npx tsc --noEmit -p .` | PASS (source) | 0 errors outside `.next/types`; stale `.next/types/validator.ts` lines for removed pages — pre-existing |
| Locale keys | PASS | journal keys present in `vi.json`, `en.json`, `ko.json` (316 merged + `jn.err`, `jn.exported_vouchers`, `inv.fx_missing_n`) |

## Regression Tests

New feature (replaces the v1.0 mock screen), no defect to reproduce. The rest of the suite (invoice screens, downloads,
catalogue, connections, sync) passes unchanged.

## Test Scenarios

| Scenario | Expected | Actual | Result |
|---|---|---|---|
| Open a period | `POST …/journal/open`; posted entries only, item pairs, invoice status, export format, edit marks, VAT adjustment, related invoice, rules mapped | As expected | PASS |
| Edit one account | Only that voucher replaced in the cached view | Voucher 101 → `6422`; voucher 102 unchanged | PASS |
| Approve | `POST …/vouchers/status {inv_ids:[101], status:"approved"}` then reload | As expected | PASS |
| Save a rule | snake_case wire body (`partner_mst`, `vat_acc`, …), new rule with `id` null | As expected | PASS |
| Export generic | Sent as `general`; count read from `X-Voucher-Count`; view reloaded (vouchers become exported) | count 2, reload | PASS |
| Export listing (Bảng kê) | No reload (does not mark exported) | No reload | PASS |
| Mock mode | `WBE3000` "needs the server", no request | As expected | PASS |
| Rule matching / insert position | contains / starts / equals, `;` keywords, item code; more specific rules first | As expected | PASS |

## API Verification

Request shapes checked against the backend controller through the mocked transport only. Real endpoint calls: NOT RUN.

## UI Verification

NOT RUN — no browser session against a backend (the screen needs the backend's V5 / V6 tables).

## Database Verification

BLOCKED — depends on the backend's manual DBA scripts V5 / V6 (see backend record); not applied in any environment the
AI can reach, and the AI does not run shared-environment SQL.

## Existing Failures

None in this suite.

## New Failures

None.

## Not Tested

- Browser run of the screen (layout at 375 / 1440, voucher popup, rules panel, file downloads).
- End-to-end with a real backend and real invoices.

## Final Result

PASS (automated) · UI and DB NOT RUN / BLOCKED.

## Recommendation

READY FOR DBA (backend V5 → V6) → manual check on LOCAL / SIT → READY FOR MANUAL COMMIT.

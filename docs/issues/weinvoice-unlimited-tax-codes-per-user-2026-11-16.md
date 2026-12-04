# WeInvoice: No Limit on Tax Codes per User (Connections Screen)

**Date:** 2026-11-16
**Type:** ISSUE
**Status:** READY FOR MANUAL COMMIT
**Approval Status:** NOT REQUIRED (developer request 2026-11-16: "bỏ giúp t giới hạn 5 MST cho 1 user chỗ nào?")
**Implementation Status:** COMPLETE · **Test Status:** PASS (automated) · UI NOT RUN
**Repository:** we-scraping-web
**Backend record:** `we-scraping-api/docs/issues/weinvoice-unlimited-tax-codes-per-user-2026-11-16.md` (backend repository)

## Problem

"Kết nối Cục Thuế (MST)" shows "Đã dùng n/5 MST" and the "Thêm MST" button refuses a 6th tax code.

## Current Behavior

`lib/api/weinvoice/sync.ts`: `MAX_CONNECTIONS = 5`, `quotaMax` from `GET /companies` `quota.max`; the mock `connect`
refuses at 5. `ConnectionsPage` prints `conn.quota` and blocks the add button at the maximum.

## Expected Behavior

When the backend sends no maximum (`quota.max = null`, the new default) — and in mock mode — no cap: the header reads
"Đang quản lý n MST" and the add button always opens the dialog. A configured maximum still shows "n/max" and blocks.

## Scope

`lib/api/weinvoice/sync.ts`, `components/connections/ConnectionsPage.tsx`, `locales/{vi,en,ko}.json`, tests.

## Database Impact

NONE (frontend).

## Implementation

- `lib/api/weinvoice/sync.ts`: `MAX_CONNECTIONS` removed; `quotaMax: number | null` starts `null` and is set from every
  `GET /companies` (`quota.max` a positive number → that cap, otherwise `null` = no limit). The mock `connect` no longer
  refuses at 5.
- `ConnectionsPage`: header "Đang quản lý {n} MST" (`conn.count`) when there is no cap, "Đã dùng {n}/{max} MST" when
  there is one; the add button warns only at a real cap.
- Locales VI/EN/KO: `conn.count`.

## Files Changed

`lib/api/weinvoice/sync.ts`, `lib/api/weinvoice/sync.api.test.ts`, `components/connections/ConnectionsPage.tsx`,
`components/connections/ConnectionsPage.test.tsx` (new), `locales/{vi,en,ko}.json`, this record, the test-result record.

## API Impact

Reads the nullable `quota.max` of `GET /companies` (backend record above). No request changes.

## Verification

### Automated Tests

- `npx vitest run components/connections` — new `ConnectionsPage.test.tsx`: 6 tax codes, no cap → "Đang quản lý 6 MST"
  and "Thêm MST" opens the dialog. FAILS on the old `ConnectionsPage.tsx` / `sync.ts` / locales (stash run), PASSES now.
- `sync.api.test.ts` new case: `quota.max` 3 → 3, then `null` → no limit. File PASS 29/29.
- `npx vitest run` — PASS (22 files, 200 tests). `tsc --noEmit` (source) and `eslint` on changed files — PASS.

### Manual Verification

NOT RUN — neither the web dev server nor the backend was running on this machine (2026-11-16).

## Test Evidence

Test result: [WeInvoice Unlimited Tax Codes Test Result](../testing/results/weinvoice-unlimited-tax-codes-per-user-test-result-2026-11-16.md)

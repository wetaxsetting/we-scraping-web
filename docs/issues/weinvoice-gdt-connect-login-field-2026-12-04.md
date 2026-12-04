# WeInvoice — Separate GDT Login Field on "Kết nối MST mới"

**Date:** 2026-12-04
**Type:** ISSUE
**Status:** READY FOR MANUAL COMMIT
**Repository:** wecms-web
**Approval Status:** APPROVED — audit [weinvoice-gdt-connect-username-vs-tax-id-audit-2026-12-04](../audits/weinvoice-gdt-connect-username-vs-tax-id-audit-2026-12-04.md)
**Implementation Status:** COMPLETE
**Test Status:** PASS (automated); browser NOT RUN

## Problem

The connect dialog has one box used as both MST and GDT login, validated as an MST, so a GDT sub-account login
such as `1201496252-U002` is rejected with "MST không hợp lệ".

## Scope

- Connect dialog: "Mã số thuế" (unchanged check) + optional "Tên đăng nhập Cục Thuế" sent as `gdt_username`.
- Typing `<MST>-U…` into the MST box splits it into the two fields instead of erroring.
- Labels VI / EN / KO.

## Out of Scope

Pre-filling the stored login in the change-password dialog / showing it in the list — needs `gdt_username` in
the API `CompanyItem` (backend change, not requested). API / DB / engine unchanged.

## Database Impact

NONE (frontend).

## Root Cause

See the audit: the dialog had one box for both MST and GDT login, validated as an MST. API and engine already
keep `gdt_user_id` separate.

## Implementation

- `splitGdtLogin(taxIdInput, loginInput)` (exported): MST must stay 10 / 10-3 digits; login optional, no spaces,
  ≤ 64 chars; `<MST>-<letter…>` typed into the MST box with an empty login is split (MST → MST, whole text →
  login); a login equal to the MST is sent as blank.
- Dialog: "Mã số thuế" + new "Tên đăng nhập Cục Thuế (nếu khác MST)" (placeholder = the typed MST); both the API
  and mock paths pass `username` to `addConnection` (which already sent `gdt_username`).
- Labels VI / EN / KO: `conn.f.mst` no longer says "(tên đăng nhập Cục Thuế)"; new `conn.f.login`,
  `conn.f.login_hint`, `conn.err.invalid_username`. Stale comment in `lib/api/weinvoice/sync.ts` updated.

## Files Changed

- `components/connections/ConnectionsPage.tsx`
- `components/connections/ConnectionsPage.gdtLogin.test.tsx` (new)
- `lib/api/weinvoice/sync.ts` (comment only)
- `locales/vi.json`, `locales/en.json`, `locales/ko.json`
- `docs/features/weinvoice/test-scenarios.md` (scenario 42)

## API Impact

NONE — uses the existing optional `gdt_username` of `POST /companies`.

## UI Impact

One more optional field in "Kết nối MST mới"; MST label shortened to "Mã số thuế".

## Verification

- `npx vitest run` 46 files / 353 tests PASS; new test 8/8, and 8/8 fail on the old dialog. tsc (source), eslint PASS.
- Browser + real GDT sub-account login: NOT RUN — scenario 42 on SIT.

## Test Evidence

Test result:
[Separate GDT Login Field Test Result](../testing/results/weinvoice-gdt-connect-login-field-test-result-2026-12-04.md)

Final test result:    PASS (automated)
Regression coverage:  PASS

## Known Limitations / Follow-up

- "Đổi mật khẩu" cannot show / change the stored login, and the list does not show it: the API `CompanyItem`
  does not return `gdt_username` (small backend change, not requested).

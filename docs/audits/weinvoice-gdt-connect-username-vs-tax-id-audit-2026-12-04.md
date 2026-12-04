# WeInvoice — GDT Connect: Login Username vs Tax ID — Audit

**Date:** 2026-12-04
**Type:** AUDIT / INVESTIGATION
**Status:** COMPLETE
**Repository:** wecms-web (with backend + engine trace)
**Investigation Status:** COMPLETE
**Finding Classification:** ISSUE — UI gap (backend already supports it)
**Approval Status:** APPROVED (2026-12-04, user: "Thêm ô riêng")
**Implementation Status:** COMPLETE (READY FOR MANUAL COMMIT) — [issue record](../issues/weinvoice-gdt-connect-login-field-2026-12-04.md)

## Observed Behavior

Kết nối Cục Thuế › "Kết nối MST mới": typing the GDT login `1201496252-U002` into "Mã số thuế (tên đăng nhập
Cục Thuế)" shows "MST không hợp lệ" (`conn.err.invalid_tax_id`) and the user cannot connect.

## Expected Behavior

Some companies log in to hoadondientu.gdt.gov.vn with a user name that is not the bare tax ID (e.g.
`<MST>-U002`). The dialog must accept that login, or take the tax ID and the login name in two fields.

## Scope

Connect / edit-password dialog validation (web), `POST /companies` contract (api), engine login-test and
company registration (engine).

## Investigation Plan

1. Find where the web validates the field.
2. Check what the API stores / validates (`winv_cmpn_infm`), and what it sends to the engine login-test.
3. Check how the engine maps WeInvoice MST → `companies.company_mst` / `gdt_username`.

## Findings

| Layer | What it does today | Evidence |
|---|---|---|
| Web dialog | One field "Mã số thuế (tên đăng nhập Cục Thuế)", checked by `/^\d{10}(-\d{3})?$/` → `1201496252-U002` fails with "MST không hợp lệ". Comment: "No GDT-username field on the form yet (open decision) → gdt_username = MST". | `components/connections/ConnectionsPage.tsx:177-186`, label/hint `locales/vi.json:3182-3183` |
| Web data layer | Already sends `gdt_username` when given; blank → backend uses the MST. | `lib/api/weinvoice/sync.ts:285-295` |
| API | `POST /companies {company_mst, gdt_username?, password, label?}` and `PUT /companies/{mst}/password {password, gdt_username?}`; MST must be 10 / 10-3 digits (`WBE3001`), username up to 64 chars, stored in `winv_cmpn_infm.gdt_user_id` ("May differ from the MST (sub-account form 1201496252-U002)"). | `CompanyCreateRequest.java`, `CompanyService.java:66,88`, `WeInvoiceIds.java:41`, `V1__winv_schema.sql` |
| Engine | Login-test takes `username` separately from `mst`; worker uses `COALESCE(gdt_user_id, cmpn_mst)` as the GDT login. | `web/internal_api.py:115`, `weinvoice_bridge.py:85,98` |

## Root Cause

The single field doubles as tax ID and GDT login. MST and login differ for GDT sub-accounts (`<MST>-U002`),
so the form cannot express them. Backend + engine already keep them apart — only the dialog is missing the
second field. Putting `1201496252-U002` into the MST field would be wrong anyway: the MST is the key of the
company's invoices (`company_mst`), `-U002` is not a branch.

## Recommended Implementation (option B of the user's two ideas)

Do **not** relax the MST check (option A) — it would store `1201496252-U002` as a tax code and break the
invoice key, routing and the `WBE3001` check on the API.

Add a separate optional field instead (web only, no API / DB / engine change):

1. "Kết nối MST mới": field 1 "Mã số thuế" (keep the 10 / 10-3 digit check, hint unchanged); new field 2
   "Tên đăng nhập Cục Thuế" — optional, placeholder = the MST, hint "Để trống nếu đăng nhập bằng MST.
   Tài khoản phụ dạng 1201496252-U002"; light check: non-blank → ≤ 64 chars, no spaces. Send it as
   `gdt_username`.
2. Optional convenience: if the user types `<10 digits>-U<digits>` into field 1, split it automatically
   (MST → field 1, full text → field 2) instead of showing "MST không hợp lệ".
3. "Đổi mật khẩu" dialog: show the same field prefilled with the stored login (API already accepts it).
4. Connection list / prefill: `CompanyItem` does **not** return the login today, so points 3–4 need a small API
   change (add `gdt_username` to `CompanyItem`). Without it the edit dialog shows the field empty (blank = keep).
5. Labels VI / EN / KO; change "Mã số thuế (tên đăng nhập Cục Thuế)" → "Mã số thuế".

## Affected Repositories

wecms-web for points 1–2 (API: NONE, existing optional field). Points 3–4 need `gdt_username` added to
`CompanyItem` in wecms-api (read-only, no DB change). DB impact: NONE.

## Required Tests

Component test: MST + blank login → body without `gdt_username`; MST + `…-U002` → body with it; invalid MST
still blocked; optional auto-split case.

## Risks

Low. A wrong login still fails at GDT login-test (WBE3027) — use a test account, not a real one with a wrong
password (GDT locks after 5 failures).

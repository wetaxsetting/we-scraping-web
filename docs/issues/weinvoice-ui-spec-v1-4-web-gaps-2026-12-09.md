# WeInvoice — UI Spec v1.4 Web-Only Gaps (Rules Panel, Save ID, Avatar Menu, Settings Account)

**Date:** 2026-12-09
**Type:** ISSUE
**Status:** READY FOR MANUAL COMMIT
**Implementation Status:** COMPLETE
**Test Status:** PASS
**Repository:** we-scraping-web
**Approval Status:** APPROVED — user, 2026-12-09: "Yes, do web gaps" (answer to "Do the web-only gaps (F3, A1, B1, G4) now?")
**Audit:** [weinvoice-ui-spec-v1-4-coverage-audit-2026-12-09.md](../audits/weinvoice-ui-spec-v1-4-coverage-audit-2026-12-09.md)

## Problem

The v1.4 coverage audit found four gaps the web can close without new backend endpoints:

- **F3** — Tự động hạch toán: the "Quy tắc định khoản (n)" panel opens expanded, the rules table has no height cap, and
  the panel has no link to the chart of accounts.
- **A1** — Login: no "Lưu ID" checkbox.
- **B1** — Avatar menu: only "Đăng xuất"; v1.4 shows name · ID · email (only when different from ID) · role.
- **G4** — Settings › Account: shows name + company; v1.4 shows **ID đăng nhập + Email**.

## Expected Behavior (UI Spec v1.4, `00_THAY_DOI_v1.3_v1.4.md`)

- F3: panel collapsed by default; table about 6 rows high, scrolls, header stays fixed; link "Hệ thống tài khoản →".
- A1: "Lưu ID" checkbox; when ticked the ID is pre-filled on the next visit.
- B1: menu header shows name, ID, email (only when different from ID), role; then Đăng xuất. No backup / restore / reset.
- G4: Settings › Account shows ID and Email.

## Scope

`JournalPage.tsx` (RulesPanel), `app/(auth)/login/page.tsx`, `components/layout/Header.tsx`,
`components/settings/SettingsPage.tsx`, locales VI/EN/KO, tests.

## Out of Scope (and why)

- F3 link "Quy tắc định khoản →": the target page `/tax/journal-rules/` (F8) does not exist; a link to it would 404.
- A1 links "Quên ID" / "Quên mật khẩu": the pages (A3, A4) and their backend do not exist.
- B1 items "Hồ sơ cá nhân" (B2) and "Đổi mật khẩu" (B3): no profile page; the backend `POST /api/v1/auth/change-password`
  (`ChangePasswordService`) only changes WeCMS `USER_INFM` passwords, not WeInvoice accounts (`winv_user_infm`), so a
  popup would fail for every self-signed-up user.
- Email from the server: `/api/v1/auth/me` returns no email. WeInvoice accounts use the e-mail address as the ID
  (`WeInvoiceAccountService.signup`), so the ID is shown as the email when it is an e-mail address; otherwise "—".

## Initial Investigation

See the audit, sections A1, B1, F3, G4.

## Investigation Correction

Two audit statements were wrong and are corrected in the audit:
- F3: the panel **was already collapsed by default** (`rulesOpen` starts `false`); only the height cap, fixed headers and
  the link were missing.
- G4: Settings › Account **already showed the ID** (label `login.user`); only the Email row was missing.

## Implementation

- **F3** `components/tax/JournalPage.tsx` › `RulesPanel` (now exported for the test, like `StateCell` / `VatRecon`):
  table box `custom-scrollbar max-h-[300px] overflow-auto` (`data-testid="rules-scroll"`), every header cell
  `sticky top-0 z-10 bg-white`; footer row = priority note + link "Hệ thống tài khoản →" (`/tax/accounts`, existing key
  `jn.go_accounts`).
- **A1** `app/(auth)/login/page.tsx`: "Lưu ID" checkbox (existing key `login.save_id`). The saved ID is read with
  `useSyncExternalStore` (server snapshot `""`, so no hydration mismatch and no setState-in-effect); typing / ticking wins.
  On successful sign-in the ID is stored under `SAVED_ID_KEY = "weinvoice.login.saved_id"` (`lib/weinvoice/auth.ts`) when
  ticked, cleared when not. Logout does not clear it. Field label `login.user` → "ID đăng nhập" / "Login ID" / "로그인 ID"
  (v1.4 `au.id`), `login.required` says "ID".
- **B1** `components/layout/Header.tsx`: avatar menu header = name · ID · e-mail (only when different from the ID) · role
  (`login.chooser_role_admin|user`); then Đăng xuất. Company line removed (not in the v1.4 list).
- **G4** `components/settings/SettingsPage.tsx`: Email row after the ID row.
- `lib/weinvoice/auth.ts` › `accountEmail(userId)`: the ID when it is an e-mail address, else "".
- Locales VI/EN/KO: `login.user`, `login.required` changed; `set.email` added.

## Files Changed

`app/(auth)/login/page.tsx`, `components/layout/Header.tsx`, `components/settings/SettingsPage.tsx`,
`components/tax/JournalPage.tsx`, `lib/weinvoice/auth.ts`, `lib/weinvoice/auth.test.ts`, `locales/{vi,en,ko}.json`,
`components/soon/UiSpecV14WebGaps.test.tsx` (new), `docs/features/weinvoice/test-scenarios.md` (rows 45–47), this record,
the test-result record, the audit (corrections).

## Database Impact

NONE (frontend).

## API Impact

None — reads the existing session (`userId`, `userName`, `role`).

## UI Impact

Login: new checkbox, label "ID đăng nhập". Avatar menu: ID + role instead of company. Settings: Email row. Journal: rules
table scrolls inside ~6 rows with fixed headers, link to the chart of accounts.

## Verification

- `npx vitest run`: 49 files / 361 tests PASS. tsc 0 errors. eslint 0 problems on changed files (pre-existing elsewhere).
- Browser (LOCAL dev server, `/login`): saved ID pre-filled, box ticked, label "ID đăng nhập", 0 console errors — PASS.
- Avatar menu, Settings, Journal in the browser: NOT RUN (need a real sign-in).

## Test Evidence

Test result: [weinvoice-ui-spec-v1-4-web-gaps-test-result-2026-12-09.md](../testing/results/weinvoice-ui-spec-v1-4-web-gaps-test-result-2026-12-09.md)

Final test result: PASS · Regression: full suite PASS

## Known Limitations / Follow-up

Still waiting on the backend (see the audit): "Quy tắc định khoản →" link and page (F8), Quên ID / Quên mật khẩu links
(A3/A4), "Hồ sơ cá nhân" / "Đổi mật khẩu" menu items (B2/B3 — `change-password` only covers WeCMS users), a real e-mail
field in `/auth/me`, G12 PDF counts per source.

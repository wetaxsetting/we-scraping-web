# WeInvoice: Account Screens — Sign-up, Find ID, Reset Password, Invitation, Session Timeout (UI Spec v1.4 A2–A7)

**Date:** 2026-12-17
**Type:** FEATURE
**Current Work Classification:** FEATURE
**Status:** READY FOR MANUAL COMMIT (backend needs the DBA scripts first — see the backend record)
**Approval Status:** NOT REQUIRED (user, 2026-12-17: "làm tiếp phần hệ thống tài khoản A2–A7", then "làm tất cả … những gì
cần của version 1.4 này" — scope widened to A1 leftovers, B1–B3, G5, G12)
**Investigation Status:** COMPLETE · **Implementation Status:** COMPLETE · **Test Status:** PASS
**Repository:** wecms-web (`we-scraping-web`) — backend counterpart:
`wecms-api/docs/features/addon-service/weinvoice/weinvoice-account-system-2026-12-17.md` (backend repository)

## Requirement

UI Spec v1.4 §A2–A7 (file 02 §3.23): screens `/signup/` (3 steps), `/find-id/`, `/reset-password/` (3 steps),
`/invite/?t=`, idle-timeout popup (60 min, re-enter password, stay on the page), email link
`/signup/?verify=<ID>&code=<code>`. Labels VI / EN / KO from the v1.4 source (`au.*`).

## Current System Behavior (before)

`/register` posted to the old `POST /auth/signup` and signed in at once (`SignupForm`); login had no "Quên ID / Quên mật
khẩu" links and showed `message (code)` for every error; no idle timeout; avatar menu had only logout; sub-accounts
were mock-only ("not on the server" in api mode); bulk-PDF result showed one success count.

## Scope (final)

A1 leftovers, A2–A7 screens, B1–B3, G5 sub-accounts on the real API with permission-aware UI, G12 result breakdown,
labels VI/EN/KO.

## Out of Scope

DEMO frame of the prototype (spec §3.23: no on-screen codes, no demo inbox, no open-invite button, no version number).

## Database Impact

NONE (frontend). Depends on the backend V8 + manual script (backend record).

## Implementation

| Area | Files | Behaviour |
|---|---|---|
| A2 sign-up + A7 link | `app/(auth)/signup/page.tsx` | 3 steps; ID checked on the server 400 ms after typing (suggestions when taken); live password rules; code step with resend countdown 60 s; `?verify=<ID>&code=` fills the code, `?verify=<ID>` alone resends; done → "Kết nối MST" / "Vào trang chủ" |
| A3 find ID | `app/(auth)/find-id/page.tsx` | phone → masked accounts; full IDs by e-mail |
| A4 reset | `app/(auth)/reset-password/page.tsx` | ID + e-mail → code → new password; a code error sends back to step 1; done → `/login?reset=1`, ID pre-filled through `sessionStorage` (never in the URL) |
| A5 invite | `app/(auth)/invite/page.tsx` | `?t=` → invitation info, ID defaults to the invited e-mail, existing IDs shown masked; accept signs in |
| A1 login | `app/(auth)/login/page.tsx` | "Quên ID \| Quên mật khẩu" links; pending → link to resend the code; locked → link to reset; `WBE30*` messages without the code; `/register` → `/signup` |
| A6 idle | `components/auth/AccountDialogs.tsx` › `SessionGuard` (in `AppShell`) | 60 min without click / key / scroll in any tab (timestamp shared in `localStorage`) → password popup, page kept; "Đăng nhập lại" signs out |
| B1 avatar menu | `components/layout/Header.tsx` | role owner / sub from `/me`; "Hồ sơ cá nhân", "Đổi mật khẩu" |
| B2 profile | `app/(dashboard)/settings/profile/page.tsx`, `components/settings/ProfilePage.tsx` | ID fixed, e-mail, name, phone (save), last 10 logins with result |
| B3 change password | `AccountDialogs.tsx` › `ChangePasswordDialog` | current + new + confirm with rules; server revokes other sessions and returns a new session for this browser |
| G5 sub-accounts | `lib/api/weinvoice/subaccounts.ts`, `components/settings/SubAccountsPage.tsx` | `/sub-accounts/*` in api mode (mock mode unchanged); "Gửi email đặt lại mật khẩu" for active / locked accounts; e-mail failure shown; page and Settings tile for the owner only |
| G5 permissions in UI | `ConnectionsPage.tsx`, `SettingsPage.tsx`, `remote.ts`, `mockData.ts` | `/me` role + perms in the store; add / delete MST owner only; sync needs `sync`, password / label need `connect` (server enforces the same) |
| G12 | `components/invoices/PdfDownload.tsx` | result splits successes into PDF gốc · Bản thể hiện (failures already listed) |
| Shared | `components/auth/AuthUI.tsx`, `lib/weinvoice/accounts.ts`, `lib/weinvoice/auth.ts` (`storeLogin`), `lib/axios.ts` (no 401 redirect for any `/api/v1/auth/` call), `proxy.ts` + `AuthShell.tsx` (new public paths), `locales/*.json` (+129 keys) | — |
| Removed | `components/auth/SignupForm.tsx` + test; `/register` now redirects to `/signup` | — |

## Verification

### Automated Tests

- `npx vitest run` — 51 files, **389 tests, 389 passed**. New: `lib/weinvoice/accounts.test.ts` (12),
  `components/auth/AccountDialogs.test.tsx` (6); rewritten `lib/api/weinvoice/subaccounts.api.test.ts` (7);
  `InvoiceListPage.downloadBar.test.tsx` asserts the G12 breakdown.
- `npx tsc --noEmit` — 0 errors outside the stale `.next/types` folder (old WeCMS build output, not source).
- `npx eslint` on every touched file — 0 problems. `eslint .` still reports 7 pre-existing errors in untouched files
  (`public/assets/settings/_write_icons.js`, `components/shared/*`, `lib/i18n/LocaleProvider.tsx`).

### Manual Verification

- Environment: LOCAL `npm run dev` without a backend. `/login`, `/signup`, `/reset-password`, `/invite?t=abc` render;
  the invite page shows the network-error branch (no API). Full flow **NOT RUN** — needs the backend with V8 + SMTP (SIT).

## Test Evidence

[weinvoice-account-system-web-test-result-2026-12-17.md](../../testing/results/weinvoice-account-system-web-test-result-2026-12-17.md) — PASS.

## Known Limitations / Follow-up

- Hiding by permission covers the MST screen and Settings; other screens rely on the server refusal (WBE3067 message).
- Unrelated working-tree changes (`.env.example`, `.idea/*`) belong to someone else and are not part of this change.

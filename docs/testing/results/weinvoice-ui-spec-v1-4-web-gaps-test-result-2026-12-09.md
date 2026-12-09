# WeInvoice — UI Spec v1.4 Web-Only Gaps — Test Result

**Date:** 2026-12-09
**Type:** TEST RESULT
**Status:** PASS
**Repository:** we-scraping-web
**Related Record:** [weinvoice-ui-spec-v1-4-web-gaps-2026-12-09.md](../../issues/weinvoice-ui-spec-v1-4-web-gaps-2026-12-09.md)

## Scope

UI Spec v1.4 F3 (rules table scroll + fixed headers + chart-of-accounts link), A1 ("Lưu ID" on login), B1 (avatar menu
name · ID · role), G4 (Settings › Account Email row).

## Environment

LOCAL (Windows, Node, vitest + jsdom). Browser: LOCAL dev server `npm run dev` (port 3000), login page only.

## Code / Build Under Test

Branch: `scraping-data` · Base commit: `6c4b5bf` · Commit: NOT COMMITTED (working tree) · API: none (login page renders
without the backend; no sign-in performed).

## Automated Tests

| Test / Command | Result | Evidence |
|---|---|---|
| `npx vitest run components/soon/UiSpecV14WebGaps.test.tsx` (new, 4 tests: F3, A1, B1, G4) | PASS | 4/4 |
| `npx vitest run lib/weinvoice/auth.test.ts` (new `accountEmail` case) | PASS | included in the full run |
| `npx vitest run` (full suite) | PASS | 49 files / 361 tests (before: 48 / 356) |
| `npx tsc --noEmit` | PASS | 0 errors outside the stale `.next/types` |
| `npx eslint` on the changed files | PASS | 0 problems |
| `npx eslint .` | PASS (pre-existing only) | 9 problems, all in untouched files: `set-state-in-effect` in DateField, InteractiveDateRangePicker ×2, SearchSelect, LocaleProvider; `<img>` in InfoIcon; `require()` ×2 + unused var in `public/assets/settings/_write_icons.js` |

## Test Scenarios

| Scenario | Expected | Actual | Result |
|---|---|---|---|
| Browser: localStorage `weinvoice.login.saved_id` = "an@cty.vn", open `/login` | ID field pre-filled, "Lưu ID" ticked, label "ID đăng nhập", no console errors (no hydration mismatch) | id = `an@cty.vn`, checkbox `checked`, label "ID đăng nhập", 0 console errors | PASS |
| Login with "Lưu ID" unticked / ticked (jsdom, `login` mocked) | key cleared / key = trimmed ID; password never stored | as expected | PASS |
| Rules panel with 9 rules (jsdom) | scroll box `max-h-[300px] overflow-auto`, every header `sticky top-0`, link `/tax/accounts` "Hệ thống tài khoản →" | as expected | PASS |
| Avatar menu, ID `an@cty.vn`, ADMIN | name, ID once (e-mail equals ID → not repeated), "Quản trị viên" | as expected | PASS |
| Settings › Account, ID `an@cty.vn` / `kosign01` | Email row `an@cty.vn` / "—" | as expected | PASS |

## Security

Only the login ID is stored (localStorage, key `weinvoice.login.saved_id`, kept on logout like `wecms_locale`); the test
asserts the password is not in it. No password was typed into the real login page.

## Not Tested

- Avatar menu, Settings and the Journal screen in the browser: need a real sign-in (the backend is not running here).
- Visual check of the 6-row scroll height with real rules: NOT RUN (jsdom has no layout).

## Final Result

PASS

## Recommendation

READY FOR MANUAL COMMIT

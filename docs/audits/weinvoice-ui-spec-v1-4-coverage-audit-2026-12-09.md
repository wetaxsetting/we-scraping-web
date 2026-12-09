# WeInvoice — UI Spec v1.4 Coverage — Audit

**Date:** 2026-12-09
**Type:** AUDIT
**Status:** COMPLETE
**Repository:** we-scraping-web
**Investigation Status:** COMPLETE
**Approval Status:** APPROVED (step 1 only, 2026-12-09)
**Implementation Status:** NOT STARTED (audit only)
**Build under review:** `scraping-data` @ `6c4b5bf` (pushed 2026-12-08)

## Request

User, 2026-12-09: "check giúp t phần version 1.4 xem đã dev ok chưa?" — check, item by item, how much of UI Spec v1.4
(PO handover `docs/WeInvoice_UI_Spec_v1.4/`, workspace root) is implemented. Check only; no code change.

## Scope

Every row of `00_THAY_DOI_v1.3_v1.4.md` (sections A–I) and the new / changed rules in `02_Yeu_cau_nghiep_vu.md`
(3.23–3.26), against this repository. Backend availability is noted where an item needs it.

## Investigation Plan

1. List every v1.4 change item.
2. Check each against the current source (and tests where they exist).
3. Note backend dependencies (`we-scraping-api` routes) for items that cannot be done in the web alone.
4. Run the test suite on the pushed head.

## Findings

Legend: **DONE** · **PARTIAL** · **NOT DONE** · **KEPT** (deliberately not changed, user decision).

### A. WeInvoice account (3.23) — NOT DONE

| # | Item | State | Evidence |
|---|---|---|---|
| A1 | Login by ID, show/hide password, **Lưu ID**, links Đăng ký · Quên ID · Quên mật khẩu, 5-fail lock 30 min | PARTIAL | `app/(auth)/login/page.tsx` has ID + password + show/hide + "Đăng ký" link. No "Lưu ID" checkbox (key `login.save_id` exists but is unused), no Quên ID / Quên mật khẩu links. The lock is backend behaviour, not checked here |
| A2 | Sign-up in 3 steps (email → 6-digit code → done, 14-day trial) | PARTIAL | `/register` + `SignupForm.tsx` is one form (name, email, phone, company, password). No e-mail code step, no "ID dùng được" check, no trial screen |
| A3 | Quên ID `/find-id/` | NOT DONE | no route, no backend endpoint |
| A4 | Quên mật khẩu `/reset-password/` | NOT DONE | no route, no backend endpoint |
| A5 | Nhận lời mời `/invite/?t=` | NOT DONE | no route |
| A6 | Session expiry after 60 min idle → re-enter password popup | NOT DONE | no idle timer; a 401 sends the user to `/login` (`lib/axios.ts`) |
| A7 | "Xác thực email" link opens step ② | NOT DONE | depends on A2 |

Backend (`we-scraping-api` `AuthController`, `/api/v1/auth`): only `login`, `signup`, `me`, `logout`, `change-password`.
Everything beyond the basic login / sign-up needs new endpoints and account tables (spec `tham_khao/WeInvoice_DB_De_xuat.sql`).

### B. Avatar menu · Profile · Change password — NOT DONE

| # | Item | State | Evidence |
|---|---|---|---|
| B1 | Avatar menu: name · ID · email · role · Hồ sơ cá nhân · Đổi mật khẩu · Đăng xuất | PARTIAL | `Header.tsx` menu has logout only. No backup / restore / reset items (H1 holds) |
| B2 | `/settings/profile/` + last 10 logins | NOT DONE | no route, no login-history endpoint |
| B3 | Change-password popup | NOT DONE (web) | backend `POST /api/v1/auth/change-password` exists; the web never calls it |

### C. System e-mails (3.24) — NOT DONE

All 8 templates are sent by the server; none exists in the backend yet.

### D. Kết nối Cục Thuế · Đồng bộ — DONE except D4

| # | Item | State | Evidence |
|---|---|---|---|
| D1 | Remove the 3 intro cards | DONE | `6c4b5bf`, `components/soon/UiSpecV14Cleanup.test.tsx` |
| D2 | Add MST without a captcha box | DONE | same |
| D3 | Sync progress in 4 steps, no captcha | DONE | `SyncDialog.tsx`, `SyncPages.tsx` |
| D4 | Add MST → create the default accounts (standard version) | NOT DONE | depends on F7 (versioned defaults in the backend) |

### E. Hoá đơn mua vào / bán ra — DONE

E1 Dashboard toggle (hidden by default, remembered) · E2 download bar on the period row, hint line removed · E3 Năm nay ·
Năm trước · Quý 1–4 without "Chọn nhanh" / "/2026" / month picker · E4 subtitle removed · E5 "Đã chọn n" only when ticked ·
E6 15 per page. All in `InvoiceListPage.tsx` (`6c4b5bf`), covered by `InvoiceListPage.serverPaging.test.tsx` and
`InvoiceListPage.downloadBar.test.tsx`.

### F. Tự động hạch toán · Quy tắc định khoản — PARTIAL

| # | Item | State | Evidence |
|---|---|---|---|
| F1 | Header: title + description + Dashboard button; no 3-step strip, no yellow box | DONE | `JournalPage.tsx` (`6c4b5bf`) |
| F2 | KPI strip hidden by default | DONE | same |
| F3 | Panel "Quy tắc định khoản (n)", **collapsed by default**, table ~6 rows with scroll + fixed header, links "Hệ thống tài khoản →" · "Quy tắc định khoản →" | PARTIAL | label renamed and the panel already starts collapsed (`rulesOpen` = `false`; corrected 2026-12-09 — first written as "opens expanded"); the table has no height cap, no links |
| F4 | "Hiệu lực" column + validity filter | NOT DONE | rules have no validity dates (web or backend `/rules`) |
| F5 | Rule popup step 3 "Hiệu lực" (from–to) | NOT DONE | same |
| F6 | Editing a used rule asks "Áp dụng từ ngày …" / "Sửa cho mọi thời gian" | NOT DONE | same |
| F7 | Default accounts inside the rules panel, versioned by time | NOT DONE | still a separate card (renamed "Tài khoản mặc định"); backend `PUT /ledger/posting-defaults` has no versions |
| F8 | New page `/tax/journal-rules/` (20 per page, period picker, default block) | NOT DONE | no route, no sidebar sub-item |
| F9 | Wording "mặc định", "quy tắc định khoản" | DONE | locales (`6c4b5bf`) |

F4–F8 need the backend first: validity columns on rules, versioned default accounts, and the posting engine choosing by
invoice date.

### G. Shell · Settings · other screens — mostly DONE

| # | Item | State | Evidence |
|---|---|---|---|
| G1 | Sidebar without phase badges; sub-item "Quy tắc định khoản" | PARTIAL | no badges rendered (`Sidebar.tsx`); the sub-item is missing (F8) |
| G2 | Ctrl+K unbuilt pages say "Có trong lộ trình phát triển" | KEPT | palette uses `soon.title` = "Sắp ra mắt", user decision 07/12 |
| G3 | Roadmap screen without phase badge / Function-List line | DONE | `ComingSoon.tsx` |
| G4 | Settings › Account shows **ID + Email**; no backup row | PARTIAL | `SettingsPage.tsx` already shows the ID (corrected 2026-12-09 — first written as "name + company") plus name + company; no backup row; no Email row. `userId` is in the session, email is not |
| G5 | Sub-accounts: create = e-mail invite (72 h), reset-password e-mail, unlock, ID column | NOT DONE | mock only; API mode shows "not available on the server yet" (`common.not_on_server`) |
| G6 | Email page cleanup | DONE | `6c4b5bf` |
| G7 | No "MỚI" badge on Outlook | DONE | none in `MailboxConnect.tsx` |
| G8 | Upload: no test-data block / sample XML | DONE | removed 07/12 (`weinvoice-test-only-ui-removal-audit-2026-12-07.md`) |
| G9 | Taxpayer lookup: 1-line guide; source label "Tự động" | DONE | `tp.real_short`; `tp.src_sim` = "Tự động" |
| G10 | No "dữ liệu mẫu" notes on Checks · Supplier risk · Lookup · Filed | DONE | no such text in `locales/vi.json` |
| G11 | Provider catalogue: no "Nguồn" line | DONE | `6c4b5bf` |
| G12 | Bulk-PDF result: PDF gốc · Bản thể hiện · Thất bại | PARTIAL | shows Thành công / Thất bại only; v1.4 adds a row splitting success into PDF gốc (`pdfdl.k.real`) and Bản thể hiện (`pdfdl.k.rendered`). Needs per-source counts from the server PDF job |
| G13 | ~70 shortened sentences, no internal terms | DONE | 88 VI / 79 EN / 80 KO keys taken from v1.4 (`6c4b5bf`); 9 customised keys kept on purpose |

### H. Removals — DONE

H1–H11 hold: no backup / restore / reset menu, no test-data block, no "dữ liệu mẫu" / "Mô phỏng" boxes, no phase badges, no
captcha UI, no simulate button / "Khuyến nghị" / "MỚI" / "Gmail · Outlook", no 3-step strip / yellow box, invoice period-row
cleanup, text-only note boxes removed. A search of `locales/vi.json` for "(demo)", "mô phỏng", "MVP:", "Bản chính thức",
"tài liệu Dev", "bước sau", "dữ liệu mẫu" returns nothing. Exception: H7's separate default-accounts box is still separate
(see F7). Some code comments still say "MVP" (not user-visible).

### I. Source package

Reference only. The v1.4 `lib/api/authAccounts.ts` (rules + 8 e-mail texts) and `STD_DEFAULTS` / `DefaultVersion` are not ported.

## Summary

| Area | State |
|---|---|
| D1–D3 · E · H · G3, G6–G11, G13 · F1, F2, F9 | **DONE** (commit `6c4b5bf`, pushed on `scraping-data`) |
| F3 panel behaviour · G1 sub-item · G4 ID + email · G12 original / rendered split · A1 Lưu ID + links · B1 avatar details | **PARTIAL** — web-only, or a small backend field |
| A2–A7 · B2, B3 · C · G5 · D4 · F4–F8 | **NOT DONE** — need backend + DB first |
| G2 "Sắp ra mắt" label | **KEPT** (user decision 07/12) |

Verification of the pushed head: `npx vitest run` → 48 files / 356 tests PASS (2026-12-09). Browser: NOT RUN (needs a real login).

Bottom line: the v1.4 **cleanup** (D, E, H and most of G) is done. The v1.4 **new features** — the account system (A–C, G5) and
rule validity with versioned default accounts (D4, F4–F8) — are not started and need backend work. A few web gaps remain
(F3, A1, B1, G4, G12).

## Recommended Next Steps (for approval)

1. Web-only batch: F3 (collapsed panel, 6-row scroll, fixed header, links), A1 "Lưu ID", B1 avatar details, G4 ID row.
2. G12: backend PDF job returns counts per source (original / rendered); web shows the split.
3. Backend first: F4–F8 + D4 (rule validity, versioned defaults, `/tax/journal-rules`).
4. Backend first: account system A–C + G5 — decide the 5-MST trial vs "không giới hạn MST" conflict before starting.

## Human Decision

2026-12-09 — user: "Yes, do web gaps" → F3, A1 (Lưu ID), B1, G4 approved and implemented in
[weinvoice-ui-spec-v1-4-web-gaps-2026-12-09.md](../issues/weinvoice-ui-spec-v1-4-web-gaps-2026-12-09.md). Items 2–4 of the
recommendations stay PENDING.

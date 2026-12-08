# WeInvoice — UI Spec v1.4 Interface Cleanup

**Date:** 2026-12-08
**Type:** ISSUE
**Current Work Classification:** ISSUE
**Status:** READY FOR MANUAL COMMIT
**Repository:** we-scraping-web
**Approval Status:** NOT REQUIRED (class C — user, 2026-12-08: "Làm phần dọn giao diện")
**Implementation Status:** COMPLETE
**Test Status:** PASS
**Evidence:** PO handover `docs/WeInvoice_UI_Spec_v1.4/00_THAY_DOI_v1.3_v1.4.md` (workspace root, outside this repo) ·
follows [roadmap / MVP labels cleanup](weinvoice-roadmap-and-simulation-labels-cleanup-2026-12-07.md)

## Problem

UI Spec v1.4 (PO) removes prototype / internal text and simplifies several screens. Our web still shows the v1.3
state: intro cards and a captcha step on Kết nối Cục Thuế, a captcha step in sync progress, KPI cards always visible
on the invoice list, "Chọn nhanh / Chọn tháng…" in the period picker, backup / restore / reset in the avatar menu,
"(demo)" / "mô phỏng" / "MVP:" / "Bản chính thức: …" text, and so on.

## Current Behavior

v1.3 layout and wording (see Scope for each place).

## Expected Behavior

The v1.4 "dọn giao diện" items that need no backend:

| Spec item | Change |
|---|---|
| D1–D3, H5 | Kết nối Cục Thuế: no intro cards under the table, no captcha box / step in Add MST; sync progress has 4 steps (Đăng nhập cổng Cục Thuế → Lấy danh sách hoá đơn theo đợt → Tải XML từng hoá đơn → Hoàn tất), no captcha |
| E1 | Invoice list: "Dashboard" toggle (eye icon) next to Đồng bộ; 4 KPI cards hidden by default, choice remembered in the browser |
| E2 | Download toolbar on the same row as the period picker (right); hint line removed |
| E3 | Period presets: Năm nay · Năm trước · Quý 1–4 (no "Chọn nhanh:", no "/2026", no "Chọn tháng…") |
| E4 | Subtitle (MST · last sync) removed |
| E5 | "Đã chọn n" bar only when something is ticked |
| E6 | 15 rows per page |
| F1, F2 | Định khoản: no 3-step strip / yellow box; KPI strip behind a Dashboard toggle, hidden by default |
| F9 | "ngầm định" → "mặc định"; "quy tắc của bạn" → "quy tắc định khoản" |
| G2 | Ctrl+K hint for roadmap pages: "Có trong lộ trình phát triển" |
| G4, H1 | Avatar menu: no backup / restore / reset; Settings › Tài khoản: no "Sao lưu" line |
| G5 | Sub-accounts: note removed |
| G6, G7 | Email page: no "Mô phỏng nhận 1 email", "Khuyến nghị", "Gmail · Outlook", side note; no "MỚI" badge on Outlook |
| G8 | Upload: no "Tải bộ XML mẫu" |
| G9 | Tra cứu NNT: 3-step guide → 1 line; source labels "Tự động" / "Đã xác nhận tại CQT" |
| G10, G11 | No "dữ liệu mẫu" notes; Providers: no "Nguồn" line |
| G13, H9, H10 | Shortened texts; no "(demo)", "(mô phỏng)", "MVP:", "Bản chính thức: …", "xem tài liệu Dev", "làm ở bước sau", emoji in messages, text-only note boxes |

Texts: where our locale value still equals the v1.3 spec value, take the v1.4 value (VI / EN / KO).

## Scope

UI + locale changes in this repository only.

## Out of Scope

- WeInvoice account system (spec 3.23, 3.24) — needs backend.
- Posting rules with effective dates / default-account versions (3.25, F3–F8) — needs backend.
- 5-MST trial limit — conflicts with the decision "không giới hạn MST" (workspace CLAUDE.md PHẦN 3).
- Our own wording that already differs from v1.3 on purpose (real mailbox flow, PDF download) — kept.

## Database Impact

NONE.

## API Impact

NONE.

## Initial Investigation

Locale comparison (vi): v1.3 → v1.4 changed 108 keys; 89 of ours still equal the v1.3 value, 9 differ (ours
customised), 10 we do not have. v1.4 removed 132 keys, 97 still in ours.

## Implementation

| Spec item | Done |
|---|---|
| D1–D3, H5 | `ConnectionsPage`: 3 intro cards removed; Add MST has no captcha box / simulated typing (mock path goes straight to "Đang đăng nhập"; engine step `captcha` shows as "Đăng nhập cổng Cục Thuế"). `SyncDialog`: 4 steps, engine step `captcha` counts as login. `SyncPages` (bulk): same mapping |
| E1, E6 | `InvoiceListPage`: "Dashboard" button (Eye / EyeOff) before "Đồng bộ"; KPI cards hidden by default, choice in `localStorage["weinvoice.inv.kpi"]`; 15 rows / page, sizes 15 · 20 · 50 · 100 (this list only — the shared `PAGE_SIZE_OPTIONS` is unchanged) |
| E2, E3, E4, E5 | Download bar moved onto the period row (right); hint line removed; chips Năm nay · Năm trước · Quý 1–4 without "Chọn nhanh:", "/2026", month picker; no subtitle; "Đã chọn n" row was already conditional |
| F1, F2, F9 | `JournalPage`: title + description + "Dashboard" button; 3-step strip and yellow box removed; KPI strip hidden by default (`weinvoice.jn.kpi`); "ngầm định" → "mặc định", "quy tắc của bạn" → "quy tắc định khoản" (locale) |
| G4, H1 | Nothing to do: avatar menu and Settings › Tài khoản had no backup / restore / reset here (keys unused, removed) |
| G5 | `SubAccountsPage`: `sub.note` line removed |
| G6, G7 | `EmailPage`: "Mô phỏng nhận 1 email" button, "Khuyến nghị" pill, inbox side note removed; `MailboxSummary`: "Gmail · Outlook · IMAP" removed; no "MỚI" badge existed. `MailboxConnect` (mock Microsoft dialog): "Cho phép (demo)" → "Cho phép", demo note removed |
| G8 | Nothing to do: the test-data block / sample XML button were removed on 2026-12-07 |
| G9 | `TaxpayerLookupPage`: guide is one line (`tp.real_short`); `tp.rec_note` removed; source labels already "Tự động" / "Đã xác nhận tại CQT · d" |
| G10 | Already done 2026-12-07 (SimBanner removed) |
| G11 | `ProvidersPage`: "Nguồn" line removed |
| G13, H9, H10 | 88 VI / 79 EN / 80 KO texts taken from v1.4 where ours still equalled v1.3; `DownloadDialog` "bản chính thức" note removed; `hist.msg.queued` no longer says "engine"; 75 now-unused keys removed from all three locales |

**Kept on purpose:**
- `soon.title` stays "Sắp ra mắt" (user decision 2026-12-07) — v1.4 G2 says "Có trong lộ trình phát triển".
- `jn.r.warn_dup` keeps the v1.3 text: the v1.4 text mentions effective dates (F5), which are out of scope.
- 9 keys we had already reworded (real mailbox flow, PDF download, `files.rule`) keep our wording.
- `cat.item.sec_acc` / `acc.columns_reset` still say "ngầm định" — v1.4 keeps them too.
- ⚠ in journal status labels (v1.4 keeps them).

## Files Changed

`components/connections/ConnectionsPage.tsx`, `components/sync/SyncDialog.tsx`, `components/sync/SyncPages.tsx`,
`components/invoices/InvoiceListPage.tsx`, `components/invoices/DownloadDialog.tsx`, `components/tax/JournalPage.tsx`,
`components/upload/EmailPage.tsx`, `components/upload/MailboxSummary.tsx`, `components/upload/MailboxConnect.tsx`,
`components/tools/TaxpayerLookupPage.tsx`, `components/tools/ProvidersPage.tsx`, `components/settings/SubAccountsPage.tsx`,
`locales/{vi,en,ko}.json`; tests `components/soon/UiSpecV14Cleanup.test.tsx` (new),
`components/invoices/InvoiceListPage.{serverPaging,downloadBar}.test.tsx`; `docs/features/weinvoice/test-scenarios.md`
(rows 8, 19, 36 updated; 43, 44 added).

## UI Impact

Labels / boxes removed and the invoice list + journal header rearranged as listed. The invoice list asks the server for
15 rows instead of 20 (`size=15`).

## Verification

- Automated: `npx vitest run` 48 files / 356 tests PASS; tsc 0 source errors; eslint only the 5 pre-existing errors +
  1 warning.
- Regression: `UiSpecV14Cleanup.test.tsx` (4 tests) fails on the old Connections intro cards; invoice-list tests pin
  `size: 15`, the hidden KPI cards and the toolbar on the period row.
- Browser: NOT RUN (real login required).

## Test Evidence

Test result:
[UI Spec v1.4 interface cleanup — Test Result](../testing/results/weinvoice-ui-spec-v1-4-cleanup-test-result-2026-12-08.md)

Final test result: PASS

## Known Limitations / Follow-up

- Not done (need backend or a decision): WeInvoice accounts (3.23–3.24), posting rules with effective dates / default
  account versions and the new `/tax/journal-rules` page (F3–F8), 5-MST trial limit.
- The mock sync (`lib/api/weinvoice/sync.ts`) still produces a `captcha` step internally; the UI folds it into login.
- Layout of the download bar sharing the period row not checked in a browser at 375 / 1440.

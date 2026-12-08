# WeInvoice — Test Scenarios (P1 static UI)

**Status: CURRENT** · Specification, not evidence — results of an actual run live in
[docs/testing/results/](../../testing/results/README.md).

Environment: `npm run dev` → `http://localhost:3000` with the backend running at
`NEXT_PUBLIC_API_BASE_URL`; log in with a backend account. Invoice data is the
deterministic mock seed (resets on reload). Working MST at start: `0109876543`.

| # | Area | Scenario | Expected |
|---|---|---|---|
| 1 | Auth | Open `/invoices/purchase` without logging in | Redirect to `/login?next=/invoices/purchase`; after login, land on that page |
| 2 | Auth | Log in with a wrong password | Inline backend message + code, e.g. "… (WBE1009)"; no redirect |
| 2b | Auth | Backend stopped | "Không kết nối được máy chủ…" |
| 2c | Auth | Account linked to 2+ companies | Company list; picking one finishes login |
| 2d | Auth | Token revoked / expired, then reload a page | Back to `/login?next=…` |
| 3 | Auth | Logout from the avatar menu | Back to `/login`; protected routes redirect again; language choice kept |
| 4 | Shell | Switch language VI → EN → KO in the header | All labels change; choice survives reload |
| 5 | Shell | Switch working MST in the header | Toast; dashboard / lists / checks re-scope to the new MST (§3.1) |
| 6 | Shell | Ctrl+K | Command palette opens; typing a screen name navigates |
| 6b | Shell › Notifications | Bell with unread items; 0 unread; > 99 unread | Red badge with the number; no badge at 0; "99+" above 99. Bell hidden below 640 px |
| 6c | Shell › Notifications | Open the bell; switch chips MST đang làm việc · Tất cả MST · Cần xử lý | Panel "Thông báo" ~400 px with scroll; default chip = working MST; api mode sends `filter=mst&company_mst=<MST>` / `filter=all` / `filter=action`; empty → "Chưa có thông báo"; failure → "Không tải được thông báo" + Thử lại |
| 6d | Shell › Notifications | Click a "N hóa đơn bán ra mới" item of another MST; a GDT password error; a mailbox error | Item marked read, badge decreases; working MST switches (toast) and `/invoices/sales` opens; `/sources/gdt`; `/sources/mailbox` |
| 6e | Shell › Notifications | "Đánh dấu đã đọc tất cả" on each chip; "Xem tất cả thông báo" | All shown items read (working-MST chip: only that MST); next 20 items appended; footer gone when all loaded |
| 6f | Shell › Notifications | Leave the tab in the background > 60 s, come back | No badge requests while hidden; one request on return, then every 60 s |
| 7 | Dashboard | Open `/dashboard` | KPI cards and charts for the working MST; incomplete-period banner for 10/2026 (§3.6) |
| 7b | Dashboard | `NEXT_PUBLIC_WEINVOICE_DATA_SOURCE=api`, open `/dashboard` | Request `GET /api/v1/weinvoice/dashboard?company_mst=<MST>&year=2026`; while the endpoint is missing: error card "Không tải được dữ liệu tổng quan" + code + Thử lại |
| 8 | Invoices | Open purchase list, default period | Rows shown, 15 per page (15/20/50/100); no subtitle; KPI cards hidden until "Dashboard" (eye icon, choice remembered in the browser); download bar on the period row; period chips Năm nay · Năm trước · Quý 1–4 only (UI Spec v1.4, [record](../../issues/weinvoice-ui-spec-v1-4-cleanup-2026-12-08.md)) |
| 9 | Invoices | Filter: XML missing, PDF missing, status, kind (MTT / no code), tag, provider, partner exclude, keyword | Rows narrow accordingly; selection + page reset |
| 10 | Invoices | Provider pill ↗ on a MISA invoice with a lookup code | Opens the MISA lookup page with the code (direct); other providers open their generic lookup page |
| 11 | Invoices | BKAV invoice (no lookup code) | Pill shows `!`; entering a code or a full lookup link saves it (§3.4) |
| 12 | Invoices | Row click → detail modal | Tabs: summary / items / file record with origin + time (§3.5) |
| 13 | Invoices | Delete a GDT / provider file in the file record | Not allowed; uploaded / email files can be deleted |
| 14 | Invoices | Attach a non-PDF file as PDF | Rejected; a PDF that cannot be matched asks "Vẫn đính kèm" (§3.5) |
| 15 | Invoices | Excel with GDT invoices missing XML | Prompt "Lấy XML còn thiếu" first; Excel itself reports "not available in this build" |
| 16 | Invoices | Download ZIP (each of the 5 packaging modes) | ZIP downloads with the chosen structure |
| 17 | Sources | Add a GDT connection with an invalid MST / short password / 6th MST | Matching error; quota 5 enforced |
| 18 | Sources | Upload an XML whose key already has XML / has no XML / is new / belongs to another MST / is malformed | Trùng — bỏ qua / Ghép XML / Tạo mới / Không thuộc MST (+ add MST, needs password) / Lỗi (§3.2) |
| 18b | Sources › Mailbox | `/sources/mailbox`: click each of the 4 tiles (Gmail · Outlook / Microsoft 365 · Company mail (IMAP) · Forwarding) | Each tile shows its own panel; header shows the working MST and the read-only pill; works at 375 px (tiles wrap) |
| 18c | Sources › Mailbox | Gmail: normal Gmail password; IMAP: blank server / port 0 | "16 chữ cái" message; "Nhập máy chủ IMAP hợp lệ" / "Cổng là số từ 1 đến 65535"; nothing sent |
| 18d | Sources › Mailbox | api mode: Check and connect with a wrong password | Server message in the form; nothing saved; password field cleared |
| 18e | Sources › Mailbox | api mode: Sign in with Microsoft → consent → back | Browser leaves for Microsoft; returns to `?ms=ok` (toast) or `?ms=error&reason=…` (dialog); query removed; list reloaded. Server without Microsoft config → info dialog |
| 18f | Sources › Mailbox | Connected list: Scan now / Edit (blank password) / Disconnect / expired Microsoft row | Toast with invoices found; edit keeps the stored password; confirm then row removed; expired row offers "Đăng nhập lại" |
| 18g | Sources › Mailbox | Forwarding tile on a server without a mail domain | "Máy chủ chưa cấu hình tên miền nhận email…" |
| 19 | Sync | Run a sync for a connected MST | Steps login → list → XML → done (no captcha step, UI Spec v1.4 H5); history row added; incomplete banner cleared; XML counter = invoices that have XML (incl. ones the background worker fetched); when some still lack XML the dialog shows the engine reason under the result cards (e.g. "Còn 10 HĐ chưa có XML: 8 HĐ Cục Thuế chưa có XML …"), the generic partial note only when a partial run has no reason ([record](../../bugs/sync-dialog-missing-xml-reason-2026-11-25.md)) |
| 20 | Sync | Run a sync for the expired MST `0401234567` | Fails with login error in history |
| 21 | Checks | Invoice check for 10/2026 | Partner findings with reasons + VAT at risk; 3 review sections (§3.7) |
| 22 | Checks | Supplier risk | Status / name-address match / abnormal VAT rate findings; simulation banner visible |
| 23 | Tools | Taxpayer lookup with 101 MSTs | Rejected (max 100); valid run shows Safe / Review / Not checked summary |
| 24 | Tools | XML viewer: drop an XML | Parsed view; "import" uses the same de-dup outcomes as Upload |
| 25 | Tax | Filed returns: connect with a wrong captcha | Captcha error; password never shown again (§3.8, §3.10) |
| 26 | Tax | Auto journal TT200 vs TT133 | 2 lines per invoice; 642 vs 6422; cancelled / replaced skipped; user rule overrides default (§3.9) |
| 27 | Settings | Create / rename / delete a tag | Invoice tags follow; deleting detaches from invoices |
| 28 | Settings | Sub-account: invite with a permission template, lock / unlock | Status Đã mời / Hoạt động / Khoá (§3.10) |
| 29 | Roadmap | Open `/tax/vat-return`, `/reports/listing`, `/tools/pdf-merge`, `/settings/plan` | Intro page only, phase badge in sidebar |
| 30 | Responsive | 375 / 768 / 1024 / 1440 | Sidebar becomes a drawer < lg; tables scroll horizontally; no page-level horizontal scroll |
| 31 | Sync / Invoices | Open a month picker (Đồng bộ Từ/Đến, Đồng bộ hàng loạt, invoice list "Chọn tháng…") | Year header ‹ year › + 12-month grid; current month marked and selectable, later months disabled; years back to 2022; "Đến" disables months before "Từ" and beyond 36 months; moving "Từ" past "Đến" pulls "Đến" along ([record](../../issues/weinvoice-month-picker-2026-11-13.md)) |
| 32 | Auth | `/login` → "Đăng ký" → fill the form (name, email, password ×2; phone + company optional) | Client checks (email, ≥ 8 chars letters + digits, confirmation); an email already used (WeInvoice or WeCMS) shows WBE3040; success signs in and opens the dashboard ([record](weinvoice-self-signup-2026-11-13.md)) |
| 33 | Dashboard | Sign in with an account that has no tax code yet | "Chưa có MST nào" card with "Thêm MST" (opens the connect dialog); no error banner, no spinner, no `email/messages` request ([record](../../bugs/weinvoice-dashboard-without-tax-code-fix-2026-11-13.md)) |
| 34 | Invoices | Purchase list of an MST with invoices without XML — coded ones still queued (no CQT code yet) and no-code (K) ones | KPI card "Thiếu XML" = every invoice without XML, coded and K, replaced / cancelled left out (not 0); clicking it or the "HĐ thiếu XML" chip — or arriving with `?missing=xml` — lists exactly those; "Thiếu PDF" = every invoice without PDF, replaced / cancelled left out ([bug](../../bugs/weinvoice-list-missing-xml-count-fix-2026-11-17.md), [issue](../../issues/weinvoice-list-missing-xml-card-all-invoices-2026-11-17.md)) |
| 35 | Dashboard | MST with coded invoices missing XML / PDF in both directions: open the dashboard "Tình trạng dữ liệu" | One row per direction with a count > 0 ("HĐ mua vào / bán ra có mã còn thiếu XML", "… chưa có PDF gốc"); a direction with 0 has no row, both 0 → one "0" row; "Xử lý" / "Xem" open `/invoices/purchase` or `/invoices/sales` with `?missing=xml_coded` (chip reads "HĐ có mã thiếu XML") / `?missing=pdf`, and the list shows the same number of invoices for the same year ([record](../../issues/weinvoice-dashboard-data-status-by-direction-2026-11-17.md)) |
| 36 | Invoices | Large MST (e.g. 0318793907, ~64,000 invoices in 2026): open Hoá đơn mua vào / bán ra, change page, sort, filters | First page shows quickly (only `GET /invoices?page=0&size=15…` + `/invoices/facets`, no year download at login / MST switch); every page / sort / filter change asks the server again, newest first by default; KPIs and "Cả kỳ" counts match the whole filtered set; "Chọn tất cả … theo bộ lọc", Excel and ZIP without a selection work on all matching invoices (above 20,000 → error message) ([record](../../issues/weinvoice-invoice-list-server-paging-2026-11-18.md)) |
| 37 | Invoices | Open a USD invoice (e.g. 3600790154 C26TKS-445, 7,303.84 USD) in the list, the detail modal and "Bản thể hiện từ XML" | Amounts in USD with cents ("7.303,84 USD", list row tagged "USD"), detail panel also shows "≈ … VND (tỷ giá …)"; bản thể hiện has "Loại tiền: USD" and no "Số tiền viết bằng chữ"; a VND invoice shows "48.000 VND"; KPIs / totals / dashboard stay in VND, unit "VND" ([bug](../../bugs/invoice-foreign-currency-amount-display-fix-2026-11-25.md)) |
| 38 | Tax | Thuế › Kê khai thuế GTGT for the working MST: "Khai báo mới" M10/2026 → open → edit [22] → "Lưu bản nháp" → "Khóa dữ liệu" → XML / PDF / Excel; tabs BKBR / BKMV / PL 8% | Figures pre-filled from the MST's invoices ([32] = 8% + 10% base, [33] = their VAT, [26] KCT, [23]/[24] purchases); save sends only the edited cells; locked → no inputs, exports download; annex tabs list one row per invoice × rate with per-rate subtotals; switching MST shows that MST's returns; mock mode shows "cần kết nối máy chủ" ([record](weinvoice-vat-declaration-engine-invoices-2026-11-25.md)) |
| 39 | Tax | Tự động hạch toán › "Thêm quy tắc" › Đối tác: open the picker, type part of a tax ID, then a name without accents ("anh duong") | Search box "Gõ MST hoặc tên đối tác…"; first row "— Tất cả đối tác —"; list filters by tax ID or accent-insensitive name; Enter / click picks a listed partner (MST + name shown), × or the first row returns to any partner; text that matches nobody is never saved as a tax ID ([record](../../issues/weinvoice-journal-rule-partner-picker-2026-12-04.md)) |
| 40 | Tax | Tự động hạch toán › open a Nháp voucher (chi tiết HĐ) › TK Nợ / TK Có dropdown of a line | List opens inside the dialog; search box takes typing; list scrolls; picking 153 sets the line to 153, reason "Sửa tay" (yellow) and the bar "Lưu thành quy tắc?" appears; a line near the dialog bottom opens the list upward ([record](../../bugs/weinvoice-journal-voucher-detail-account-picker-fix-2026-12-04.md)) |
| 41 | Tax | Tự động hạch toán › "Tải file nhập" / "Bảng kê" with nothing exportable: (a) all vouchers Nháp, "Chỉ xuất hoá đơn đã duyệt" ticked; (b) all already exported; (c) only vouchers with changed XML / no exchange rate | No request sent; toast says why and the next step: (a) approve or untick the option, (b) tick "Gồm cả CT đã xuất", (c) fix those invoices first ([record](../../issues/weinvoice-journal-export-empty-message-2026-12-04.md)) |
| 42 | Invoices | Kết nối Cục Thuế › "Kết nối MST mới" with a GDT sub-account: (a) MST `1201496252` + "Tên đăng nhập Cục Thuế" `1201496252-U002`; (b) `1201496252-U002` typed into the MST box, login blank; (c) login blank | (a) logs in with `1201496252-U002`, saved under MST `1201496252`; (b) split into the two fields, same result, no "MST không hợp lệ"; (c) logs in with the MST ([record](../../issues/weinvoice-gdt-connect-login-field-2026-12-04.md)) |
| 43 | Tax | Tự động hạch toán: open the screen, press "Dashboard", reload | No 3-step strip, no yellow warning box; KPI strip hidden until "Dashboard", shown again after reload; texts say "mặc định" / "quy tắc định khoản" ([record](../../issues/weinvoice-ui-spec-v1-4-cleanup-2026-12-08.md)) |
| 44 | Shell | Kết nối Cục Thuế, Thêm MST, Hoá đơn từ email, Kết nối email (Outlook), Tra cứu NNT, Danh mục NCC, Tài khoản con | No intro cards, no captcha box / step, no "Mô phỏng nhận 1 email", "Khuyến nghị", "Gmail · Outlook", "(demo)", "MVP:", "Bản chính thức"; lookup guide is one line; Providers has no "Nguồn" line ([record](../../issues/weinvoice-ui-spec-v1-4-cleanup-2026-12-08.md)) |

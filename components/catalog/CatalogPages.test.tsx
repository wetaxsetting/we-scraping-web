import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";

const h = vi.hoisted(() => ({ request: vi.fn(), source: { DATA_SOURCE: "api" as "api" | "mock" } }));

vi.mock("@/lib/axios", async (io) => {
    const real = await io<typeof import("@/lib/axios")>();
    return { ...real, api: { ...real.api, request: h.request } };
});
vi.mock("@/lib/api/weinvoice/source", () => h.source);

import GroupsPage from "@/components/catalog/GroupsPage";
import ItemsPage from "@/components/catalog/ItemsPage";
import UnitsPage from "@/components/catalog/UnitsPage";
import { DialogProvider } from "@/components/shared/dialog";
import { _resetLedgerCache } from "@/lib/api/weinvoice/ledger";
import { resetState, setState } from "@/lib/api/weinvoice/store";
import { LocaleProvider } from "@/lib/i18n";

// Catalogue screens (UI Spec v1.2 §3.17) — docs/features/weinvoice/weinvoice-ledger-catalog-v1-2-2026-12-02.md

const MST = "0319232069";
const ok = (data: unknown) => ({ data: { status: { error: false, code: "WBI0000", message: "OK" }, data } });
type Call = { method: string; url: string; data?: Record<string, unknown> };
const calls = (): Call[] => h.request.mock.calls.map((c) => c[0] as Call);
const key = (c: Call) => `${c.method.toUpperCase()} ${c.url.replace("/api/v1/weinvoice", "")}`;

const acc = (no: string) => ({ no, name: `TK ${no}`, nature: "D", active: true, track: "", track_bank: false, fx: false, parent: null });
const CHART = { accounts: ["156", "6321", "5111", "5211", "5212", "5213"].map(acc), customized: false, defaults: {}, usage: [] };
const item = (id: string, code: string, name: string, active = true) => ({
    id, code, name, type: "goods", group: "HH", unit_id: "7", vat_rate: "10", tax_rdc: "unknown",
    inv_acc: "156", exp_acc: "6321", rev_acc: "5111", disc_acc: "5211", allow_acc: "5213", rtn_acc: "5212",
    acc_edited: [], buy_desc: "", sell_desc: "", desc: "", sct_group: "", convs: [], active, created_at: "", updated_at: "",
});
const catalog = () => ({
    groups: [{ code: "HH", name: "Hàng hoá", prefix: "HH", active: true, std: true, items: 2 }],
    units: [{ id: "7", name: "Cái", desc: "", aliases: "Pcs", active: true, items: 2 }],
    items: [item("1", "HH00002", "Thước kẻ"), item("2", "HH00001", "Bút bi"), item("3", "HH00003", "Cũ", false)],
});
let extra: Record<string, (c: Call) => unknown> = {};

function renderPage(el: React.ReactElement) {
    return render(
        <LocaleProvider>
            <DialogProvider>{el}</DialogProvider>
        </LocaleProvider>,
    );
}

beforeEach(() => {
    vi.clearAllMocks();
    h.source.DATA_SOURCE = "api";
    _resetLedgerCache();
    resetState();
    setState((s) => {
        s.activeTaxId = MST;
    });
    extra = {};
    h.request.mockImplementation(async (c: Call) => {
        const k = key(c);
        if (k in extra) return extra[k](c);
        if (k === `GET /companies/${MST}/catalog`) return ok(catalog());
        if (k === `GET /companies/${MST}/ledger/accounts`) return ok(CHART);
        throw new Error(`unexpected ${k}`);
    });
});

describe("Danh mục VTHH", () => {
    it("lists the active items sorted by code", async () => {
        renderPage(<ItemsPage />);
        const rows = await screen.findAllByTestId("item-row");
        expect(rows.map((r) => r.textContent)).toEqual([expect.stringContaining("HH00001"), expect.stringContaining("HH00002")]);
        expect(screen.queryByText("Cũ")).toBeNull();
    });

    it("exports exactly the rows on screen, built by the server", async () => {
        const blob = new Blob(["x"]);
        extra[`POST /companies/${MST}/catalog/items/export`] = () => ({ data: blob, headers: {} });
        const create = vi.fn(() => "blob:x");
        URL.createObjectURL = create;
        URL.revokeObjectURL = vi.fn();
        renderPage(<ItemsPage />);
        await screen.findAllByTestId("item-row");
        fireEvent.click(screen.getByRole("button", { name: /xuất excel|export/i }));
        await waitFor(() => expect(calls().some((c) => key(c).endsWith("/catalog/items/export"))).toBe(true));
        expect(calls().find((c) => key(c).endsWith("/catalog/items/export"))?.data).toEqual({ ids: ["2", "1"] });
    });

    it("shows the server's validation error on the form instead of closing it", async () => {
        extra[`POST /companies/${MST}/catalog/items`] = () => ok({ ok: false, errors: [{ field: "code", key: "cat.err.code_dup" }] });
        renderPage(<ItemsPage />);
        await screen.findAllByTestId("item-row");
        fireEvent.click(screen.getByTestId("item-add"));
        fireEvent.click(await screen.findByTestId("type-goods"));
        fireEvent.change(screen.getByTestId("item-name"), { target: { value: "Thước dây" } });
        fireEvent.click(screen.getByTestId("item-save"));
        expect(await screen.findByText("Mã đã tồn tại")).toBeTruthy();
        expect(screen.getByTestId("item-form")).toBeTruthy();
    });
});

describe("Danh mục VTHH — import + history (audit 2026-12-02 F4, F2)", () => {
    it("keeps the dialog open and lists the rows the server refused", async () => {
        extra[`POST /companies/${MST}/catalog/items/batch`] = () => ok({ saved: 1, rows: [
            { index: 0, id: "9", code: "HH00009", errors: [] },
            { index: 1, id: null, code: "HH00010", errors: [{ field: "code", key: "cat.err.code_dup" }] },
        ] });
        renderPage(<ItemsPage />);
        await screen.findAllByTestId("item-row");
        fireEvent.click(screen.getAllByRole("button", { name: "more" })[0]);
        fireEvent.click(await screen.findByText("Nhập từ Excel"));
        const ws = XLSX.utils.aoa_to_sheet([["Mã (*)", "Tên (*)"], ["HH00009", "Thước"], ["HH00010", "Gôm"]]);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "VTHH");
        const buf = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
        const f = new File([buf], "vthh.xlsx");
        Object.defineProperty(f, "arrayBuffer", { value: async () => buf }); // jsdom File has no arrayBuffer()
        fireEvent.change(screen.getByTestId("import-file"), { target: { files: [f] } });
        const apply = await screen.findByTestId("import-apply");
        await waitFor(() => expect((apply as HTMLButtonElement).disabled).toBe(false));
        fireEvent.click(apply);
        expect(await screen.findByTestId("import-partial")).toBeTruthy();
        const row = [...screen.getByTestId("import-preview").querySelectorAll("tbody tr")].find((r) => r.textContent?.includes("HH00010"))!;
        expect(row.textContent).toContain("Lỗi");
        expect(row.textContent).toContain("Mã đã tồn tại");
        expect(screen.getByTestId("import-dialog")).toBeTruthy();
    });

    it("shows the stored change log in the item form footer", async () => {
        extra[`GET /companies/${MST}/catalog/items/2/history`] = () => ok([
            { at: "2026-12-02T09:15:00", by: "an", what: "Sửa tên" },
            { at: "2026-12-01T08:00:00", by: "an", what: "Tạo mới" },
        ]);
        renderPage(<ItemsPage />);
        const rows = await screen.findAllByTestId("item-row");
        fireEvent.doubleClick(rows[0]);
        const f = await screen.findByTestId("item-history");
        expect(f.textContent).toContain("2026-12-02 09:15");
        expect(f.getAttribute("title")).toBe("2026-12-02 09:15 · an · Sửa tên\n2026-12-01 08:00 · an · Tạo mới");
    });
});

describe("Đơn vị tính / Nhóm VTHH", () => {
    it("adds a unit with an empty id so the server numbers it", async () => {
        extra[`POST /companies/${MST}/catalog/units`] = () => ok({ ok: true, id: "9" });
        renderPage(<UnitsPage />);
        await screen.findAllByTestId("unit-row");
        fireEvent.click(screen.getByTestId("unit-add"));
        fireEvent.change(screen.getByTestId("unit-name"), { target: { value: "Hộp" } });
        fireEvent.click(screen.getByTestId("unit-save"));
        await waitFor(() => expect(calls().some((c) => key(c) === `POST /companies/${MST}/catalog/units`)).toBe(true));
        expect(calls().find((c) => key(c) === `POST /companies/${MST}/catalog/units`)?.data).toMatchObject({ id: "", name: "Hộp" });
    });

    it("lists the groups with their item count", async () => {
        renderPage(<GroupsPage />);
        const [row] = await screen.findAllByTestId("grp-row");
        expect(row.textContent).toContain("HH00001");
        expect(row.textContent).toContain("2");
    });

    it("says the catalogue needs the server in mock mode", async () => {
        h.source.DATA_SOURCE = "mock";
        renderPage(<UnitsPage />);
        expect(await screen.findByText("Danh mục chỉ có khi kết nối máy chủ WeInvoice")).toBeTruthy();
        expect(h.request).not.toHaveBeenCalled();
    });
});


import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ request: vi.fn(), download: vi.fn(), source: { DATA_SOURCE: "api" as "api" | "mock" } }));

vi.mock("@/lib/axios", async (io) => {
    const real = await io<typeof import("@/lib/axios")>();
    return { ...real, api: { ...real.api, request: h.request } };
});
vi.mock("@/lib/api/weinvoice/source", () => h.source);
vi.mock("@/lib/utils", async (io) => ({ ...(await io<typeof import("@/lib/utils")>()), downloadBlob: h.download }));

import {
    _resetLedgerCache,
    applyImport,
    blankItem,
    downloadItems,
    getItems,
    getUnits,
    itemHistory,
    loadCatalog,
    loadChart,
    parseAccountImport,
    parseImport,
    saveItem,
    saveUnit,
    unitName,
} from "@/lib/api/weinvoice/ledger";

// Catalogue data access (UI Spec v1.2 §3.16, §3.17) — docs/features/weinvoice/weinvoice-ledger-catalog-v1-2-2026-12-02.md

const MST = "0319232069";
const ok = (data: unknown) => ({ data: { status: { error: false, code: "WBI0000", message: "OK" }, data } });
type Call = { method: string; url: string; params?: Record<string, unknown>; data?: Record<string, unknown>; responseType?: string };
const calls = (): Call[] => h.request.mock.calls.map((c) => c[0] as Call);

function routes(map: Record<string, unknown | ((c: Call) => unknown)>) {
    h.request.mockImplementation(async (c: Call) => {
        const key = `${c.method.toUpperCase()} ${c.url.replace("/api/v1/weinvoice", "")}`;
        if (!(key in map)) throw new Error(`unexpected ${key}`);
        const v = map[key];
        return typeof v === "function" ? (v as (c: Call) => unknown)(c) : v;
    });
}

const CHART = { accounts: [{ no: "156", name: "Hàng hoá", nature: "D", active: true, track: "", track_bank: false, fx: false, parent: null }], customized: false, defaults: {}, usage: [] };
const CATALOG = {
    groups: [{ code: "HH", name: "Hàng hoá", prefix: "HH", active: true, std: true, items: 1 }],
    units: [{ id: "7", name: "Cái", desc: "", aliases: "Pcs", active: true, items: 1 }],
    items: [{
        id: "11", code: "HH00001", name: "Bút", type: "goods", group: "HH", unit_id: "7", vat_rate: "10", tax_rdc: "yes",
        inv_acc: "156", exp_acc: "6321", rev_acc: "5111", disc_acc: "5211", allow_acc: "5213", rtn_acc: "5212",
        acc_edited: ["revAcc"], buy_desc: "", sell_desc: "", desc: "", sct_group: "", convs: [{ unit_id: "8", rate: "12.5", op: "mul", desc: "" }],
        active: true, created_at: "2026-12-02T00:00:00Z", updated_at: "2026-12-02T00:00:00Z",
    }],
};

beforeEach(() => {
    vi.clearAllMocks();
    h.source.DATA_SOURCE = "api";
    _resetLedgerCache();
});

describe("ledger catalogue (API)", () => {
    it("maps the wire catalogue to the screen shape", async () => {
        routes({ [`GET /companies/${MST}/catalog`]: ok(CATALOG) });
        await loadCatalog(MST);
        const [it0] = getItems(MST);
        expect(it0.unitId).toBe("7");
        expect(it0.accEdited).toEqual({ revAcc: true });
        expect(it0.convs[0]).toMatchObject({ unitId: "8", rate: 12.5 });
        expect(unitName(MST, "7")).toBe("Cái");
        expect(getUnits(MST)[0].aliases).toBe("Pcs");
    });

    it("sends accEdited as a key list and reloads chart + catalogue after saving an item", async () => {
        routes({
            [`GET /companies/${MST}/catalog`]: ok(CATALOG),
            [`GET /companies/${MST}/ledger/accounts`]: ok(CHART),
            [`POST /companies/${MST}/catalog/items`]: ok({ ok: true }),
        });
        await loadCatalog(MST);
        await loadChart(MST);
        const it = { ...blankItem(MST, "goods"), name: "Thước", accEdited: { expAcc: true } };
        expect(await saveItem(MST, it)).toEqual([]);
        const post = calls().find((c) => c.method.toUpperCase() === "POST")!;
        expect(post.data?.acc_edited).toEqual(["expAcc"]); // values stay as the server's ACC_KEYS (LedgerStandard)
        expect(post.data?.history).toBeUndefined();
        expect(calls().filter((c) => c.url.endsWith("/catalog")).length).toBe(2);
    });

    it("returns the server's field errors without reloading", async () => {
        routes({ [`POST /companies/${MST}/catalog/items`]: ok({ ok: false, errors: [{ field: "code", key: "cat.err.code_dup" }] }) });
        expect(await saveItem(MST, { ...blankItem(MST, "goods"), name: "X" })).toEqual([{ field: "code", key: "cat.err.code_dup" }]);
        expect(calls()).toHaveLength(1);
    });

    it("lets the server number a new unit (client ids are dropped)", async () => {
        routes({ [`POST /companies/${MST}/catalog/units`]: ok({ ok: true, id: "9" }), [`GET /companies/${MST}/catalog`]: ok(CATALOG) });
        const r = await saveUnit(MST, { id: "u-1733100000", name: "Hộp", desc: "", aliases: "", active: true });
        expect(r).toEqual({ err: null, id: "9" });
        expect(calls()[0].data?.id).toBe("");
    });

    it("asks the server for the Excel of the rows on screen (no workbook in the browser)", async () => {
        const blob = new Blob(["x"], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
        routes({ [`POST /companies/${MST}/catalog/items/export`]: { data: blob, headers: { "content-disposition": "attachment; filename*=UTF-8''Danh_muc_VTHH_0319232069.xlsx" } } });
        await downloadItems(MST, ["11", "3"]);
        expect(calls()[0]).toMatchObject({ data: { ids: ["11", "3"] }, responseType: "blob" });
        expect(h.download).toHaveBeenCalledWith(blob, "Danh_muc_VTHH_0319232069.xlsx");
    });

    it("refuses in mock mode with WBE3000", async () => {
        h.source.DATA_SOURCE = "mock";
        await expect(loadCatalog(MST)).rejects.toMatchObject({ code: "WBE3000" });
        expect(h.request).not.toHaveBeenCalled();
    });
});

// Catalog fixes F1/F3/F4/F2/F7 — audit weinvoice-v1-2-full-recheck-against-prototype-audit-2026-12-02 §3
const ACC = ["152", "153", "155", "156", "5111", "5112", "5113", "5118", "5211", "5212", "5213", "6321", "6322", "6427"];
const CHART2 = { ...CHART, accounts: ACC.map((no) => ({ no, name: no, nature: "D", active: true, track: "", track_bank: false, fx: false, parent: null })) };
const CATALOG2 = {
    groups: ["HH", "DV", "CCDC"].map((code) => ({ code, name: code, prefix: code, active: true, std: true, items: 0 })),
    units: [{ id: "7", name: "Cái", desc: "", aliases: "Chiếc", active: true, items: 1 }],
    items: [{
        id: "21", code: "CC00001", name: "Kìm", type: "tool", group: "CCDC", unit_id: "7", vat_rate: "5", tax_rdc: "no",
        inv_acc: "153", exp_acc: "6321", rev_acc: "5118", disc_acc: "5211", allow_acc: "5213", rtn_acc: "5212",
        acc_edited: [], buy_desc: "Mua kìm", sell_desc: "Bán kìm", desc: "Kìm điện", sct_group: "", convs: [],
        active: false, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z",
    }],
};
async function loadBoth() {
    routes({ [`GET /companies/${MST}/catalog`]: ok(CATALOG2), [`GET /companies/${MST}/ledger/accounts`]: ok(CHART2) });
    await loadCatalog(MST);
    await loadChart(MST);
}

describe("item Excel import — update keeps what the file does not say (F3)", () => {
    it("absent columns keep type, group, unit, VAT rate, tax reduction, descriptions and status", async () => {
        await loadBoth();
        const [r] = parseImport(MST, [{ "Mã (*)": "CC00001", "Tên (*)": "Kìm cách điện" }], "update");
        expect(r.status).toBe("update");
        expect(r.item).toMatchObject({
            name: "Kìm cách điện", type: "tool", group: "CCDC", unitId: "7", vatRate: "5", taxRdc: "no",
            buyDesc: "Mua kìm", sellDesc: "Bán kìm", desc: "Kìm điện", active: false, invAcc: "153",
        });
    });

    it("empty cells keep the stored value too", async () => {
        await loadBoth();
        const row = { "Mã (*)": "CC00001", "Tên (*)": "", "Tính chất": "", "Nhóm VTHH": "", "Đơn vị tính chính": "", "Thuế suất GTGT (%)": "", "Giảm thuế theo quy định": "", "Diễn giải khi mua": "", "Trạng thái": "" };
        const [r] = parseImport(MST, [row], "update");
        expect(r.item).toMatchObject({ name: "Kìm", type: "tool", group: "CCDC", vatRate: "5", taxRdc: "no", buyDesc: "Mua kìm", active: false });
    });

    it("a new row still takes the defaults of its type", async () => {
        await loadBoth();
        const [r] = parseImport(MST, [{ "Mã (*)": "HH00009", "Tên (*)": "Bút" }], "update");
        expect(r.item).toMatchObject({ type: "goods", group: "HH", vatRate: "", invAcc: "156" });
    });

    it("maps MISA's Tính chất names (F7)", async () => {
        await loadBoth();
        const out = parseImport(MST, [
            { "Mã (*)": "HH00010", "Tên (*)": "Giấy", "Tính chất": "Vật tư hàng hoá" },
            { "Mã (*)": "DV00010", "Tên (*)": "Phí", "Tính chất": "Chỉ là diễn giải" },
        ], "update");
        expect(out.map((x) => [x.status, x.item?.type])).toEqual([["new", "goods"], ["new", "service"]]);
    });
});

describe("item Excel import — server-refused rows (F4)", () => {
    it("returns the rows the server rejected with their reason keys", async () => {
        await loadBoth();
        const res = parseImport(MST, [{ "Mã (*)": "HH00011", "Tên (*)": "A" }, { "Mã (*)": "HH00012", "Tên (*)": "B" }], "update");
        routes({
            [`POST /companies/${MST}/catalog/items/batch`]: ok({ saved: 1, rows: [{ index: 0, id: "31", code: "HH00011", errors: [] }, { index: 1, id: null, code: "HH00012", errors: [{ field: "code", key: "cat.err.code_dup" }, { field: "name", key: "cat.err.code_dup" }] }] }),
            [`GET /companies/${MST}/catalog`]: ok(CATALOG2),
            [`GET /companies/${MST}/ledger/accounts`]: ok(CHART2),
        });
        const r = await applyImport(MST, res);
        expect(r.saved).toBe(1);
        expect(r.failed).toEqual([{ row: 3, code: "HH00012", name: "B", status: "error", msg: "cat.err.code_dup" }]);
    });
});

describe("item history (F2)", () => {
    it("reads the change log of one item", async () => {
        const log = [{ at: "2026-12-02T09:15:00Z", by: "an", what: "Sửa tên" }];
        routes({ [`GET /companies/${MST}/catalog/items/21/history`]: ok(log) });
        expect(await itemHistory(MST, "21")).toEqual(log);
    });
});

describe("account Excel import (F1)", () => {
    it("sends no nature / status when the column is absent, so the server keeps the stored value", () => {
        const rows = parseAccountImport([["Danh mục tài khoản"], ["Số tài khoản", "Tên tài khoản"], ["3341", "Phải trả CNV"]]);
        expect(rows).toEqual([{ no: "3341", name: "Phải trả CNV", nature: undefined, nameEn: undefined, nameKo: undefined, desc: undefined, active: undefined, parent: undefined }]);
    });

    it("reads the Vietnamese nature and status labels; blank or unknown cells stay undefined", () => {
        const rows = parseAccountImport([
            ["Số tài khoản", "Tên tài khoản", "Tính chất", "Trạng thái", "Tài khoản tổng hợp"],
            ["33411", "Lương", "Dư Có", "Ngừng theo dõi", "3341"],
            ["1121", "Tiền VND", "", "", ""],
            ["1122", "Ngoại tệ", "Không rõ", "Đang theo dõi", ""],
        ])!;
        expect(rows.map((r) => [r.nature, r.active, r.parent])).toEqual([["C", false, "3341"], [undefined, undefined, undefined], [undefined, true, undefined]]);
    });

    it("returns null without a Số tài khoản header", () => {
        expect(parseAccountImport([["Mã", "Tên"]])).toBeNull();
    });
});

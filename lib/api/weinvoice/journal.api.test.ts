import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ request: vi.fn(), download: vi.fn(), source: { DATA_SOURCE: "api" as "api" | "mock" } }));

vi.mock("@/lib/axios", async (io) => {
    const real = await io<typeof import("@/lib/axios")>();
    return { ...real, api: { ...real.api, request: h.request } };
});
vi.mock("@/lib/api/weinvoice/source", () => h.source);
vi.mock("@/lib/utils", async (io) => ({ ...(await io<typeof import("@/lib/utils")>()), downloadBlob: h.download }));

import {
    _resetJournalCache,
    editVoucher,
    exportJournal,
    openJournal,
    ruleInsertAt,
    ruleMatches,
    saveRule,
    setVoucherStatus,
    useJournal,
    type JournalEntry,
    type Period,
} from "@/lib/api/weinvoice/journal";

// Auto journal data access (UI Spec v1.2 §3.9, §3.13–3.15) — docs/features/weinvoice/weinvoice-auto-journal-v1-2-2026-12-02.md

const MST = "0319232069";
const P: Period = { taxId: MST, from: "2026-11-01", to: "2026-11-30", includeCashRegister: false };
const ok = (data: unknown) => ({ data: { status: { error: false, code: "WBI0000", message: "OK" }, data } });
type Call = { method: string; url: string; params?: Record<string, unknown>; data?: Record<string, unknown>; responseType?: string };
const calls = (): Call[] => h.request.mock.calls.map((c) => c[0] as Call);
const BASE = `/api/v1/weinvoice/companies/${MST}/journal`;

function routes(map: Record<string, unknown | ((c: Call) => unknown)>) {
    h.request.mockImplementation(async (c: Call) => {
        const key = `${c.method.toUpperCase()} ${c.url.replace(BASE, "")}`;
        if (!(key in map)) throw new Error(`unexpected ${key}`);
        const v = map[key];
        return typeof v === "function" ? (v as (c: Call) => unknown)(c) : v;
    });
}

const entry = (o: Record<string, unknown>) => ({
    id: "i1", line: "item", seq: 1, name: "Bút bi", cls: "goods", kind: 1, code: "BB01", unit: "Cái", qty: "10", price: "5000", rate: "10%",
    debit: "1561", credit: "331", main_side: "debit", fcy: "50000", amount: "50000", vat_calc: "5000", vat_alloc: "5000", vat_group: "10%",
    rule_id: null, from_orig: false, posted: true, desc: null, ...o,
});
const voucher = (o: Record<string, unknown> = {}) => ({
    inv_id: 101, direction: "purchase", date: "2026-11-05", template_no: "1", symbol: "C26TAA", number: "00000123", partner_mst: "0101243150",
    partner_name: "Công ty A", tthai: 4, cash_register: false, has_xml: true, vno: "PN0001", status: "draft", currency: "VND", rate: null, xml_rate: null,
    rate_edited: false, vat_src: "xml",
    entries: [
        entry({}),
        entry({ id: "i2", seq: 2, name: "Hàng khuyến mại", kind: 2, posted: false, fcy: "0", amount: "0" }),
        entry({ id: "v:10%:1", line: "vat", seq: null, name: null, cls: null, kind: null, code: null, debit: "1331", fcy: "5001", amount: "5001" }),
    ],
    edited: { i1: ["debit"] },
    cls: {},
    by_rule: 0,
    vat: {
        status: "round", src: "xml", unit: "1", basis: "ltsuat",
        lines: [{ seq: 1, rate: "10%", base: "50000", exact: "5000", calc: "5000", alloc: "5001", xml: null, qty_warn: false }],
        rates: [{ rate: "10%", lines: 1, base_lines: "50000", base_xml: "50000", tax_calc: "5000", tax_xml: "5001", status: "round", used: "5001", from_lines: true }],
        totals: { base_xml: "50000", tax_xml: "5001", total_xml: "55001", base_lines: "50000", tax_used: "5001", fees: "0", ok_base: true, ok_tax: true, ok_total: true },
    },
    flags: { outdated: false, src_changed: false, no_rate: false, total_bad: false, orig_exported: false, invalid_accounts: [] },
    related: { kind: "replace", symbol: "C26TAA", number: "00000150", inv_id: 120, vno: "PN0009", status: "draft" },
    exported_at: "2026-11-30T10:00:00Z", export_fmt: "general", updated_at: null, list_no: "BK01", non_taxable: "0", other: "0",
    ...o,
});
const rule = { id: 7, direction: "purchase", partner_mst: null, partner_name: null, keyword: "bút", match: "contains", line_kind: null, vat_rate: null, main: "1561", counter: "331", vat_acc: null, enabled: true, src: "learned", hits: 3, specificity: 3, created_at: "2026-11-01T00:00:00Z" };
const view = (vouchers: unknown[]) => ({ from: P.from, to: P.to, invoices: vouchers.length, skipped: { cancelled: 1, replaced: 0, cash_register: 2 }, created: 1, by_rule: 0, edited_sides: 1, vouchers, rules: [rule] });

beforeEach(() => {
    vi.clearAllMocks();
    h.source.DATA_SOURCE = "api";
    _resetJournalCache();
});

describe("auto journal (API)", () => {
    it("opens the period and maps vouchers, VAT reconciliation and rules to the screen shape", async () => {
        routes({ "POST /open": ok(view([voucher()])) });
        const v = await openJournal(P);

        const c = calls()[0];
        expect(c.data).toEqual({ from: P.from, to: P.to, include_cash_register: false });
        expect(v.skipped).toEqual({ cancelled: 1, replaced: 0, cashRegister: 2 });
        // unposted promo line is not an entry, but stays in the item list without an entry id
        expect(v.entries.map((e) => e.id)).toEqual(["101|i1", "101|v:10%:1"]);
        const m = v.meta["101"];
        expect(m.items).toEqual([
            expect.objectContaining({ seq: 1, name: "Bút bi", kind: "goods", entryId: "101|i1", rate: "10%" }),
            expect.objectContaining({ seq: 2, kind: "promo", entryId: undefined }),
        ]);
        expect(m.invStatus).toBe("replaced");
        expect(m.exportFmt).toBe("generic");
        expect(m.edited).toEqual({ "101|i1": { debit: true, credit: undefined } });
        expect(m.vat.lines[0].adj).toBe(1);
        expect(m.vat.totals.okTotal).toBe(true);
        expect(m.related).toMatchObject({ kind: "replace", invId: "120", vno: "PN0009" });
        expect(m.ext).toEqual({ listNo: "BK01", nonTaxable: 0, other: 0 });
        expect(v.entries[0]).toMatchObject({ caseKey: "goods", relVno: "PN0009", itemKind: "goods", itemCode: "BB01", vatRate: "10%", rate: 1 });
        expect(v.rules[0]).toMatchObject({ id: "7", keyword: "bút", src: "learned", hits: 3, partnerTaxId: undefined });
    });

    it("edits one entry and replaces only that voucher in the cached view", async () => {
        routes({
            "POST /open": ok(view([voucher(), voucher({ inv_id: 102, vno: "PN0002" })])),
            "PUT /vouchers/101/entries/i1": ok(voucher({ entries: [entry({ debit: "6422" })] })),
        });
        await openJournal(P);
        const hook = renderHook(() => useJournal(P));
        await act(() => editVoucher(P, { invId: "101", entryId: "i1" }, "debit", " 6422 "));

        const c = calls()[1];
        expect(c.method).toBe("put");
        expect(c.data).toEqual({ side: "debit", account: "6422" });
        const v = hook.result.current.view!;
        expect(v.entries.map((e) => `${e.id}:${e.debit}`)).toEqual(["101|i1:6422", "102|i1:1561", "102|v:10%:1:1331"]);
        expect(v.meta["102"].vno).toBe("PN0002");
        expect(calls()).toHaveLength(2);
    });

    it("approves by numeric invoice id and reloads the period", async () => {
        routes({ "POST /open": ok(view([voucher()])), "POST /vouchers/status": ok({ count: 1 }) });
        const n = await setVoucherStatus(P, ["101"], "approved");
        expect(n).toBe(1);
        expect(calls()[0].data).toEqual({ inv_ids: [101], status: "approved" });
        expect(calls().map((c) => c.url.replace(BASE, ""))).toEqual(["/vouchers/status", "/open"]);
    });

    it("saves a rule in the backend wire shape", async () => {
        routes({ "POST /rules": ok([rule]), "POST /open": ok(view([])) });
        await saveRule(P, { direction: "purchase", keyword: "bút", match: "equals", main: "1561", counter: "331", enabled: true, src: "learned" }, "7");
        expect(calls()[0].data).toEqual({
            id: 7, direction: "purchase", partner_mst: "", partner_name: "", keyword: "bút", match: "equals", line_kind: "", vat_rate: "", main: "1561",
            counter: "331", vat_acc: "", enabled: true, src: "learned",
            // UI Spec v1.4 §3.25 (record weinvoice-posting-rule-validity-2026-12-16): validity + "apply from"
            valid_from: "", valid_to: "", apply_from: "",
        });
    });

    it("downloads an import file (generic → general), counts vouchers from the header and reloads", async () => {
        routes({
            "POST /export": () => ({
                data: new Blob(["x"], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
                headers: { "content-disposition": 'attachment; filename="Nhap.xlsx"', "x-voucher-count": "2" },
            }),
            "POST /open": ok(view([])),
        });
        const n = await exportJournal(P, "generic", ["101", "102"]);
        expect(n).toBe(2);
        expect(calls()[0].data).toEqual({ from: P.from, to: P.to, format: "general", inv_ids: [101, 102] });
        expect(h.download).toHaveBeenCalledWith(expect.any(Blob), "Nhap.xlsx");
        expect(calls()).toHaveLength(2);
    });

    it("does not reload after the listing (nothing is marked exported)", async () => {
        routes({ "POST /export": () => ({ data: new Blob(["x"]), headers: { "x-voucher-count": "1" } }) });
        await exportJournal(P, "listing", ["101"]);
        expect(calls()).toHaveLength(1);
        expect(calls()[0].data).toMatchObject({ format: "listing" });
    });

    it("needs the server in mock mode", async () => {
        h.source.DATA_SOURCE = "mock";
        await expect(openJournal(P)).rejects.toMatchObject({ code: "WBE3000" });
        expect(h.request).not.toHaveBeenCalled();
    });
});

describe("rule matching (client preview)", () => {
    const e = (o: Partial<JournalEntry>): JournalEntry => ({
        id: "1|i1", entryId: "i1", invId: "1", direction: "purchase", date: "2026-11-01", ref: "C26TAA-1", vno: "PN1", partnerTaxId: "0101", partnerName: "A",
        desc: "", debit: "1561", credit: "331", amount: 1, cur: "VND", rate: 1, fcy: 1, caseKey: "goods", line: "item", itemName: "Bút bi xanh", itemKind: "goods", cls: "goods", vatRate: "10%", ...o,
    });
    const r = { direction: "purchase" as const, main: "6422", counter: "331", enabled: true };

    it("matches keywords without accents and by match mode", () => {
        expect(ruleMatches({ ...r, keyword: "BUT BI" }, e({}))).toBe(true);
        expect(ruleMatches({ ...r, keyword: "xanh", match: "starts" }, e({}))).toBe(false);
        expect(ruleMatches({ ...r, keyword: "bút bi xanh", match: "equals" }, e({}))).toBe(true);
    });

    it("never matches VAT lines, discounts without a discount condition, or another partner", () => {
        expect(ruleMatches({ ...r, keyword: "bút" }, e({ line: "vat" }))).toBe(false);
        expect(ruleMatches({ ...r }, e({ itemKind: "discount" }))).toBe(false);
        expect(ruleMatches({ ...r, lineKind: "discount" }, e({ itemKind: "discount" }))).toBe(true);
        expect(ruleMatches({ ...r, partnerTaxId: "0202" }, e({}))).toBe(false);
        expect(ruleMatches({ ...r, vatRate: "8%" }, e({}))).toBe(false);
    });

    it("lets only condition-free-of-lines rules post a whole invoice", () => {
        expect(ruleMatches({ ...r, partnerTaxId: "0101" }, e({ line: "main" }))).toBe(true);
        expect(ruleMatches({ ...r, keyword: "bút" }, e({ line: "main" }))).toBe(false);
    });

    it("places a new rule before the first less specific one", () => {
        const list = [{ partnerTaxId: "1", keyword: "a" }, { keyword: "b" }, { partnerTaxId: "2" }, {}];
        expect(ruleInsertAt(list, { partnerTaxId: "3", keyword: "c" })).toBe(1);
        expect(ruleInsertAt(list, { keyword: "c" })).toBe(2);
        expect(ruleInsertAt(list, {})).toBe(4);
    });
});

describe("VAT reconciliation wire (J4 / J5)", () => {
    it("maps rates[].tax_pct and totals.ok_sum; absent → null", async () => {
        const base = voucher().vat;
        routes({
            "POST /open": ok(
                view([
                    voucher({ vat: { ...base, rates: [{ ...base.rates[0], tax_pct: "5000" }], totals: { ...base.totals, ok_sum: false } } }),
                    voucher({ inv_id: 102, vno: "PN0002" }),
                ]),
            ),
        });
        const v = await openJournal(P);
        expect(v.meta["101"].vat.rates[0].taxPct).toBe(5000);
        expect(v.meta["101"].vat.totals.okSum).toBe(false);
        expect(v.meta["102"].vat.rates[0].taxPct).toBeNull();
        expect(v.meta["102"].vat.totals.okSum).toBeNull();
    });
});

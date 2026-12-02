import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ request: vi.fn(), source: { DATA_SOURCE: "api" as "api" | "mock" } }));

vi.mock("@/lib/axios", async (io) => {
    const real = await io<typeof import("@/lib/axios")>();
    return { ...real, api: { ...real.api, request: h.request } };
});
vi.mock("@/lib/api/weinvoice/source", () => h.source);

import { kpisFor, listInvoices, loadInvoiceDetail, totalsByCurrency, type ApiInvoice } from "@/lib/api/weinvoice/invoices";
import { resetState } from "@/lib/api/weinvoice/store";

// Invoice tax reconciliation + exchange-rate fixes (UI Spec v1.2 §3.13, §3.14; prototype parity D2, D4).

const MST = "0100000001";
const ok = (data: unknown) => ({ data: { status: { error: false, code: "WBI0000", message: "OK" }, data } });

beforeEach(() => {
    h.source.DATA_SOURCE = "api";
    h.request.mockReset();
    resetState();
});

const inv = (id: string, currency: string, total: number, rate: number | null, o: Record<string, unknown> = {}) =>
    ({ id, direction: "purchase", issueDate: "2026-11-05", currency, preTax: total, tax: 0, fee: 0, total, status: "original", items: [], files: [], tags: [], exchangeRate: rate, ...o }) as unknown as ApiInvoice;

describe("D4 — a foreign currency without exchange rate is never counted 1:1", () => {
    it("totals bar (mock rows): counted as 'thiếu tỷ giá', left out of the VND total", () => {
        const rows = [inv("a", "VND", 1_000, 1), inv("b", "USD", 100, 25_000), inv("c", "USD", 50, null), inv("d", "USD", 70, null, { status: "cancelled" })];
        const usd = totalsByCurrency(rows).find((t) => t.currency === "USD")!;
        expect(usd).toMatchObject({ count: 3, total: 150, totalVnd: 2_500_000, missingRate: 1 });
        expect(totalsByCurrency(rows).find((t) => t.currency === "VND")!.missingRate).toBe(0);
    });

    it("KPIs (VND): the rate-less invoice adds 0, not its foreign amount", () => {
        const k = kpisFor(MST, "2026-11-01", "2026-11-30", [inv("a", "VND", 1_000, 1), inv("c", "USD", 50, null)]);
        expect(k.total).toBe(1_000);
        expect(k.preTax).toBe(1_000);
    });

    it("GET /invoices: kpis.by_currency[].missing_rate → missingRate", async () => {
        h.request.mockImplementation(async () =>
            ok({
                rows: [], total_count: 0, page: 0, size: 20, incomplete_periods: [],
                kpis: { count: 3, pre_tax: 0, tax: 0, total: 0, by_currency: [{ currency: "USD", count: 3, pre_tax: 150, tax: 0, fee: 0, total: 150, total_vnd: 2_500_000, missing_rate: 2 }] },
            }),
        );
        const res = await listInvoices({ taxId: MST, direction: "purchase", from: "2026-11-01", to: "2026-11-30", page: 1, size: 20 });
        expect(res.kpis.byCurrency[0].missingRate).toBe(2);
    });
});

describe("D2 — detail carries the XML line tax, TLCKhau % and the reconciliation verdict", () => {
    it("maps items[].tax_xml / discount_rate and vat.status / totals.ok_total → vatCheck", async () => {
        h.request.mockImplementation(async () =>
            ok({
                id: "o", direction: "purchase", issue_date: "2026-11-05", template_no: "1", symbol: "C26TAA", number: "7",
                seller: { tax_id: "0300000009", name: "NCC" }, buyer: { tax_id: MST, name: "Cty" }, currency: "VND", exchange_rate: 1,
                pre_tax: 1_000, tax: 100, total: 1_100, total_vnd: 1_100, status: "original", cqt_code: "M", provider: null, provider_tax_id: null,
                provider_known: false, source: "gdt", synced_at: "",
                items: [
                    { line_no: 1, line_kind: 1, name: "A", unit: "Cái", qty: 3, price: 333.33, amount: 1_000, vat_rate: 10, vat_rate_label: "10%", tax_amount: 100, tax_xml: 99, discount_rate: 5 },
                ],
                vat: { status: "abnormal", src: "xml", unit: 1, totals: { ok_total: false } },
            }),
        );
        const d = (await loadInvoiceDetail("o"))!;
        expect(d.items[0]).toMatchObject({ taxAmount: 100, taxXml: 99, discountRate: 5 });
        expect(d.vatCheck).toEqual({ status: "abnormal", okTotal: false });
    });

    it("an older backend without `vat` → no vatCheck (the screen keeps its own total check)", async () => {
        h.request.mockImplementation(async () =>
            ok({
                id: "p", direction: "purchase", issue_date: "2026-11-05", template_no: "1", symbol: "C26TAA", number: "8",
                seller: { tax_id: "0300000009" }, buyer: { tax_id: MST }, currency: "VND", pre_tax: 1, tax: 0, total: 1, status: "original",
                cqt_code: "", provider: null, provider_tax_id: null, provider_known: false, source: "gdt", synced_at: "",
                items: [{ line_no: 1, line_kind: 1, name: "A", qty: 1, price: 1, amount: 1, vat_rate: 0, tax_amount: 0 }],
            }),
        );
        const d = (await loadInvoiceDetail("p"))!;
        expect(d.vatCheck).toBeUndefined();
        expect(d.items[0].discountRate).toBeUndefined();
    });
});

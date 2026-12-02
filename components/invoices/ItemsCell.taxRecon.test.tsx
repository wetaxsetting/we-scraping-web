import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ source: { DATA_SOURCE: "api" as "api" | "mock" }, detail: vi.fn() }));

vi.mock("next/navigation", () => ({
    useSearchParams: () => new URLSearchParams(),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
    usePathname: () => "/invoices/purchase",
}));
vi.mock("@/lib/api/weinvoice/source", () => h.source);
vi.mock("@/lib/api/weinvoice/invoices", async (io) => ({ ...(await io<typeof import("@/lib/api/weinvoice/invoices")>()), loadInvoiceDetail: h.detail }));

import { InvoiceTotals } from "@/components/invoices/InvoiceTotals";
import { ItemsCell, ItemsTable } from "@/components/invoices/ItemsCell";
import { DialogProvider } from "@/components/shared/dialog";
import type { ApiInvoice, InvoiceKpis } from "@/lib/api/weinvoice/invoices";
import { resetState } from "@/lib/api/weinvoice/store";
import { LocaleProvider } from "@/lib/i18n";
import type { Invoice } from "@/lib/weinvoice/types";

// Invoice items popup / hover list / totals bar — prototype parity (UI Spec v1.2 B7, B8, B12, §3.14).

const base = {
    id: "i1", direction: "purchase", issueDate: "2026-11-05", templateNo: "1", symbol: "C26TAA", number: "12",
    sellerTaxId: "0300000009", sellerName: "NCC", sellerAddress: "", buyerTaxId: "0100000001", buyerName: "Cty", buyerAddress: "",
    currency: "VND", preTax: 300_000, tax: 24_000, total: 324_000, status: "original", cqtCode: "M1", provider: "", lookupCode: "", lookupUrl: "",
    paymentMethod: "TM/CK",
    items: [
        { name: "Bút bi", unit: "Hộp", qty: 2, price: 100_000, amount: 200_000, vatRate: 8, kind: "goods", taxAmount: 16_000, vatLabel: "8%" },
        { name: "Giấy A4", unit: "Ram", qty: 2, price: 50_000, amount: 100_000, vatRate: 8, kind: "goods", taxAmount: 8_000, vatLabel: "8%", discountRate: 7.5 },
    ],
    files: [], tags: [], source: "gdt", syncedAt: "", exchangeRate: 1, totalVnd: 324_000,
} as unknown as ApiInvoice;

const inLocale = (ui: React.ReactNode) =>
    render(
        <LocaleProvider>
            <DialogProvider>{ui}</DialogProvider>
        </LocaleProvider>,
    );

beforeEach(() => {
    window.localStorage.setItem("wecms_locale", "VI");
    h.source.DATA_SOURCE = "api";
    h.detail.mockReset();
    resetState();
});

describe("D2 Chi tiết hàng hoá — backend reconciliation drives the warning", () => {
    it("⚠ when the backend says the VAT is abnormal, even though pre-tax + tax = total", () => {
        inLocale(<ItemsTable inv={{ ...base, vatCheck: { status: "abnormal", okTotal: true } } as Invoice} />);
        expect(screen.getByTestId("items-on-invoice")).toHaveTextContent("⚠");
        expect(screen.getByTestId("items-on-invoice")).toHaveTextContent("thuế lệch bất thường");
    });

    it("⚠ when the backend says the total payment does not add up", () => {
        inLocale(<ItemsTable inv={{ ...base, vatCheck: { status: "match", okTotal: false } } as Invoice} />);
        expect(screen.getByTestId("items-on-invoice")).toHaveTextContent("⚠");
    });

    it("no ⚠ for a rounding difference the backend reconciled", () => {
        inLocale(<ItemsTable inv={{ ...base, vatCheck: { status: "round", okTotal: true } } as Invoice} />);
        expect(screen.getByTestId("items-on-invoice")).not.toHaveTextContent("⚠");
    });

    it("discount cell falls back to TLCKhau % when the line has no discount amount", () => {
        inLocale(<ItemsTable inv={base as Invoice} />);
        const rows = screen.getAllByTestId("items-row");
        expect(rows[1]).toHaveTextContent("7.5%");
        expect(rows[0]).not.toHaveTextContent("%0"); // first line: no rate → "0"
    });
});

describe("D1 hover list — every line, loaded on the first hover (api row has only a 3-name preview)", () => {
    it("loads the detail once and lists every line with its kind as i/n", async () => {
        vi.useFakeTimers();
        try {
            const row = { ...base, items: [], itemNames: ["A", "B", "C"], itemCount: 5 } as unknown as Invoice;
            const lines = ["A", "B", "C", "D"].map((name) => ({ name, unit: "", qty: 1, price: 1, amount: 1, vatRate: 8, kind: "goods" }));
            h.detail.mockResolvedValue({ ...row, items: [...lines, { name: "Ghi chú cuối", unit: "", qty: 0, price: 0, amount: 0, vatRate: 0, kind: "note" }] });
            inLocale(<ItemsCell inv={row} />);
            const cell = screen.getByTestId("items-cell");
            fireEvent.mouseEnter(cell);
            await act(async () => {
                vi.advanceTimersByTime(300);
            });
            expect(h.detail).toHaveBeenCalledTimes(1);
            expect(h.detail).toHaveBeenCalledWith("i1");
            vi.useRealTimers();
            await waitFor(() => expect(screen.getAllByTestId("items-tip-line")).toHaveLength(5));
            const tip = screen.getAllByTestId("items-tip-line");
            expect(tip[0]).toHaveTextContent("Hàng hoá, dịch vụ");
            expect(tip[0]).toHaveTextContent("1/5");
            expect(tip[4]).toHaveTextContent("Ghi chú");
            expect(tip[4]).toHaveTextContent("5/5");
            expect(tip[3]).toHaveTextContent("D");

            fireEvent.mouseLeave(cell);
            fireEvent.mouseEnter(cell);
            expect(h.detail).toHaveBeenCalledTimes(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it("mock mode never calls the server: the row's own lines are listed", async () => {
        h.source.DATA_SOURCE = "mock";
        vi.useFakeTimers();
        try {
            inLocale(<ItemsCell inv={base as Invoice} />);
            fireEvent.mouseEnter(screen.getByTestId("items-cell"));
            act(() => {
                vi.advanceTimersByTime(300);
            });
            expect(h.detail).not.toHaveBeenCalled();
            expect(screen.getAllByTestId("items-tip-line")).toHaveLength(2);
            expect(screen.getAllByTestId("items-tip-line")[1]).toHaveTextContent("2/2");
        } finally {
            vi.useRealTimers();
        }
    });
});

describe("D4 totals bar — 'n HĐ thiếu tỷ giá'", () => {
    const kpis = (byCurrency: InvoiceKpis["byCurrency"]): InvoiceKpis => ({
        count: 3, preTax: 0, tax: 0, total: 0, missingXml: 0, missingPdf: 0, salesCount: 0, purchaseCount: 3, salesTotal: 0, purchaseTotal: 0, fee: 0, byCurrency,
    });

    it("shows the missing-rate count next to the currency that has it, and nothing when 0", () => {
        inLocale(
            <InvoiceTotals
                count={3}
                kpis={kpis([
                    { currency: "VND", count: 1, preTax: 100, tax: 10, fee: 0, total: 110, totalVnd: 110, missingRate: 0 },
                    { currency: "USD", count: 2, preTax: 200, tax: 20, fee: 0, total: 220, totalVnd: 0, missingRate: 2 },
                ])}
            />,
        );
        const miss = screen.getAllByTestId("inv-total-fx-missing");
        expect(miss).toHaveLength(1);
        expect(miss[0]).toHaveTextContent("2 HĐ thiếu tỷ giá");
    });
});

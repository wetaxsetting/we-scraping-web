import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
    useSearchParams: () => new URLSearchParams(),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
    usePathname: () => "/tax/journal",
}));

import { StateCell, VatRecon } from "@/components/tax/JournalPage";
import { DialogProvider } from "@/components/shared/dialog";
import type { VatCheck, VoucherMeta } from "@/lib/api/weinvoice/journal";
import { LocaleProvider } from "@/lib/i18n";

// Auto journal (UI Spec v1.2 §3.14) — prototype parity of the voucher header kind chip (J3), the "LTSuat" totals row
// (J4) and the per-rate "XML tax ≠ XML base × rate" warning (J5).

const inLocale = (ui: React.ReactNode) =>
    render(
        <LocaleProvider>
            <DialogProvider>{ui}</DialogProvider>
        </LocaleProvider>,
    );

const chk = (o: Partial<VatCheck> = {}, totals: Partial<VatCheck["totals"]> = {}): VatCheck => ({
    status: "round",
    src: "xml",
    unit: 1,
    basis: "ltsuat",
    lines: [],
    rates: [{ rate: "10%", lines: 2, baseLines: 50_000, baseXml: 50_000, taxCalc: 5_000, taxXml: 5_001, status: "round", used: 5_001, fromLines: true, taxPct: 5_000 }],
    ...o,
    totals: { baseXml: 50_000, taxXml: 5_001, totalXml: 55_001, baseLines: 50_000, taxUsed: 5_001, fees: 0, okBase: true, okTax: true, okTotal: true, okSum: true, ...totals },
});

beforeEach(() => {
    window.localStorage.setItem("wecms_locale", "VI");
});

describe("VatRecon — totals table and per-rate XML self-check", () => {
    it("J4: 4th row 'LTSuat' shows ✓ / ✗ from okSum and '—' when the XML has no per-rate totals", () => {
        const { unmount } = inLocale(<VatRecon chk={chk()} cur="VND" lock={false} onSrc={() => {}} />);
        const row = screen.getByTestId("jd-recon-sum");
        expect(row).toHaveTextContent("Σ các thuế suất = tổng hoá đơn");
        expect(row).toHaveTextContent("LTSuat");
        expect(row).toHaveTextContent("✓");
        expect(within(screen.getByTestId("jd-recon-totals")).getAllByRole("row")).toHaveLength(5); // header + 4
        unmount();

        const bad = inLocale(<VatRecon chk={chk({}, { okSum: false })} cur="VND" lock={false} onSrc={() => {}} />);
        expect(screen.getByTestId("jd-recon-sum")).toHaveTextContent("✗");
        bad.unmount();

        inLocale(<VatRecon chk={chk({}, { okSum: null })} cur="VND" lock={false} onSrc={() => {}} />);
        const none = screen.getByTestId("jd-recon-sum");
        expect(none).toHaveTextContent("—");
        expect(none).not.toHaveTextContent("✓");
        expect(none).not.toHaveTextContent("✗");
    });

    it("J5: ⚠ on a rate whose XML tax differs from XML base × rate by more than one unit; none within one unit", () => {
        const rate = chk().rates[0];
        const { unmount } = inLocale(<VatRecon chk={chk({ rates: [{ ...rate, taxXml: 5_100, taxPct: 5_000 }] })} cur="VND" lock={false} onSrc={() => {}} />);
        const warn = screen.getByTestId("jd-recon-xml-self");
        expect(warn).toHaveTextContent("⚠");
        expect(warn.getAttribute("title")).toContain("Thuế XML ≠ Tiền hàng XML × thuế suất");
        expect(warn.getAttribute("title")).toContain("5.000");
        unmount();

        // 5.001 vs 5.000 = one unit → rounding, no warning; no per-rate base (taxPct null) → no warning
        const { unmount: u2 } = inLocale(<VatRecon chk={chk()} cur="VND" lock={false} onSrc={() => {}} />);
        expect(screen.queryByTestId("jd-recon-xml-self")).toBeNull();
        u2();
        inLocale(<VatRecon chk={chk({ rates: [{ ...rate, taxXml: 9_999, taxPct: null }] })} cur="VND" lock={false} onSrc={() => {}} />);
        expect(screen.queryByTestId("jd-recon-xml-self")).toBeNull();
    });
});

describe("StateCell — voucher group header", () => {
    it("J3: shows the voucher kind chip (jn.kind.<caseKey>)", () => {
        const meta = {
            invId: "101", vno: "PN0001", status: "draft", cur: "VND", rate: null, xmlRate: null, rateEdited: false, vatSrc: "xml",
            invStatus: "original", templateNo: "1", symbol: "C26TAA", number: "123", cashRegister: false, hasXml: true, outdated: false,
            srcChanged: false, noRate: false, totalBad: false, origExported: false, invalidAccounts: [], vat: chk(), items: [],
            ext: { nonTaxable: 0, other: 0 }, edited: {},
        } as unknown as VoucherMeta;
        const g = {
            invId: "101", date: "2026-11-05", number: "123", ref: "1-C26TAA-123", vno: "PN0001", cur: "VND", rate: null, direction: "purchase",
            partnerName: "Công ty A", partnerTaxId: "0101243150", caseKey: "service", edited: false, lines: [], pairs: [],
        };
        const noop = () => {};
        const rs = { meta, expanded: false, onExpand: noop, onBulk: noop, onCls: noop, ruleNo: {}, onRate: noop, onUnlock: noop, onRemove: noop, onRepropose: noop, onVatSrc: noop };
        inLocale(<StateCell g={g as never} rs={rs as never} />);
        expect(screen.getByTestId("jn-kind")).toHaveTextContent("dịch vụ");
        expect(within(screen.getByTestId("jn-state")).getByText("Cần kiểm")).toBeInTheDocument();
    });
});

import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Modal } from "@/components/shared/Modal";
import { AccountPicker } from "@/components/tax/AccountPicker";
import type { LedgerAccount } from "@/lib/api/weinvoice/ledger";
import { LocaleProvider } from "@/lib/i18n";

// Voucher detail: the compact account picker must work inside a Radix modal dialog.
// Bug: docs/bugs/weinvoice-journal-voucher-detail-account-picker-fix-2026-12-04.md

const ACC = [
    { no: "153", name: "Công cụ, dụng cụ", nature: "debit", active: true },
    { no: "156", name: "Hàng hóa", nature: "debit", active: true },
    { no: "6427", name: "Chi phí dịch vụ mua ngoài", nature: "debit", active: true },
] as unknown as LedgerAccount[];

function Picker({ onChange }: { onChange: (v: string) => void }) {
    const [v, setV] = useState("156");
    return <AccountPicker compact width={96} value={v} onChange={(x) => { setV(x); onChange(x); }} accounts={ACC} suggested={["153"]} testId="jn-debit" />;
}

// the dropdown = the element holding the search box (does not rely on a test id, so the test also runs on old code)
const popOf = () => screen.getByRole("textbox").parentElement!.parentElement!;

const wrap = (ui: React.ReactNode) => render(<LocaleProvider>{ui}</LocaleProvider>);

beforeEach(() => {
    window.localStorage.setItem("wecms_locale", "VI");
});

describe("AccountPicker compact", () => {
    it("inside a dialog: renders the list inside the dialog and a pick reaches onChange", () => {
        const spy = vi.fn();
        wrap(
            <Modal open onClose={() => {}} title="HĐ">
                <Picker onChange={spy} />
            </Modal>,
        );
        fireEvent.click(screen.getByTestId("jn-debit"));
        const pop = popOf();
        const dialog = screen.getByRole("dialog");
        expect(dialog.contains(pop)).toBe(true);
        expect(pop.style.position).toBe("absolute");

        fireEvent.change(pop.querySelector("input")!, { target: { value: "cong cu" } });
        const rows = [...pop.querySelectorAll("button")];
        expect(rows.map((b) => b.textContent)).toEqual(["153Công cụ, dụng cụ"]);
        fireEvent.click(rows[0]);
        expect(spy).toHaveBeenCalledWith("153");
        expect(screen.getByTestId("jn-debit").getAttribute("data-value")).toBe("153");
        expect(screen.queryByRole("textbox")).toBeNull();
    });

    it("on the page: keeps the fixed dropdown in document.body", () => {
        const spy = vi.fn();
        wrap(<Picker onChange={spy} />);
        fireEvent.click(screen.getByTestId("jn-debit"));
        const pop = popOf();
        expect(pop.parentElement).toBe(document.body);
        expect(pop.style.position).toBe("fixed");
        fireEvent.keyDown(pop.querySelector("input")!, { key: "Enter" });
        expect(spy).toHaveBeenCalledWith("153"); // suggested first
    });
});

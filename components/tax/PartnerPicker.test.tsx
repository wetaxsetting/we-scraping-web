import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PartnerPicker } from "@/components/tax/PartnerPicker";
import { LocaleProvider } from "@/lib/i18n";

// Auto journal rule dialog — searchable partner picker (UI Spec v1.2 PartnerPicker).
// Record: docs/issues/weinvoice-journal-rule-partner-picker-2026-12-04.md

const PARTNERS: [string, string][] = [
    ["0100109106", "Tổng Công ty Viễn thông Viettel"],
    ["0302035520", "Công ty CP Ánh Dương Việt Nam"],
    ["0312650437", "Công ty TNHH Grab"],
];

function Host({ initial = "", onChange }: { initial?: string; onChange?: (v: string) => void }) {
    const [v, setV] = useState(initial);
    return (
        <LocaleProvider>
            <PartnerPicker value={v} onChange={(x) => { setV(x); onChange?.(x); }} partners={PARTNERS} testId="rule-partner" />
        </LocaleProvider>
    );
}

const open = () => fireEvent.click(screen.getByTestId("rule-partner"));
const search = (q: string) => fireEvent.change(screen.getByTestId("partner-picker-search"), { target: { value: q } });
const rows = () => screen.queryAllByRole("button").filter((b) => /^\d{10}/.test(b.textContent ?? ""));

beforeEach(() => {
    window.localStorage.setItem("wecms_locale", "VI");
});

describe("PartnerPicker", () => {
    it("shows 'any partner' when empty and lists every partner plus the any-partner row", () => {
        render(<Host />);
        expect(screen.getByTestId("rule-partner").textContent).toContain("Tất cả đối tác");
        open();
        expect(screen.getByPlaceholderText("Gõ MST hoặc tên đối tác…")).toBeTruthy();
        expect(rows()).toHaveLength(3);
        expect(screen.getAllByText("— Tất cả đối tác —").length).toBe(2); // button label + list row
    });

    it("filters by part of the tax ID", () => {
        render(<Host />);
        open();
        search("0302");
        expect(rows().map((b) => b.textContent)).toEqual(["0302035520Công ty CP Ánh Dương Việt Nam"]);
    });

    it("filters by name without accents and case", () => {
        render(<Host />);
        open();
        search("anh duong");
        expect(rows()).toHaveLength(1);
        search("VIEN THONG");
        expect(rows()[0].textContent).toContain("0100109106");
    });

    it("shows the empty message when nothing matches", () => {
        render(<Host />);
        open();
        search("không có");
        expect(rows()).toHaveLength(0);
        expect(screen.getByText("Không có đối tác phù hợp")).toBeTruthy();
    });

    it("Enter picks the first match and emits only a real tax ID", () => {
        const spy = vi.fn();
        render(<Host onChange={spy} />);
        open();
        search("grab");
        fireEvent.keyDown(screen.getByTestId("partner-picker-search"), { key: "Enter" });
        expect(spy).toHaveBeenLastCalledWith("0312650437");
        expect(screen.queryByTestId("partner-picker-search")).toBeNull();
        expect(screen.getByTestId("rule-partner").getAttribute("data-value")).toBe("0312650437");
    });

    it("Enter with no match does not emit free text", () => {
        const spy = vi.fn();
        render(<Host onChange={spy} />);
        open();
        search("abc xyz");
        fireEvent.keyDown(screen.getByTestId("partner-picker-search"), { key: "Enter" });
        expect(spy).not.toHaveBeenCalled();
    });

    it("clear button and the any-partner row reset to ''", () => {
        const spy = vi.fn();
        render(<Host initial="0100109106" onChange={spy} />);
        expect(screen.getByTestId("rule-partner").textContent).toContain("Viettel");
        fireEvent.click(screen.getByTestId("partner-picker-clear"));
        expect(spy).toHaveBeenLastCalledWith("");
        open();
        fireEvent.click(screen.getAllByText("— Tất cả đối tác —")[1]);
        expect(spy).toHaveBeenLastCalledWith("");
    });

    it("keeps showing a saved tax ID that is not in the list", () => {
        render(<Host initial="9999999999" />);
        expect(screen.getByTestId("rule-partner").textContent).toContain("9999999999");
    });
});

import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
    useSearchParams: () => new URLSearchParams(),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
    usePathname: () => "/tax/journal",
}));

import { pickExport } from "@/components/tax/JournalPage";
import en from "@/locales/en.json";
import ko from "@/locales/ko.json";
import vi_ from "@/locales/vi.json";

// "Tải file nhập" / "Bảng kê" with nothing to export — say why and what to do next.
// Record: docs/issues/weinvoice-journal-export-empty-message-2026-12-04.md

type St = "draft" | "approved" | "exported";
const m = (status: St, o: { srcChanged?: boolean; noRate?: boolean } = {}) => ({ status, srcChanged: false, noRate: false, ...o });
const DEF = { withExported: false, onlyApproved: true };

describe("pickExport", () => {
    it("exports approved vouchers only by default (UI Spec v1.2 filter unchanged)", () => {
        const meta = { a: m("draft"), b: m("approved"), c: m("exported"), d: m("approved", { noRate: true }), e: m("approved", { srcChanged: true }) };
        expect(pickExport(["a", "b", "c", "d", "e"], meta, DEF)).toEqual({ ids: ["b"] });
        expect(pickExport(["a", "b", "c"], meta, { withExported: true, onlyApproved: true }).ids).toEqual(["b", "c"]);
        expect(pickExport(["a", "b", "c"], meta, { withExported: false, onlyApproved: false }).ids).toEqual(["a", "b"]);
    });

    it("all drafts (the reported case: 0/377 approved) → not_approved", () => {
        expect(pickExport(["a", "b"], { a: m("draft"), b: m("draft") }, DEF)).toEqual({ ids: [], reason: "not_approved" });
    });

    it("everything already exported → all_exported", () => {
        expect(pickExport(["a", "b"], { a: m("exported"), b: m("exported") }, DEF)).toEqual({ ids: [], reason: "all_exported" });
    });

    it("XML changed / no exchange rate / no meta → other", () => {
        const meta = { a: m("approved", { srcChanged: true }), b: m("approved", { noRate: true }) };
        expect(pickExport(["a", "b", "x"], meta, DEF)).toEqual({ ids: [], reason: "other" });
        expect(pickExport([], {}, DEF)).toEqual({ ids: [], reason: "other" });
    });

    it("the three messages exist in VI / EN / KO", () => {
        for (const loc of [vi_, en, ko] as Record<string, string>[]) {
            for (const k of ["jn.nothing_approved", "jn.nothing_all_exported", "jn.nothing_export"]) expect(loc[k], k).toBeTruthy();
        }
        expect((vi_ as Record<string, string>)["jn.nothing_approved"]).toContain("Chỉ xuất hoá đơn đã duyệt");
    });
});

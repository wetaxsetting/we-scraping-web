import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ path: "/tools/taxpayer-lookup" }));
vi.mock("next/navigation", () => ({ usePathname: () => h.path, useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

import ComingSoon from "@/components/soon/ComingSoon";
import Sidebar from "@/components/layout/Sidebar";
import { ComingSoonCard } from "@/components/checks/ComingSoonCard";
import { LocaleProvider } from "@/lib/i18n";
import { resetState } from "@/lib/api/weinvoice/store";

// docs/issues/weinvoice-roadmap-and-simulation-labels-cleanup-2026-12-07.md — no phase / roadmap / MVP wording for users.

const internal = /\bMVP\b|Lộ trình|lộ trình|Function List|WBS|UI Spec|MÔ PHỎNG|\bP[1-7]\b/;

beforeEach(() => resetState());

describe("roadmap / MVP labels", () => {
    it("the simulated screens show a plain 'Sắp ra mắt' page", () => {
        for (const path of ["/tools/taxpayer-lookup", "/tax/filed", "/tools/pdf-merge", "/reports/listing"]) {
            h.path = path;
            const { container, unmount } = render(<LocaleProvider><ComingSoon /></LocaleProvider>);
            expect(screen.getByText("Sắp ra mắt")).toBeTruthy();
            expect(container.textContent).not.toMatch(internal);
            unmount();
        }
    });

    it("the sidebar carries no phase badges or spec footer", () => {
        for (const path of ["/tax/vat-return", "/reports/listing", "/tools/xml-viewer"]) {
            h.path = path;
            const { container, unmount } = render(<LocaleProvider><Sidebar open onClose={() => {}} /></LocaleProvider>);
            expect(container.textContent).not.toMatch(internal);
            unmount();
        }
    });

    it("a check without real data is a 'Sắp ra mắt' card, not a run button", () => {
        render(<LocaleProvider><ComingSoonCard icon={<span />} title="Trạng thái nhà cung cấp" hint="x" /></LocaleProvider>);
        expect(screen.getByText("Sắp ra mắt")).toBeTruthy();
        expect(screen.queryByRole("button")).toBeNull();
    });
});

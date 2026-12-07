import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ path: "/tools/taxpayer-lookup" }));
vi.mock("next/navigation", () => ({ usePathname: () => h.path, useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

import ComingSoon from "@/components/soon/ComingSoon";
import Sidebar from "@/components/layout/Sidebar";
import InvoiceCheckPage from "@/components/checks/InvoiceCheckPage";
import SupplierRiskPage from "@/components/checks/SupplierRiskPage";
import FiledPage from "@/components/tax/FiledPage";
import TaxpayerLookupPage from "@/components/tools/TaxpayerLookupPage";
import { DialogProvider } from "@/components/shared/dialog";
import { LocaleProvider } from "@/lib/i18n";
import { resetState } from "@/lib/api/weinvoice/store";

// docs/issues/weinvoice-roadmap-and-simulation-labels-cleanup-2026-12-07.md — no phase / roadmap / MVP wording for users.

const internal = /\bMVP\b|Lộ trình|lộ trình|Function List|WBS|UI Spec|MÔ PHỎNG|\bP[1-7]\b/;

beforeEach(() => resetState());

describe("roadmap / MVP labels", () => {
    it("a roadmap screen shows a plain 'Sắp ra mắt' page", () => {
        for (const path of ["/tools/pdf-merge", "/reports/listing"]) {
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

    it("the check / filed / lookup screens keep their content but drop the MVP banners and notes", () => {
        for (const Page of [InvoiceCheckPage, SupplierRiskPage, FiledPage, TaxpayerLookupPage]) {
            const { container, unmount } = render(<LocaleProvider><DialogProvider><Page /></DialogProvider></LocaleProvider>);
            expect(container.textContent).not.toMatch(internal);
            expect(container.textContent).not.toMatch(/Bản chính thức: weinvoice-api/);
            unmount();
        }
    });
});

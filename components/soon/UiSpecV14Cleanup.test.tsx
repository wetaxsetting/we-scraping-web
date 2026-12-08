import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

import ConnectionsPage from "@/components/connections/ConnectionsPage";
import SyncDialog from "@/components/sync/SyncDialog";
import EmailPage from "@/components/upload/EmailPage";
import ProvidersPage from "@/components/tools/ProvidersPage";
import TaxpayerLookupPage from "@/components/tools/TaxpayerLookupPage";
import SubAccountsPage from "@/components/settings/SubAccountsPage";
import JournalPage from "@/components/tax/JournalPage";
import { DialogProvider } from "@/components/shared/dialog";
import { LocaleProvider } from "@/lib/i18n";
import { resetState } from "@/lib/api/weinvoice/store";

// docs/issues/weinvoice-ui-spec-v1-4-cleanup-2026-12-08.md — UI Spec v1.4 sections D, G, H.

const internal = /captcha|\bMVP\b|\(demo\)|mô phỏng|Mô phỏng|Bản chính thức|tài liệu Dev|Khuyến nghị|Gmail · Outlook|KMS|engine|Nguồn: "Danh sach/;

const wrap = (node: React.ReactNode) => render(<LocaleProvider><DialogProvider>{node}</DialogProvider></LocaleProvider>);

beforeEach(() => {
    window.localStorage.setItem("wecms_locale", "VI");
    resetState();
});

describe("UI Spec v1.4 cleanup", () => {
    it("Kết nối Cục Thuế: no intro cards, Add MST has no captcha", () => {
        const { container } = wrap(<ConnectionsPage />);
        expect(container.textContent).not.toMatch(internal);
        expect(screen.queryByText("Mật khẩu an toàn")).toBeNull();
    });

    it("sync progress lists 4 steps, none of them captcha", () => {
        wrap(<SyncDialog open onClose={() => {}} />);
        const dialog = screen.getByRole("dialog");
        fireEvent.click(within(dialog).getByRole("button", { name: /Bắt đầu|Đồng bộ/ }));
        for (const step of ["Đăng nhập cổng Cục Thuế", "Lấy danh sách hoá đơn theo đợt", "Tải XML từng hoá đơn", "Hoàn tất"]) {
            expect(within(dialog).getByText(step)).toBeInTheDocument();
        }
        expect(within(dialog).queryByText(/captcha/i)).toBeNull();
    });

    it("email, providers, taxpayer lookup and sub-accounts carry no demo / internal notes", () => {
        for (const Page of [EmailPage, ProvidersPage, TaxpayerLookupPage, SubAccountsPage]) {
            const { container, unmount } = wrap(<Page />);
            expect(container.textContent).not.toMatch(internal);
            unmount();
        }
        // v1.4 G9: the lookup guide is one line
        wrap(<TaxpayerLookupPage />);
        expect(screen.getByText(/Cần dữ liệu chính thức: bấm “Tra tại CQT” ở từng dòng/)).toBeInTheDocument();
    });

    it("Tự động hạch toán: Dashboard toggle, no 3-step strip / yellow warning box", () => {
        const { container } = wrap(<JournalPage />);
        expect(screen.getByTestId("jn-kpi-toggle")).toHaveAttribute("aria-pressed", "false");
        expect(container.textContent).not.toMatch(/1\. Chọn kỳ|gợi ý tự động|ngầm định/);
        fireEvent.click(screen.getByTestId("jn-kpi-toggle"));
        expect(screen.getByTestId("jn-kpi-toggle")).toHaveAttribute("aria-pressed", "true");
        expect(window.localStorage.getItem("weinvoice.jn.kpi")).toBe("true");
    });
});

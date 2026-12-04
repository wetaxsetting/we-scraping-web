import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
    useSearchParams: () => new URLSearchParams(),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
    usePathname: () => "/sources/gdt",
}));

import ConnectionsPage from "@/components/connections/ConnectionsPage";
import { DialogProvider } from "@/components/shared/dialog";
import { resetState, setState } from "@/lib/api/weinvoice/store";
import { LocaleProvider } from "@/lib/i18n";
import type { GdtConnection } from "@/lib/weinvoice/types";

// docs/issues/weinvoice-unlimited-tax-codes-per-user-2026-11-16.md — the screen refused a 6th tax code ("n/5 MST").

const conn = (i: number): GdtConnection => ({
    taxId: `01012431${String(i).padStart(2, "0")}`,
    companyName: `CÔNG TY ${i}`,
    username: `01012431${String(i).padStart(2, "0")}`,
    label: "",
    status: "connected",
    lastSyncAt: "",
    createdAt: "2026-11-01T00:00:00Z",
});

describe("ConnectionsPage — tax-code limit", () => {
    beforeEach(() => {
        window.localStorage.setItem("wecms_locale", "VI");
        resetState();
    });

    it("with no configured maximum, shows the count and still opens the add dialog past 5 tax codes", () => {
        setState((s) => {
            s.connections = Array.from({ length: 6 }, (_, i) => conn(i));
        });
        render(
            <LocaleProvider>
                <DialogProvider>
                    <ConnectionsPage />
                </DialogProvider>
            </LocaleProvider>,
        );

        expect(screen.getByText("Đang quản lý 6 MST")).toBeInTheDocument();
        expect(screen.queryByText(/Đã dùng/)).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Thêm MST" }));
        expect(screen.getByText("Kết nối MST mới")).toBeInTheDocument();
        expect(screen.queryByText("Đã đạt hạn mức MST")).not.toBeInTheDocument();
    });
});

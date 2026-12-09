import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ login: vi.fn(), replace: vi.fn() }));

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: vi.fn(), replace: h.replace }), useSearchParams: () => new URLSearchParams() }));
vi.mock("next/link", () => ({ default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a> }));
vi.mock("@/lib/weinvoice/auth", async (io) => {
    const real = await io<typeof import("@/lib/weinvoice/auth")>();
    return { ...real, login: h.login };
});

import LoginPage from "@/app/(auth)/login/page";
import Header from "@/components/layout/Header";
import SettingsPage from "@/components/settings/SettingsPage";
import { RulesPanel } from "@/components/tax/JournalPage";
import { DialogProvider } from "@/components/shared/dialog";
import { tokenStorage, userStorage, type StoredUser } from "@/lib/auth/storage";
import type { JournalRule } from "@/lib/api/weinvoice/journal";
import type { PostingDefaults } from "@/lib/api/weinvoice/ledger";
import { resetState } from "@/lib/api/weinvoice/store";
import { LocaleProvider } from "@/lib/i18n";
import { SAVED_ID_KEY } from "@/lib/weinvoice/auth";

// docs/issues/weinvoice-ui-spec-v1-4-web-gaps-2026-12-09.md — UI Spec v1.4 F3, A1, B1, G4.

const wrap = (node: React.ReactNode) => render(<LocaleProvider><DialogProvider>{node}</DialogProvider></LocaleProvider>);

function signIn(userId: string, role: "ADMIN" | "USER" = "USER") {
    tokenStorage.set("t");
    const u: StoredUser = { userId, userName: "Nguyễn An", bizKey: "B", langCode: "VI", companyName: "Cty A", role, productType: "", taxId: "0101", allMenus: false, allowedMenuCds: [] };
    userStorage.set(u);
}

beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem("wecms_locale", "VI");
    resetState();
    h.login.mockReset();
    h.replace.mockReset();
});

describe("UI Spec v1.4 web gaps", () => {
    it("F3: rules table scrolls inside ~6 rows with fixed column headers, and links to the chart of accounts", () => {
        const rules: JournalRule[] = Array.from({ length: 9 }, (_, k) => ({ id: `r${k}`, direction: "purchase", keyword: `hàng ${k}`, main: "6422", counter: "331", enabled: true, hits: 0, createdAt: "2026-01-01" }));
        const pd = {} as PostingDefaults;
        wrap(<RulesPanel taxId="0101" period={{ taxId: "0101", from: "2026-01-01", to: "2026-01-31", includeCashRegister: false }} rules={rules} entries={[]} accList={[] as never} pd={pd} act={async () => {}} onDelete={() => {}} onFilterRule={() => {}} />);
        const panel = screen.getByTestId("rules-panel");
        expect(within(panel).getAllByTestId("rule-row")).toHaveLength(9);
        expect(within(panel).getByTestId("rules-scroll").className).toMatch(/max-h-\[300px\].*overflow-auto|overflow-auto.*max-h-\[300px\]/);
        for (const th of within(panel).getAllByRole("columnheader")) expect(th.className).toMatch(/sticky top-0/);
        expect(within(panel).getByTestId("rules-accounts-link")).toHaveAttribute("href", "/tax/accounts");
        expect(within(panel).getByTestId("rules-accounts-link")).toHaveTextContent("Hệ thống tài khoản →");
    });

    it("A1: Lưu ID pre-fills the saved ID, keeps it when ticked, forgets it when unticked", async () => {
        h.login.mockResolvedValue({ kind: "authenticated" });
        window.localStorage.setItem(SAVED_ID_KEY, JSON.stringify("an@cty.vn"));
        const { unmount } = wrap(<LoginPage />);
        const id = document.getElementById("login-user") as HTMLInputElement;
        await waitFor(() => expect(id.value).toBe("an@cty.vn"));
        const box = within(screen.getByTestId("login-save-id")).getByRole("checkbox");
        expect(box).toHaveAttribute("data-state", "checked");

        fireEvent.change(document.getElementById("login-pw")!, { target: { value: "pw" } });
        fireEvent.click(box);
        fireEvent.click(screen.getByRole("button", { name: "Đăng nhập" }));
        await waitFor(() => expect(h.replace).toHaveBeenCalled());
        expect(JSON.parse(window.localStorage.getItem(SAVED_ID_KEY)!)).toBe("");
        unmount();

        wrap(<LoginPage />);
        expect((document.getElementById("login-user") as HTMLInputElement).value).toBe("");
        fireEvent.change(document.getElementById("login-user")!, { target: { value: " binh@cty.vn " } });
        fireEvent.change(document.getElementById("login-pw")!, { target: { value: "pw" } });
        fireEvent.click(within(screen.getByTestId("login-save-id")).getByRole("checkbox"));
        fireEvent.click(screen.getByRole("button", { name: "Đăng nhập" }));
        await waitFor(() => expect(h.replace).toHaveBeenCalledTimes(2));
        expect(JSON.parse(window.localStorage.getItem(SAVED_ID_KEY)!)).toBe("binh@cty.vn");
        expect(window.localStorage.getItem(SAVED_ID_KEY)).not.toContain("pw");
    });

    it("B1: avatar menu shows name, ID and role", () => {
        signIn("an@cty.vn", "ADMIN");
        wrap(<Header sidebarOpen={false} onToggleSidebar={() => {}} />);
        fireEvent.click(screen.getByRole("button", { name: "N" }));
        const box = screen.getByTestId("avatar-account");
        expect(box).toHaveTextContent("Nguyễn An");
        expect(box).toHaveTextContent("an@cty.vn");
        expect(box).toHaveTextContent("Quản trị viên");
        expect(within(box).getAllByText("an@cty.vn")).toHaveLength(1); // e-mail equals the ID → not repeated
    });

    it("G4: Settings › Account shows ID and Email (— when the ID is not an e-mail address)", () => {
        signIn("an@cty.vn");
        const { unmount } = wrap(<SettingsPage />);
        expect(screen.getByText("ID đăng nhập").parentElement?.parentElement).toHaveTextContent("an@cty.vn");
        expect(screen.getByText("Email").parentElement?.parentElement).toHaveTextContent("an@cty.vn");
        unmount();

        signIn("kosign01");
        wrap(<SettingsPage />);
        expect(screen.getByText("Email").parentElement?.parentElement).toHaveTextContent("—");
    });
});

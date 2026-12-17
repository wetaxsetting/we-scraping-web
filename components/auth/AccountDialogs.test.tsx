import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ request: vi.fn(), post: vi.fn(), replace: vi.fn() }));

vi.mock("@/lib/axios", async (io) => {
    const real = await io<typeof import("@/lib/axios")>();
    return { ...real, api: { ...real.api, request: h.request, post: h.post } };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: h.replace }), usePathname: () => "/dashboard" }));

import { ChangePasswordDialog, SessionGuard } from "@/components/auth/AccountDialogs";
import { DialogProvider } from "@/components/shared/dialog";
import { tokenStorage, userStorage } from "@/lib/auth/storage";
import { LocaleProvider } from "@/lib/i18n";
import { LAST_ACTIVE_KEY } from "@/lib/weinvoice/auth";

const ok = (data: unknown) => ({ status: 200, data: { status: { error: false, code: "WBI0000", message: "OK" }, data } });
const fail = (code: string, message: string) => ({ status: 200, data: { status: { error: true, code, message } } });
const LOGIN = { access_token: "jwt-new", user_id: "an.nguyen", user_nm: "Nguyễn An", biz_key: "", lang_cd: "VI", cmpn_nm: "", auth_gr_cd: "ADMIN", tax_id: "" };

const wrap = (ui: React.ReactNode) =>
    render(
        <LocaleProvider>
            <DialogProvider>{ui}</DialogProvider>
        </LocaleProvider>,
    );

beforeEach(() => {
    h.request.mockReset();
    h.post.mockReset();
    h.replace.mockReset();
    window.localStorage.clear();
    window.localStorage.setItem("wecms_locale", "VI");
    tokenStorage.set("jwt-old");
    userStorage.set({ userId: "an.nguyen", userName: "Nguyễn An", bizKey: "", langCode: "VI", companyName: "", role: "ADMIN", productType: "", taxId: "", allMenus: true, allowedMenuCds: [] });
});
afterEach(() => vi.useRealTimers());

describe("SessionGuard — UI Spec v1.4 A6 idle timeout", () => {
    it("stays hidden while the last action is recent", () => {
        window.localStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
        wrap(<SessionGuard />);
        expect(screen.queryByTestId("exp-dialog")).toBeNull();
    });

    it("after 60 minutes without action asks for the password; the right password re-signs in and closes it", async () => {
        window.localStorage.setItem(LAST_ACTIVE_KEY, String(Date.now() - 61 * 60_000));
        wrap(<SessionGuard />);
        expect(await screen.findByTestId("exp-dialog")).toBeInTheDocument();

        h.post.mockResolvedValueOnce(fail("WBE1009", "ID hoặc mật khẩu không đúng."));
        fireEvent.change(screen.getByTestId("exp-pw"), { target: { value: "wrong" } });
        fireEvent.click(screen.getByTestId("exp-go"));
        expect(await screen.findByText("ID hoặc mật khẩu không đúng.")).toBeInTheDocument();

        h.post.mockResolvedValueOnce(ok(LOGIN));
        fireEvent.change(screen.getByTestId("exp-pw"), { target: { value: "Right#2026" } });
        fireEvent.click(screen.getByTestId("exp-go"));
        await waitFor(() => expect(screen.queryByTestId("exp-dialog")).toBeNull());
        expect(h.post).toHaveBeenLastCalledWith("/api/v1/auth/login", { user_id: "an.nguyen", user_pw: "Right#2026" });
        expect(tokenStorage.get()).toBe("jwt-new");
    });

    it("an action in another tab (shared timestamp) keeps the popup away", () => {
        vi.useFakeTimers();
        window.localStorage.setItem(LAST_ACTIVE_KEY, String(Date.now() - 59 * 60_000));
        wrap(<SessionGuard />);
        act(() => {
            window.localStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
            vi.advanceTimersByTime(2 * 60_000);
        });
        expect(screen.queryByTestId("exp-dialog")).toBeNull();
    });
});

describe("ChangePasswordDialog — UI Spec v1.4 B3", () => {
    it("save stays disabled until the new password meets the rules and matches", () => {
        wrap(<ChangePasswordDialog open onClose={() => {}} />);
        fireEvent.change(screen.getByTestId("cp-cur"), { target: { value: "Old#2026a" } });
        fireEvent.change(screen.getByTestId("cp-new"), { target: { value: "short" } });
        expect(screen.getByTestId("cp-save")).toBeDisabled();
        fireEvent.change(screen.getByTestId("cp-new"), { target: { value: "New#2026b" } });
        fireEvent.change(screen.getByTestId("cp-new2"), { target: { value: "New#2026c" } });
        expect(screen.getByTestId("cp-save")).toBeDisabled();
        fireEvent.change(screen.getByTestId("cp-new2"), { target: { value: "New#2026b" } });
        expect(screen.getByTestId("cp-save")).toBeEnabled();
    });

    it("shows the server's refusal (wrong current password) and keeps the dialog open", async () => {
        const onClose = vi.fn();
        h.request.mockResolvedValueOnce(fail("WBE3058", "Mật khẩu hiện tại không đúng."));
        wrap(<ChangePasswordDialog open onClose={onClose} />);
        fireEvent.change(screen.getByTestId("cp-cur"), { target: { value: "bad" } });
        fireEvent.change(screen.getByTestId("cp-new"), { target: { value: "New#2026b" } });
        fireEvent.change(screen.getByTestId("cp-new2"), { target: { value: "New#2026b" } });
        fireEvent.click(screen.getByTestId("cp-save"));
        expect(await screen.findByTestId("cp-err")).toHaveTextContent("Mật khẩu hiện tại không đúng.");
        expect(onClose).not.toHaveBeenCalled();
        expect(tokenStorage.get()).toBe("jwt-old");
    });

    it("success stores the new session and closes", async () => {
        const onClose = vi.fn();
        h.request.mockResolvedValueOnce(ok({ session: LOGIN, mail: { sent: true, error: null } }));
        wrap(<ChangePasswordDialog open onClose={onClose} />);
        fireEvent.change(screen.getByTestId("cp-cur"), { target: { value: "Old#2026a" } });
        fireEvent.change(screen.getByTestId("cp-new"), { target: { value: "New#2026b" } });
        fireEvent.change(screen.getByTestId("cp-new2"), { target: { value: "New#2026b" } });
        fireEvent.click(screen.getByTestId("cp-save"));
        await waitFor(() => expect(onClose).toHaveBeenCalled());
        expect(tokenStorage.get()).toBe("jwt-new");
    });
});

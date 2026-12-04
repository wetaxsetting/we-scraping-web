import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// "Kết nối MST mới": the GDT login may differ from the MST (sub-account 1201496252-U002).
// Record: docs/issues/weinvoice-gdt-connect-login-field-2026-12-04.md

vi.mock("next/navigation", () => ({
    useSearchParams: () => new URLSearchParams(),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
    usePathname: () => "/sources/gdt",
}));
vi.mock("@/lib/api/weinvoice/source", () => ({ DATA_SOURCE: "api" }));
const addSpy = vi.fn();
vi.mock("@/lib/api/weinvoice/sync", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/api/weinvoice/sync")>()),
    addConnection: (...a: unknown[]) => addSpy(...a),
}));

import ConnectionsPage, { splitGdtLogin } from "@/components/connections/ConnectionsPage";
import { DialogProvider } from "@/components/shared/dialog";
import { resetState } from "@/lib/api/weinvoice/store";
import { LocaleProvider } from "@/lib/i18n";

describe("splitGdtLogin", () => {
    it("blank login → log in with the MST", () => {
        expect(splitGdtLogin(" 1201496252 ", "")).toEqual({ taxId: "1201496252", username: "" });
        expect(splitGdtLogin("0101234567-001", "")).toEqual({ taxId: "0101234567-001", username: "" });
    });
    it("separate login is kept", () => {
        expect(splitGdtLogin("1201496252", "1201496252-U002")).toEqual({ taxId: "1201496252", username: "1201496252-U002" });
    });
    it("a sub-account typed into the MST box is split, not rejected", () => {
        expect(splitGdtLogin("1201496252-U002", "")).toEqual({ taxId: "1201496252", username: "1201496252-U002" });
        expect(splitGdtLogin("0101234567-001-U01", "")).toEqual({ taxId: "0101234567-001", username: "0101234567-001-U01" });
    });
    it("still rejects a bad MST and a bad login", () => {
        expect(splitGdtLogin("12345", "")).toEqual({ error: "invalid_tax_id" });
        expect(splitGdtLogin("abc", "1201496252-U002")).toEqual({ error: "invalid_tax_id" });
        expect(splitGdtLogin("1201496252", "a b")).toEqual({ error: "invalid_username" });
        expect(splitGdtLogin("1201496252", "x".repeat(65))).toEqual({ error: "invalid_username" });
    });
    it("login equal to the MST is sent as blank", () => {
        expect(splitGdtLogin("1201496252", "1201496252")).toEqual({ taxId: "1201496252", username: "" });
    });
});

describe("AddDialog — GDT login field", () => {
    beforeEach(() => {
        window.localStorage.setItem("wecms_locale", "VI");
        resetState();
        addSpy.mockReset().mockResolvedValue({ ok: false, error: "api", message: "stop" });
    });

    const open = () => {
        render(
            <LocaleProvider>
                <DialogProvider>
                    <ConnectionsPage />
                </DialogProvider>
            </LocaleProvider>,
        );
        fireEvent.click(screen.getByRole("button", { name: "Thêm MST" }));
    };

    it("sends the separate login as username", async () => {
        open();
        expect(screen.getByText("Tên đăng nhập Cục Thuế (nếu khác MST)")).toBeInTheDocument();
        fireEvent.change(screen.getByTestId("conn-add-mst"), { target: { value: "1201496252" } });
        fireEvent.change(screen.getByTestId("conn-add-login"), { target: { value: "1201496252-U002" } });
        fireEvent.change(document.querySelector('input[type="password"]')!, { target: { value: "test-pw" } });
        fireEvent.click(screen.getByRole("button", { name: "Kết nối" }));
        await waitFor(() => expect(addSpy).toHaveBeenCalled());
        expect(addSpy.mock.calls[0][0]).toMatchObject({ taxId: "1201496252", username: "1201496252-U002" });
    });

    it("the screenshot case: 1201496252-U002 in the MST box connects instead of 'MST không hợp lệ'", async () => {
        open();
        fireEvent.change(screen.getByTestId("conn-add-mst"), { target: { value: "1201496252-U002" } });
        fireEvent.change(document.querySelector('input[type="password"]')!, { target: { value: "test-pw" } });
        fireEvent.click(screen.getByRole("button", { name: "Kết nối" }));
        await waitFor(() => expect(addSpy).toHaveBeenCalled());
        expect(addSpy.mock.calls[0][0]).toMatchObject({ taxId: "1201496252", username: "1201496252-U002" });
        expect(screen.queryByText("MST không hợp lệ")).not.toBeInTheDocument();
    });

    it("an invalid MST is still blocked before any request", () => {
        open();
        fireEvent.change(screen.getByTestId("conn-add-mst"), { target: { value: "12345" } });
        fireEvent.change(document.querySelector('input[type="password"]')!, { target: { value: "test-pw" } });
        fireEvent.click(screen.getByRole("button", { name: "Kết nối" }));
        expect(screen.getByText("MST không hợp lệ")).toBeInTheDocument();
        expect(addSpy).not.toHaveBeenCalled();
    });
});

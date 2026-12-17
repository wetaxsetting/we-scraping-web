import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ request: vi.fn(), post: vi.fn(), source: { DATA_SOURCE: "api" as "api" | "mock" } }));

vi.mock("@/lib/axios", async (io) => {
    const real = await io<typeof import("@/lib/axios")>();
    return { ...real, api: { ...real.api, request: h.request, post: h.post } };
});
vi.mock("@/lib/api/weinvoice/source", () => h.source);
// Polling helpers and mock delays sleep — make them instant.
vi.mock("@/lib/utils", async (io) => ({ ...(await io<typeof import("@/lib/utils")>()), sleep: () => Promise.resolve() }));

import { WeInvoiceApiError } from "@/lib/api/weinvoice/http";
import { getState, resetState, setState } from "@/lib/api/weinvoice/store";
import { can, loadSubAccounts, removeSubAccount, resendInvite, saveSubAccount, sendResetFor, setSubStatus, subAccountsAvailable } from "@/lib/api/weinvoice/subaccounts";

const UI = { id: "s1", name: "Kế toán A", email: "a@example.vn", taxIds: ["0101234567"], perms: ["view", "download"], status: "invited" as const, createdAt: "2026-11-01T00:00:00Z" };
/** Backend `SubAccountItem` on the wire (snake_case). */
const WIRE = { id: "s1", name: "Kế toán A", email: "a@example.vn", tax_ids: ["0101234567"], perms: ["view", "download"], status: "invited", login_id: null, auto_locked: false, created_at: "2026-11-01T00:00:00Z" };
const ok = (data: unknown) => ({ status: 200, data: { status: { error: false, code: "WBI0000", message: "OK" }, data } });
const fail = (code: string, message: string) => ({ status: 200, data: { status: { error: true, code, message } } });

beforeEach(() => {
    h.source.DATA_SOURCE = "api";
    h.request.mockReset();
    h.post.mockReset();
    resetState();
});

/** UI Spec v1.4 G5 — `/api/v1/weinvoice/sub-accounts/*` (backend WeInvoiceSubAccountController). */
describe("sub-accounts — api mode", () => {
    it("loadSubAccounts: GET /sub-accounts → store (camelCased)", async () => {
        h.request.mockResolvedValueOnce(ok([WIRE]));
        await loadSubAccounts();
        expect(h.request).toHaveBeenCalledWith(expect.objectContaining({ method: "get", url: "/api/v1/weinvoice/sub-accounts" }));
        expect(getState().subaccounts).toEqual([{ ...UI, loginId: null, autoLocked: false }]);
        expect(subAccountsAvailable()).toBe(true);
    });

    it("create: POST {name, email, tax_ids, perms} → item stored, mail status returned; unknown perms dropped", async () => {
        h.request.mockResolvedValueOnce(ok({ item: WIRE, mail: { sent: false, error: "not_configured" } }));
        const mail = await saveSubAccount({ name: "Kế toán A", email: "a@example.vn", taxIds: ["0101234567"], perms: ["view", "download", "root"] });
        expect(h.request).toHaveBeenCalledWith(
            expect.objectContaining({ method: "post", url: "/api/v1/weinvoice/sub-accounts", data: { name: "Kế toán A", email: "a@example.vn", tax_ids: ["0101234567"], perms: ["view", "download"] } }),
        );
        expect(mail).toEqual({ sent: false, error: "not_configured" });
        expect(getState().subaccounts?.map((x) => x.id)).toEqual(["s1"]);
    });

    it("update: PUT /sub-accounts/{id} without the e-mail; the store row is replaced by the response", async () => {
        setState((s) => {
            s.subaccounts = [UI];
        });
        h.request.mockResolvedValueOnce(ok({ ...WIRE, name: "B", status: "active" }));
        const mail = await saveSubAccount({ id: "s1", name: "B", email: "a@example.vn", taxIds: ["0101234567"], perms: ["view"] });
        expect(h.request).toHaveBeenCalledWith(expect.objectContaining({ method: "put", url: "/api/v1/weinvoice/sub-accounts/s1", data: { name: "B", tax_ids: ["0101234567"], perms: ["view"] } }));
        expect(mail).toBeNull();
        expect(getState().subaccounts?.[0]).toMatchObject({ name: "B", status: "active" });
    });

    it("lock / unlock / resend-invite / send-reset / delete hit their endpoints", async () => {
        setState((s) => {
            s.subaccounts = [UI];
        });
        h.request.mockResolvedValueOnce(ok({ ...WIRE, status: "locked" }));
        await setSubStatus("s1", "locked");
        expect(h.request).toHaveBeenLastCalledWith(expect.objectContaining({ method: "post", url: "/api/v1/weinvoice/sub-accounts/s1/lock" }));
        expect(getState().subaccounts?.[0].status).toBe("locked");
        h.request.mockResolvedValueOnce(ok({ ...WIRE, status: "active" }));
        await setSubStatus("s1", "active");
        expect(h.request).toHaveBeenLastCalledWith(expect.objectContaining({ url: "/api/v1/weinvoice/sub-accounts/s1/unlock" }));
        h.request.mockResolvedValueOnce(ok({ sent: true, error: null }));
        expect(await resendInvite("s1")).toEqual({ sent: true, error: null });
        expect(h.request).toHaveBeenLastCalledWith(expect.objectContaining({ url: "/api/v1/weinvoice/sub-accounts/s1/resend-invite" }));
        h.request.mockResolvedValueOnce(ok({ sent: true, error: null }));
        await sendResetFor("s1");
        expect(h.request).toHaveBeenLastCalledWith(expect.objectContaining({ url: "/api/v1/weinvoice/sub-accounts/s1/send-reset" }));
        h.request.mockResolvedValueOnce(ok(null));
        await removeSubAccount("s1");
        expect(h.request).toHaveBeenLastCalledWith(expect.objectContaining({ method: "delete", url: "/api/v1/weinvoice/sub-accounts/s1" }));
        expect(getState().subaccounts).toEqual([]);
    });

    it("a refused mutation (WBE3066 owner only) throws and leaves the store unchanged", async () => {
        setState((s) => {
            s.subaccounts = [UI];
        });
        h.request.mockResolvedValueOnce(fail("WBE3066", "Only the account owner can do this."));
        const err = await removeSubAccount("s1").catch((e) => e);
        expect(err).toBeInstanceOf(WeInvoiceApiError);
        expect(err).toMatchObject({ code: "WBE3066" });
        expect(getState().subaccounts).toEqual([UI]);
    });
});

describe("can — permission check of the signed-in account (G5)", () => {
    it("owner and unknown access may do everything; a sub only its permissions", () => {
        expect(can("connect", undefined)).toBe(true);
        expect(can("connect", { role: "owner", perms: [] })).toBe(true);
        expect(can("sync", { role: "sub", perms: ["view", "sync"] })).toBe(true);
        expect(can("connect", { role: "sub", perms: ["view", "sync"] })).toBe(false);
    });
});

describe("sub-accounts — mock mode", () => {
    it("makes no HTTP call", async () => {
        h.source.DATA_SOURCE = "mock";
        resetState();
        const n = getState().subaccounts?.length ?? 0;
        await loadSubAccounts();
        await saveSubAccount({ name: "X", email: "x@example.vn", taxIds: ["0109876543"], perms: ["view"] });
        const added = getState().subaccounts!.at(-1)!;
        expect(added).toMatchObject({ name: "X", status: "invited" });
        await resendInvite(added.id);
        await setSubStatus(added.id, "locked");
        await removeSubAccount(added.id);
        expect(getState().subaccounts?.length ?? 0).toBe(n);
        expect(subAccountsAvailable()).toBe(true);
        expect(h.request).not.toHaveBeenCalled();
    });
});

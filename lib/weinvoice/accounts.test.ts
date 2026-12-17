import type { AxiosResponse } from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn(), request: vi.fn() }));

vi.mock("@/lib/axios", async (importOriginal) => {
    const real = await importOriginal<typeof import("@/lib/axios")>();
    return { ...real, api: { ...real.api, post: h.post, get: h.get, request: h.request } };
});

import { tokenStorage } from "@/lib/auth/storage";
import { acceptInvite, changePassword, checkPw, confirmReset, findId, idCheck, inviteInfo, maskEmail, requestReset, signup, verifySignup } from "@/lib/weinvoice/accounts";
import { LAST_ACTIVE_KEY, session } from "@/lib/weinvoice/auth";

const ok = <T,>(data: T) => ({ status: 200, data: { status: { error: false, code: "WBI0000", message: "OK" }, data } }) as AxiosResponse;
const fail = (code: string, message: string) => ({ status: 200, data: { status: { error: true, code, message } } }) as AxiosResponse;
const LOGIN = { access_token: "jwt-new", user_id: "an.nguyen", user_nm: "Nguyễn An", biz_key: "", lang_cd: "VI", cmpn_nm: "", auth_gr_cd: "ADMIN", tax_id: "" };

beforeEach(() => {
    h.post.mockReset();
    h.get.mockReset();
    h.request.mockReset();
    window.localStorage.clear();
});

describe("checkPw — same rule as backend AccountRules.passwordOk (UI Spec v1.4 §3.23)", () => {
    it("8–64 characters and 3 of 4 kinds", () => {
        expect(checkPw("Abcdef1").ok).toBe(false); // 7 characters
        expect(checkPw("abcdefgh1").ok).toBe(false); // 2 kinds
        expect(checkPw("Abcdefg1")).toMatchObject({ ok: true, kinds: 3, upper: true, lower: true, digit: true, special: false });
        expect(checkPw("abcdefg1!").ok).toBe(true);
        expect(checkPw(`Aa1${"x".repeat(62)}`).len).toBe(false); // 65 characters
    });

    it("must not contain the ID or the e-mail local part (case-insensitive, ≥ 3 characters)", () => {
        expect(checkPw("Xan.nguyen1", "AN.NGUYEN").noId).toBe(false);
        expect(checkPw("Ketoan#2026", "u1", "ketoan@congty.vn").noId).toBe(false);
        expect(checkPw("Ab1!ab1!", "ab", "ab@x.vn").noId).toBe(true); // shorter than 3 → not checked
    });
});

describe("maskEmail — same masking as backend AccountRules.maskEmail", () => {
    it("matches the backend examples", () => {
        expect(maskEmail("nguyen.van.a@example.com")).toBe("ng*********a@ex****e.com");
        expect(maskEmail("ab@cd.vn")).toBe("a*@c*.vn");
    });
});

describe("A2 sign-up — /api/v1/auth/signup*", () => {
    it("signup posts the snake_case body and stores NO token (account is pending until the e-mail code)", async () => {
        h.post.mockResolvedValue(ok({ user_id: "an.nguyen", email_masked: "an*****n@co****y.vn", mail: { sent: true, error: null } }));
        const r = await signup({ userId: " an.nguyen ", email: "an.nguyen@congty.vn", name: "Nguyễn An", password: "Abcdefg1", phone: "0901234567", companyName: "", taxId: "0101234567", agree: true });
        expect(h.post).toHaveBeenCalledWith("/api/v1/auth/signup", {
            user_id: "an.nguyen",
            email: "an.nguyen@congty.vn",
            user_nm: "Nguyễn An",
            user_pw: "Abcdefg1",
            clph_no: "0901234567",
            cmpn_mst: "0101234567",
            agree: true,
        });
        expect(r).toEqual({ userId: "an.nguyen", emailMasked: "an*****n@co****y.vn", mail: { sent: true, error: null } });
        expect(tokenStorage.get()).toBeNull();
    });

    it("verifySignup stores the session and marks this moment as the last action (idle timer)", async () => {
        h.post.mockResolvedValue(ok(LOGIN));
        await verifySignup("an.nguyen", "123456");
        expect(h.post).toHaveBeenCalledWith("/api/v1/auth/signup/verify", { user_id: "an.nguyen", code: "123456" });
        expect(tokenStorage.get()).toBe("jwt-new");
        expect(session.get()?.userId).toBe("an.nguyen");
        expect(Number(window.localStorage.getItem(LAST_ACTIVE_KEY))).toBeGreaterThan(0);
    });

    it("a wrong code surfaces the backend code (WBE3060) and stores nothing", async () => {
        h.post.mockResolvedValue(fail("WBE3060", "The code is not correct."));
        await expect(verifySignup("an.nguyen", "000000")).rejects.toMatchObject({ code: "WBE3060" });
        expect(tokenStorage.get()).toBeNull();
    });

    it("idCheck sends ?id=", async () => {
        h.get.mockResolvedValue(ok({ valid: true, available: false, suggestions: ["an.nguyen1"] }));
        await expect(idCheck(" an.nguyen ")).resolves.toEqual({ valid: true, available: false, suggestions: ["an.nguyen1"] });
        expect(h.get).toHaveBeenCalledWith("/api/v1/auth/id-check", { params: { id: "an.nguyen" } });
    });
});

describe("A3 find ID · A4 reset password · A5 invite", () => {
    it("findId maps the masked accounts", async () => {
        h.post.mockResolvedValue(ok({ accounts: [{ user_id: "an*****n", email: "an*@co****y.vn" }], mail: { sent: true } }));
        await expect(findId("0901 234 567")).resolves.toEqual({ accounts: [{ userId: "an*****n", email: "an*@co****y.vn" }], mail: { sent: true } });
        expect(h.post).toHaveBeenCalledWith("/api/v1/auth/find-id", { phone: "0901 234 567" });
    });

    it("reset request / confirm send the expected bodies; data: null is a success", async () => {
        h.post.mockResolvedValue(ok(null));
        await requestReset("an.nguyen", "an@congty.vn");
        expect(h.post).toHaveBeenLastCalledWith("/api/v1/auth/password-reset/request", { user_id: "an.nguyen", email: "an@congty.vn" });
        await confirmReset("an.nguyen", "123456", "Abcdefg1!");
        expect(h.post).toHaveBeenLastCalledWith("/api/v1/auth/password-reset/confirm", { user_id: "an.nguyen", code: "123456", new_pw: "Abcdefg1!" });
        h.post.mockResolvedValue(fail("WBE3061", "The code has expired."));
        await expect(confirmReset("an.nguyen", "123456", "Abcdefg1!")).rejects.toMatchObject({ code: "WBE3061" });
    });

    it("inviteInfo maps the invitation; acceptInvite stores the session", async () => {
        h.get.mockResolvedValue(ok({ email: "kt@congty.vn", name: "Kế toán", company: "Công ty A", inviter: "Nguyễn An", suggested_user_id: "kt@congty.vn", existing_ids: ["kt*****1"] }));
        await expect(inviteInfo("tok")).resolves.toEqual({ email: "kt@congty.vn", name: "Kế toán", company: "Công ty A", inviter: "Nguyễn An", suggestedUserId: "kt@congty.vn", existingIds: ["kt*****1"] });
        expect(h.get).toHaveBeenCalledWith("/api/v1/auth/invite", { params: { t: "tok" } });
        h.post.mockResolvedValue(ok({ ...LOGIN, user_id: "kt@congty.vn" }));
        await acceptInvite({ token: "tok", userId: "kt@congty.vn", phone: "0901234567", name: "Kế toán", password: "Abcdefg1", agree: true });
        expect(h.post).toHaveBeenCalledWith("/api/v1/auth/invite/accept", { token: "tok", user_id: "kt@congty.vn", clph_no: "0901234567", user_nm: "Kế toán", user_pw: "Abcdefg1", agree: true });
        expect(session.get()?.userId).toBe("kt@congty.vn");
    });
});

describe("B3 change password — POST /api/v1/weinvoice/account/password", () => {
    it("stores the fresh session the backend issues after revoking every other session", async () => {
        tokenStorage.set("jwt-old");
        h.request.mockResolvedValue(ok({ session: LOGIN, mail: { sent: true, error: null } }));
        await expect(changePassword("Old#2026a", "New#2026b")).resolves.toEqual({ sent: true, error: null });
        expect(h.request).toHaveBeenCalledWith(expect.objectContaining({ method: "post", url: "/api/v1/weinvoice/account/password", data: { current_pw: "Old#2026a", new_pw: "New#2026b" } }));
        expect(tokenStorage.get()).toBe("jwt-new");
    });

    it("a wrong current password (WBE3058) keeps the old session", async () => {
        tokenStorage.set("jwt-old");
        h.request.mockResolvedValue(fail("WBE3058", "The current password is not correct."));
        await expect(changePassword("bad", "New#2026b")).rejects.toMatchObject({ code: "WBE3058" });
        expect(tokenStorage.get()).toBe("jwt-old");
    });
});

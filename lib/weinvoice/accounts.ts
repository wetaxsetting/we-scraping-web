"use client";

/**
 * WeInvoice account system (UI Spec v1.4 §3.23, A2–A7 · B1–B3 · G5). Backend: we-scraping-api
 * `WeInvoiceAuthController` (public, `/api/v1/auth/*`), `WeInvoiceAccountController` (`/api/v1/weinvoice/account/*`).
 * Record: docs/features/weinvoice/weinvoice-account-system-2026-12-17.md
 *
 * Codes and links travel by e-mail only — no response here ever carries a code (§3.23 "không làm khung DEMO").
 * `mail` reports whether the server could send the e-mail: `sent=false, error="not_configured"` when SMTP is not set up.
 */
import { api } from "@/lib/axios";
import { wiGet, wiPut, wiRequest } from "@/lib/api/weinvoice/http";
import type { ApiResponse, LoginResponseRec } from "@/lib/types/api";
import { storeLogin, toAuthError, unwrap } from "@/lib/weinvoice/auth";

export type MailStatus = { sent: boolean; error?: string | null };

const AUTH = "/api/v1/auth";

async function authPost<T>(path: string, body: object): Promise<T> {
    try {
        const res = await api.post<ApiResponse<T>>(`${AUTH}${path}`, body);
        return unwrap(res.data);
    } catch (err) {
        throw toAuthError(err);
    }
}

/** Like `authPost` for endpoints answering `data: null` on success. */
async function authPostVoid(path: string, body: object): Promise<void> {
    try {
        const res = await api.post<ApiResponse<unknown>>(`${AUTH}${path}`, body);
        const b = res.data;
        if (!b?.status) throw new Error("Unexpected response shape (missing `status`).");
        if (b.status.error) unwrap(b);
    } catch (err) {
        throw toAuthError(err);
    }
}

async function authGet<T>(path: string, params: object): Promise<T> {
    try {
        const res = await api.get<ApiResponse<T>>(`${AUTH}${path}`, { params });
        return unwrap(res.data);
    } catch (err) {
        throw toAuthError(err);
    }
}

/* ------------------------------------------------------------------ rules (same as backend AccountRules) */

export const ID_RE = /^[A-Za-z0-9._@-]{4,64}$/;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const TAX_ID_RE = /^\d{10}(-\d{3})?$/;
export const IDLE_MIN = 60;
/** sessionStorage key: ID to prefill on /login after a password reset. */
export const PREFILL_ID_KEY = "weinvoice.login.prefill_id";
export const normPhone = (p: string) => p.replace(/\D/g, "");

export type PwCheck = { len: boolean; kinds: number; kindsOk: boolean; upper: boolean; lower: boolean; digit: boolean; special: boolean; noId: boolean; ok: boolean };

/** 8–64 characters, 3 of 4 kinds, must not contain the ID or the e-mail local part (≥ 3 characters). */
export function checkPw(pw: string, loginId = "", email = ""): PwCheck {
    const len = pw.length >= 8 && pw.length <= 64;
    const upper = /\p{Lu}/u.test(pw);
    const lower = /\p{Ll}/u.test(pw);
    const digit = /\p{Nd}/u.test(pw);
    const special = /[^\p{L}\p{Nd}]/u.test(pw);
    const kinds = [upper, lower, digit, special].filter(Boolean).length;
    const p = pw.toLowerCase();
    const id = loginId.trim().toLowerCase();
    const local = (email.includes("@") ? email.slice(0, email.indexOf("@")) : email).trim().toLowerCase();
    const noId = !(pw && ((id.length >= 3 && p.includes(id)) || (local.length >= 3 && p.includes(local))));
    return { len, kinds, kindsOk: kinds >= 3, upper, lower, digit, special, noId, ok: len && kinds >= 3 && noId };
}

/** Same masking as the backend (`AccountRules.maskEmail`): "ng*********a@ex****e.com". */
export function maskEmail(email: string): string {
    const at = email.indexOf("@");
    if (at <= 0) return maskPart(email);
    const host = email.slice(at + 1);
    const dot = host.lastIndexOf(".");
    const name = dot > 0 ? host.slice(0, dot) : host;
    const tld = dot > 0 ? host.slice(dot) : "";
    return `${maskPart(email.slice(0, at))}@${maskPart(name)}${tld}`;
}
function maskPart(s: string): string {
    if (s.length <= 2) return s ? `${s[0]}*` : s;
    if (s.length <= 4) return s[0] + "*".repeat(s.length - 2) + s[s.length - 1];
    return s.slice(0, 2) + "*".repeat(s.length - 3) + s[s.length - 1];
}

/* ------------------------------------------------------------------ A2 sign-up */

export type SignupInput = { userId: string; email: string; name: string; password: string; phone: string; companyName?: string; taxId?: string; agree: boolean };
export type SignupResult = { userId: string; emailMasked: string; mail: MailStatus };
export type IdCheck = { valid: boolean; available: boolean; suggestions: string[] };

/** Creates a PENDING account and e-mails a 6-digit code (10 minutes). No session yet. */
export async function signup(d: SignupInput): Promise<SignupResult> {
    const r = await authPost<{ user_id: string; email_masked: string; mail: MailStatus }>("/signup", {
        user_id: d.userId.trim(),
        email: d.email.trim(),
        user_nm: d.name.trim(),
        user_pw: d.password,
        clph_no: d.phone.trim(),
        ...(d.companyName?.trim() ? { cmpn_nm: d.companyName.trim() } : {}),
        ...(d.taxId?.trim() ? { cmpn_mst: d.taxId.trim() } : {}),
        agree: d.agree,
    });
    return { userId: r.user_id, emailMasked: r.email_masked, mail: r.mail };
}

export async function idCheck(id: string): Promise<IdCheck> {
    return authGet<IdCheck>("/id-check", { id: id.trim() });
}

/** Correct code → the account becomes ACTIVE and is signed in. */
export async function verifySignup(userId: string, code: string): Promise<void> {
    storeLogin(await authPost<LoginResponseRec>("/signup/verify", { user_id: userId.trim(), code }));
}

export async function resendSignup(userId: string): Promise<MailStatus> {
    return authPost<MailStatus>("/signup/resend", { user_id: userId.trim() });
}

/* ------------------------------------------------------------------ A3 find ID · A4 reset password */

export type MaskedAccount = { userId: string; email: string };

export async function findId(phone: string): Promise<{ accounts: MaskedAccount[]; mail: MailStatus | null }> {
    const r = await authPost<{ accounts: { user_id: string; email: string }[] | null; mail: MailStatus | null }>("/find-id", { phone: phone.trim() });
    return { accounts: (r.accounts ?? []).map((a) => ({ userId: a.user_id, email: a.email })), mail: r.mail };
}

/** Always succeeds (never says whether the ID / e-mail pair exists). */
export const requestReset = (userId: string, email: string) => authPostVoid("/password-reset/request", { user_id: userId.trim(), email: email.trim() });
export const checkResetCode = (userId: string, code: string) => authPostVoid("/password-reset/check", { user_id: userId.trim(), code });
/** Unlocks the account and signs every other session out. */
export const confirmReset = (userId: string, code: string, newPw: string) => authPostVoid("/password-reset/confirm", { user_id: userId.trim(), code, new_pw: newPw });

/* ------------------------------------------------------------------ A5 invitation */

export type InviteInfo = { email: string; name: string; company: string; inviter: string; suggestedUserId: string; existingIds: string[] };

export async function inviteInfo(token: string): Promise<InviteInfo> {
    const r = await authGet<{ email: string; name: string; company: string; inviter: string; suggested_user_id: string; existing_ids: string[] | null }>("/invite", { t: token });
    return { email: r.email, name: r.name, company: r.company, inviter: r.inviter, suggestedUserId: r.suggested_user_id, existingIds: r.existing_ids ?? [] };
}

export async function acceptInvite(d: { token: string; userId: string; phone: string; name: string; password: string; agree: boolean }): Promise<void> {
    storeLogin(
        await authPost<LoginResponseRec>("/invite/accept", { token: d.token, user_id: d.userId.trim(), clph_no: d.phone.trim(), user_nm: d.name.trim(), user_pw: d.password, agree: d.agree }),
    );
}

/* ------------------------------------------------------------------ B2 profile · B3 change password */

export type Profile = { userId: string; userNm: string; email: string; clphNo: string; cmpnNm: string; cmpnMst: string; role: "owner" | "sub" | string; trialEndDate?: string | null };
export type LoginHistoryItem = { at: string; agent: string; ok: boolean; reason?: string | null };

export const fetchProfile = () => wiGet<Profile>("/account/profile");
export const saveProfile = (userNm: string, clphNo: string) => wiPut<Profile>("/account/profile", { userNm: userNm.trim(), clphNo: clphNo.trim() });
export const fetchLoginHistory = async () => (await wiGet<LoginHistoryItem[] | null>("/account/login-history")) ?? [];

/**
 * Changes the password: the backend signs every session out, then answers a fresh session for this browser — stored
 * here so the user stays signed in.
 */
export async function changePassword(currentPw: string, newPw: string): Promise<MailStatus | null> {
    // raw: the session is a login response (snake_case, like POST /auth/login).
    const r = await wiRequest<{ session: LoginResponseRec; mail: MailStatus | null }>("post", "/account/password", {
        body: { currentPw, newPw },
        raw: true,
    });
    storeLogin(r.session);
    return r.mail;
}

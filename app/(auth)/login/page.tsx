"use client";

import { ArrowLeft, Building2, Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";

import { AuthShell, nextPath } from "@/components/auth/AuthShell";
import { LabeledCheckbox } from "@/components/shared/LabeledCheckbox";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/lib/i18n";
import { storage } from "@/lib/utils";
import { PREFILL_ID_KEY } from "@/lib/weinvoice/accounts";
import { AuthError, login, SAVED_ID_KEY, type CompanyChoice } from "@/lib/weinvoice/auth";

/** Backend codes answered after a correct password (UI Spec v1.4 A1): not verified · locked · stopped. */
const CODE_PENDING = "WBE3052";
const CODE_LOCKED = "WBE3053";

const noSubscribe = () => () => {};
const readSavedId = () => storage.get<string>(SAVED_ID_KEY, "");

/**
 * Login — WeCMS login layout (brand-soft canvas, navy marketing band, white form card). UI Spec v1.0 §Đăng nhập.
 * Real `POST /api/v1/auth/login`; a user linked to several companies picks one, then the same
 * credentials are re-posted with its `biz_key`.
 */
export default function LoginPage() {
    const router = useRouter();
    const { t } = useTranslation();
    // "Lưu ID" (UI Spec v1.4 A1): the saved ID is read from localStorage on the client only (the server prerender sees
    // ""); what the user types or ticks wins over it.
    const savedId = useSyncExternalStore(noSubscribe, readSavedId, () => "");
    const [typedId, setUserId] = useState<string | null>(null);
    const userId = typedId ?? savedId;
    const [pw, setPw] = useState("");
    const [show, setShow] = useState(false);
    const [saveChoice, setSaveId] = useState<boolean | null>(null);
    const saveId = saveChoice ?? savedId !== "";
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState("");
    const [errCode, setErrCode] = useState("");
    const [notice, setNotice] = useState("");
    const [companies, setCompanies] = useState<CompanyChoice[] | null>(null);

    // After a password reset (A4) the ID comes prefilled; `?expired=1` = this session was signed out elsewhere.
    useEffect(() => {
        const q = new URLSearchParams(window.location.search);
        const prefill = sessionStorage.getItem(PREFILL_ID_KEY);
        if (prefill) {
            sessionStorage.removeItem(PREFILL_ID_KEY);
            setUserId(prefill);
        }
        if (q.get("reset") === "1") setNotice(t("au.reset.done_login"));
        else if (q.get("expired") === "1") setNotice(t("au.login.expired"));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const goNext = () => {
        storage.set(SAVED_ID_KEY, saveId ? userId.trim() : "");
        router.replace(nextPath());
    };

    const attempt = async (bizKey?: string) => {
        setErr("");
        setErrCode("");
        setBusy(true);
        try {
            const res = await login(userId.trim(), pw, bizKey);
            if (res.kind === "chooser") {
                setCompanies(res.companies);
                setBusy(false);
                return;
            }
            goNext();
        } catch (e) {
            const a = e instanceof AuthError ? e : new AuthError("WBE_CLIENT_PARSE", String(e));
            setErrCode(a.code);
            // Account states (pending / locked / stopped) are sentences for the user, not error codes.
            setErr(a.code === "WBE_NETWORK" ? t("login.network_error") : a.code.startsWith("WBE30") ? a.message : `${a.message} (${a.code})`);
            setBusy(false);
        }
    };

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!userId.trim() || !pw) {
            setErr(t("login.required"));
            return;
        }
        await attempt();
    };

    return (
        <AuthShell>
            {companies ? (
                <div className="w-full max-w-[400px] rounded-2xl bg-white p-8 shadow-wb-popup">
                    <button type="button" onClick={() => { setCompanies(null); setErr(""); }} className="mb-3 flex cursor-pointer items-center gap-1 text-wb-13 font-medium text-wb-ntrl-7 hover:text-wb-ink">
                        <ArrowLeft className="size-4" /> {t("login.back")}
                    </button>
                    <h2 className="text-wb-22 font-bold tracking-wb-tight text-wb-dark">{t("login.choose_company")}</h2>
                    <ul className="mt-4 flex flex-col gap-2">
                        {companies.map((c) => (
                            <li key={c.bizKey}>
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => attempt(c.bizKey)}
                                    className="flex w-full cursor-pointer items-center gap-2.5 rounded-md px-3 py-3 text-left text-wb-14 font-medium text-wb-ink shadow-wb-outline hover:bg-brand-soft disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    <Building2 className="size-4 shrink-0 text-brand" />
                                    {c.companyName}
                                </button>
                            </li>
                        ))}
                    </ul>
                    {err && <p className="mt-3 text-wb-12 text-wb-status-error-text">{err}</p>}
                </div>
            ) : (
                <form onSubmit={submit} className="w-full max-w-[400px] rounded-2xl bg-white p-8 shadow-wb-popup">
                    <div className="mb-1 flex items-center gap-2 lg:hidden">
                        <span className="text-wb-22 font-bold tracking-wb-tighter text-brand">WeInvoice</span>
                    </div>
                    <h2 className="text-wb-24 font-bold tracking-wb-tight text-wb-dark">{t("login.title")}</h2>
                    <p className="mt-1 text-wb-13 text-wb-ntrl-6">{t("login.subtitle")}</p>

                    <label htmlFor="login-user" className="mt-6 block text-wb-13 font-medium text-wb-ntrl-8">{t("login.user")}</label>
                    <input
                        id="login-user"
                        autoComplete="username"
                        value={userId}
                        onChange={(e) => setUserId(e.target.value)}
                        className="mt-1.5 h-11 w-full rounded-md px-3 text-wb-14 shadow-wb-outline outline-none focus:shadow-wb-focus"
                    />
                    <label htmlFor="login-pw" className="mt-4 block text-wb-13 font-medium text-wb-ntrl-8">{t("login.password")}</label>
                    <div className="relative mt-1.5">
                        <input
                            id="login-pw"
                            type={show ? "text" : "password"}
                            autoComplete="current-password"
                            value={pw}
                            onChange={(e) => setPw(e.target.value)}
                            className="h-11 w-full rounded-md px-3 pr-10 text-wb-14 shadow-wb-outline outline-none focus:shadow-wb-focus"
                        />
                        <button type="button" onClick={() => setShow((v) => !v)} className="absolute top-1/2 right-3 -translate-y-1/2 cursor-pointer text-wb-ntrl-5">
                            {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                        </button>
                    </div>
                    <div className="mt-3 flex items-center justify-between" data-testid="login-save-id">
                        <LabeledCheckbox checked={saveId} onChange={setSaveId} label={t("login.save_id")} />
                    </div>
                    {notice && !err && (
                        <p className="mt-2 rounded-md bg-brand-soft px-3 py-2 text-wb-12 text-brand" data-testid="login-notice">
                            {notice}
                        </p>
                    )}
                    {err && (
                        <p className="mt-2 text-wb-12 text-wb-status-error-text" data-testid="login-err" role="alert">
                            {err}{" "}
                            {errCode === CODE_PENDING && (
                                <Link href={`/signup?verify=${encodeURIComponent(userId.trim())}`} className="font-semibold text-brand underline" data-testid="login-resend">
                                    {t("au.login.resend")}
                                </Link>
                            )}
                            {errCode === CODE_LOCKED && (
                                <Link href="/reset-password" className="font-semibold text-brand underline">
                                    {t("au.login.go_reset")}
                                </Link>
                            )}
                        </p>
                    )}
                    <div className="mt-3 flex justify-end gap-3 text-wb-12" data-testid="login-forgot">
                        <Link href="/find-id" className="font-medium text-brand hover:underline">
                            {t("au.forgot_id")}
                        </Link>
                        <span className="text-wb-ntrl-4">|</span>
                        <Link href="/reset-password" className="font-medium text-brand hover:underline">
                            {t("au.forgot_pw")}
                        </Link>
                    </div>
                    <Button type="submit" variant="primary" className="mt-6 h-11 w-full text-wb-15" disabled={busy}>
                        {busy ? t("login.signing_in") : t("login.submit")}
                    </Button>
                    <p className="mt-5 text-center text-wb-13 text-wb-ntrl-6">
                        {t("login.no_account")}{" "}
                        <Link href="/signup" className="font-semibold text-brand hover:underline">{t("login.register")}</Link>
                    </p>
                </form>
            )}
        </AuthShell>
    );
}

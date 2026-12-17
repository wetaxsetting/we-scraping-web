"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Alert, AuthCard, authErrorText, CODE_ERRORS, CodeInput, Field, inputCls, PwInput, PwRules, Steps, useCountdown } from "@/components/auth/AuthUI";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/lib/i18n";
import { checkPw, checkResetCode, confirmReset, PREFILL_ID_KEY, requestReset } from "@/lib/weinvoice/accounts";
import { AuthError } from "@/lib/weinvoice/auth";

/**
 * Forgot password in 3 steps (UI Spec v1.4 A4): ID + e-mail → 6-digit code (15 minutes, e-mail C4) → new password.
 * Done: the account is unlocked and every other session is signed out (e-mail C5). The server never says whether the
 * ID / e-mail pair exists.
 */
export default function ResetPasswordPage() {
    const router = useRouter();
    const { t } = useTranslation();
    const [step, setStep] = useState(0);
    const [uid, setUid] = useState("");
    const [email, setEmail] = useState("");
    const [code, setCode] = useState("");
    const [pw, setPw] = useState("");
    const [pw2, setPw2] = useState("");
    const [err, setErr] = useState("");
    const [busy, setBusy] = useState(false);
    const [left, startCd] = useCountdown(60);

    const run = async (op: () => Promise<void>) => {
        setErr("");
        setBusy(true);
        try {
            await op();
        } catch (e) {
            if (step === 2 && e instanceof AuthError && CODE_ERRORS.has(e.code)) {
                setCode("");
                setStep(1);
            }
            setErr(authErrorText(e, t));
        } finally {
            setBusy(false);
        }
    };
    const send = () =>
        run(async () => {
            await requestReset(uid, email);
            setCode("");
            setStep(1);
            startCd();
        });
    const next = () =>
        run(async () => {
            await checkResetCode(uid, code);
            setStep(2);
        });
    const save = () =>
        run(async () => {
            await confirmReset(uid, code, pw);
            setStep(3);
        });

    return (
        <AuthCard>
            {step < 3 && <Steps labels={[t("au.rp.s1"), t("au.rp.s2"), t("au.rp.s3")]} cur={step} />}
            {step === 0 && (
                <div data-testid="rp-1">
                    <h2 className="text-wb-22 font-bold text-wb-dark">{t("au.forgot_pw")}</h2>
                    <p className="mt-1 text-wb-13 text-wb-ntrl-6">{t("au.rp.lead")}</p>
                    <Field label={t("au.id")}>
                        <input value={uid} onChange={(e) => setUid(e.target.value)} autoComplete="username" className={inputCls} data-testid="rp-id" />
                    </Field>
                    <Field label={t("au.rp.email")}>
                        <input value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className={inputCls} data-testid="rp-email" />
                    </Field>
                    {err && (
                        <Alert kind="error" testId="rp-err">
                            {err}
                        </Alert>
                    )}
                    <Button variant="primary" className="mt-5 h-11 w-full" disabled={busy || !uid.trim() || !email.trim()} onClick={() => void send()} data-testid="rp-send">
                        {t("au.rp.send")}
                    </Button>
                </div>
            )}
            {step === 1 && (
                <div data-testid="rp-2">
                    <h2 className="text-wb-22 font-bold text-wb-dark">{t("au.rp.code_title")}</h2>
                    <Alert kind="info">{t("au.rp.sent")}</Alert>
                    <CodeInput value={code} onChange={setCode} />
                    {err && (
                        <Alert kind="error" testId="rp-err">
                            {err}
                        </Alert>
                    )}
                    <Button variant="primary" className="mt-5 h-11 w-full" disabled={busy || code.length !== 6} onClick={() => void next()} data-testid="rp-next">
                        {t("au.continue")}
                    </Button>
                    <div className="mt-4 flex justify-center text-wb-13">
                        {left > 0 ? (
                            <span className="text-wb-ntrl-6">{t("au.resend_in", { s: left })}</span>
                        ) : (
                            <button type="button" className="cursor-pointer font-medium text-brand hover:underline" onClick={() => void send()} data-testid="rp-resend">
                                {t("au.resend")}
                            </button>
                        )}
                    </div>
                </div>
            )}
            {step === 2 && (
                <div data-testid="rp-3">
                    <h2 className="text-wb-22 font-bold text-wb-dark">{t("au.rp.new_title")}</h2>
                    <Field label={t("au.pw_new")} req>
                        <PwInput value={pw} onChange={setPw} testId="rp-pw" autoFocus />
                    </Field>
                    <PwRules pw={pw} loginId={uid} email={email} />
                    <Field label={t("au.pw2")} req hint={pw2 && pw !== pw2 ? <span className="text-wb-status-rejected-text">{t("au.err.pw_mismatch")}</span> : null}>
                        <PwInput value={pw2} onChange={setPw2} testId="rp-pw2" />
                    </Field>
                    {err && (
                        <Alert kind="error" testId="rp-err">
                            {err}
                        </Alert>
                    )}
                    <Button variant="primary" className="mt-5 h-11 w-full" disabled={busy || !checkPw(pw, uid, email).ok || pw !== pw2} onClick={() => void save()} data-testid="rp-save">
                        {t("au.rp.save")}
                    </Button>
                </div>
            )}
            {step === 3 && (
                <div data-testid="rp-done">
                    <h2 className="text-wb-22 font-bold text-wb-dark">{t("au.rp.done_title")}</h2>
                    <Alert kind="ok">{t("au.rp.done")}</Alert>
                    <Button variant="primary" className="mt-5 h-11 w-full" onClick={() => {
                            // The ID is handed over in sessionStorage, not in the URL (it is often an e-mail address).
                            sessionStorage.setItem(PREFILL_ID_KEY, uid.trim());
                            router.replace("/login?reset=1");
                        }} data-testid="rp-login">
                        {t("login.title")}
                    </Button>
                </div>
            )}
            {step < 3 && (
                <div className="mt-4 flex justify-center text-wb-13">
                    <Link href="/login" className="font-medium text-brand hover:underline">
                        ← {t("au.back_login")}
                    </Link>
                </div>
            )}
        </AuthCard>
    );
}

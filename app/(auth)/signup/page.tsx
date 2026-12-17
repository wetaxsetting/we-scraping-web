"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Alert, AuthCard, authErrorText, CodeInput, Field, inputCls, MailStatus, PwInput, PwRules, Steps, useCountdown } from "@/components/auth/AuthUI";
import { LabeledCheckbox } from "@/components/shared/LabeledCheckbox";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/lib/i18n";
import { checkPw, EMAIL_RE, ID_RE, idCheck, maskEmail, normPhone, resendSignup, signup, verifySignup, type IdCheck, type MailStatus as MailResult } from "@/lib/weinvoice/accounts";

/**
 * Sign-up in 3 steps (UI Spec v1.4 A2 / A7): details → e-mail code (6 digits, 10 minutes) → start.
 * The ID defaults to the e-mail and can be edited; one e-mail may own several IDs.
 * The "Xác thực email" button of e-mail C1 opens `/signup?verify=<ID>&code=<6 digits>`: the code is filled in, no new
 * code is sent. `/signup?verify=<ID>` alone (login of a pending account) sends a new code.
 */
export default function SignupPage() {
    const router = useRouter();
    const { t } = useTranslation();
    const [step, setStep] = useState(0);
    const [email, setEmail] = useState("");
    const [uid, setUid] = useState("");
    const [touched, setTouched] = useState(false);
    const [name, setName] = useState("");
    const [phone, setPhone] = useState("");
    const [company, setCompany] = useState("");
    const [mst, setMst] = useState("");
    const [pw, setPw] = useState("");
    const [pw2, setPw2] = useState("");
    const [agree, setAgree] = useState(false);
    const [err, setErr] = useState("");
    const [busy, setBusy] = useState(false);
    const [code, setCode] = useState("");
    const [masked, setMasked] = useState("");
    const [mres, setMres] = useState<MailResult | null>(null);
    const [av, setAv] = useState<IdCheck | null>(null);
    const [left, startCd] = useCountdown(60);
    const checkSeq = useRef(0);

    const resend = async (id: string) => {
        setErr("");
        setCode("");
        try {
            setMres(await resendSignup(id));
            startCd();
        } catch (e) {
            setErr(authErrorText(e, t));
        }
    };

    useEffect(() => {
        const q = new URLSearchParams(window.location.search);
        const v = (q.get("verify") ?? "").trim();
        if (!v) return;
        const c = (q.get("code") ?? "").replace(/\D/g, "").slice(0, 6);
        setUid(v);
        setStep(1);
        if (c.length === 6) setCode(c);
        else void resend(v);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // ID availability, checked on the server 400 ms after the last keystroke.
    useEffect(() => {
        if (step !== 0 || !uid.trim() || !ID_RE.test(uid.trim())) return;
        const seq = ++checkSeq.current;
        const h = setTimeout(() => {
            idCheck(uid)
                .then((r) => {
                    if (seq === checkSeq.current) setAv(r);
                })
                .catch(() => undefined);
        }, 400);
        return () => clearTimeout(h);
    }, [uid, step]);

    const idState: "empty" | "rule" | "taken" | "ok" | "checking" = !uid.trim() ? "empty" : !ID_RE.test(uid.trim()) ? "rule" : !av ? "checking" : !av.valid ? "rule" : av.available ? "ok" : "taken";
    const onEmail = (v: string) => {
        setEmail(v);
        if (!touched) {
            setUid(v.trim().toLowerCase());
            setAv(null);
        }
    };
    const editId = (v: string) => {
        setUid(v);
        setTouched(true);
        setAv(null);
    };
    const pwOk = checkPw(pw, uid, email).ok;
    const ready = agree && pwOk && pw === pw2 && idState === "ok" && EMAIL_RE.test(email.trim()) && !!name.trim() && normPhone(phone).length >= 9;

    const submit = async () => {
        setErr("");
        setBusy(true);
        try {
            const r = await signup({ userId: uid, email, name, phone, companyName: company, taxId: mst, password: pw, agree });
            setMasked(r.emailMasked);
            setMres(r.mail);
            setStep(1);
            startCd();
        } catch (e) {
            setErr(authErrorText(e, t));
        } finally {
            setBusy(false);
        }
    };
    const verify = async () => {
        setErr("");
        setBusy(true);
        try {
            await verifySignup(uid, code);
            setStep(2);
        } catch (e) {
            setErr(authErrorText(e, t));
        } finally {
            setBusy(false);
        }
    };

    return (
        <AuthCard width={step === 0 ? 480 : 420}>
            <Steps labels={[t("au.su.s1"), t("au.su.s2"), t("au.su.s3")]} cur={step} />
            {step === 0 && (
                <div data-testid="signup-1">
                    <h2 className="text-wb-22 font-bold text-wb-dark">{t("au.su.title")}</h2>
                    <Field label={t("au.email")} req hint={<span className="text-wb-ntrl-6">{t("au.su.email_hint")}</span>}>
                        <input value={email} onChange={(e) => onEmail(e.target.value)} autoComplete="email" placeholder="ten@congty.vn" className={inputCls} data-testid="su-email" />
                    </Field>
                    <Field
                        label={t("au.id")}
                        req
                        hint={
                            idState === "empty" ? (
                                <span className="text-wb-ntrl-6">{t("au.su.id_hint")}</span>
                            ) : idState === "rule" ? (
                                <span className="text-wb-status-rejected-text">{t("au.err.id_rule")}</span>
                            ) : idState === "taken" ? (
                                <span className="text-wb-status-rejected-text" data-testid="su-id-taken">
                                    {t("au.err.id_taken")} {t("au.su.suggest")}:{" "}
                                    {(av?.suggestions ?? []).map((s, i) => (
                                        <button key={s} type="button" onClick={() => editId(s)} className="cursor-pointer font-semibold text-brand underline">
                                            {i ? " · " : ""}
                                            {s}
                                        </button>
                                    ))}
                                </span>
                            ) : idState === "ok" ? (
                                <span className="text-wb-status-approved-text" data-testid="su-id-ok">
                                    ✓ {t("au.su.id_ok")} {touched ? t("au.su.id_edited") : t("au.su.id_same")}
                                </span>
                            ) : null
                        }
                    >
                        <input value={uid} onChange={(e) => editId(e.target.value)} autoComplete="username" placeholder={t("au.su.id_ph")} className={inputCls} data-testid="su-id" />
                    </Field>
                    <div className="grid grid-cols-2 gap-x-3">
                        <Field label={t("au.name")} req>
                            <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" className={inputCls} data-testid="su-name" />
                        </Field>
                        <Field label={t("au.phone")} req>
                            <input value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" placeholder="09xx xxx xxx" className={inputCls} data-testid="su-phone" />
                        </Field>
                        <Field label={t("au.company")}>
                            <input value={company} onChange={(e) => setCompany(e.target.value)} autoComplete="organization" className={inputCls} />
                        </Field>
                        <Field label={t("au.mst")}>
                            <input value={mst} onChange={(e) => setMst(e.target.value)} placeholder="0101234567" className={inputCls} data-testid="su-mst" />
                        </Field>
                    </div>
                    <Field label={t("login.password")} req>
                        <PwInput value={pw} onChange={setPw} testId="su-pw" />
                    </Field>
                    <PwRules pw={pw} loginId={uid} email={email} />
                    <Field label={t("au.pw2")} req hint={pw2 && pw !== pw2 ? <span className="text-wb-status-rejected-text">{t("au.err.pw_mismatch")}</span> : null}>
                        <PwInput value={pw2} onChange={setPw2} testId="su-pw2" />
                    </Field>
                    <div className="mt-4 text-wb-13" data-testid="su-agree">
                        <LabeledCheckbox checked={agree} onChange={setAgree} label={`${t("au.su.agree_1")} ${t("au.su.terms")} ${t("au.su.and")} ${t("au.su.privacy")}`} />
                    </div>
                    {err && (
                        <Alert kind="error" testId="su-err">
                            {err}
                        </Alert>
                    )}
                    <Button variant="primary" className="mt-5 h-11 w-full" onClick={submit} disabled={busy || !ready} data-testid="su-submit">
                        {t("au.signup")}
                    </Button>
                    <p className="mt-4 text-center text-wb-13 text-wb-ntrl-6">
                        {t("au.su.have")}{" "}
                        <Link href="/login" className="font-medium text-brand hover:underline">
                            {t("login.title")}
                        </Link>
                    </p>
                </div>
            )}
            {step === 1 && (
                <div data-testid="signup-2">
                    <h2 className="text-wb-22 font-bold text-wb-dark">{t("au.su.verify_title")}</h2>
                    <p className="mt-1 text-wb-13 text-wb-ntrl-6">{t("au.su.verify_sent", { e: masked || (email ? maskEmail(email) : uid) })}</p>
                    <MailStatus m={mres} />
                    <CodeInput value={code} onChange={setCode} />
                    {err && (
                        <Alert kind="error" testId="su-err">
                            {err}
                        </Alert>
                    )}
                    <Button variant="primary" className="mt-5 h-11 w-full" onClick={verify} disabled={busy || code.length !== 6} data-testid="su-verify">
                        {t("au.confirm")}
                    </Button>
                    <div className="mt-4 flex justify-center gap-3 text-wb-13">
                        {left > 0 ? (
                            <span className="text-wb-ntrl-6">{t("au.resend_in", { s: left })}</span>
                        ) : (
                            <button type="button" className="cursor-pointer font-medium text-brand hover:underline" onClick={() => void resend(uid)} data-testid="su-resend">
                                {t("au.resend")}
                            </button>
                        )}
                    </div>
                    <div className="mt-2 flex justify-center text-wb-13">
                        <Link href="/login" className="font-medium text-brand hover:underline">
                            ← {t("au.back_login")}
                        </Link>
                    </div>
                </div>
            )}
            {step === 2 && (
                <div data-testid="signup-3">
                    <h2 className="text-wb-22 font-bold text-wb-dark">{t("au.su.done_title")}</h2>
                    <Alert kind="ok">{t("au.su.done_msg", { id: uid })}</Alert>
                    <ol className="mt-4 flex list-decimal flex-col gap-1.5 pl-5 text-wb-13 text-wb-ntrl-8">
                        <li>{t("au.su.next1")}</li>
                        <li>{t("au.su.next2")}</li>
                        <li>{t("au.su.next3")}</li>
                    </ol>
                    <Button variant="primary" className="mt-5 h-11 w-full" onClick={() => router.replace("/sources/gdt?add=1")} data-testid="su-start">
                        {t("au.su.add_mst")}
                    </Button>
                    <Button variant="neutral" className="mt-2 h-11 w-full" onClick={() => router.replace("/dashboard")}>
                        {t("au.su.to_dash")}
                    </Button>
                </div>
            )}
        </AuthCard>
    );
}

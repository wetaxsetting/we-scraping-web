"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Alert, AuthCard, authErrorText, Field, inputCls, PwInput, PwRules } from "@/components/auth/AuthUI";
import { LabeledCheckbox } from "@/components/shared/LabeledCheckbox";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/lib/i18n";
import { acceptInvite, checkPw, ID_RE, idCheck, inviteInfo, normPhone, type IdCheck, type InviteInfo } from "@/lib/weinvoice/accounts";

/**
 * Accept a sub-account invitation (UI Spec v1.4 A5, e-mail C7): choose the ID (defaults to the invited e-mail, editable),
 * phone and password. The link `/invite?t=<token>` is valid 72 hours, single use. An e-mail that already owns accounts
 * still accepts (a new ID is added).
 */
export default function InvitePage() {
    const router = useRouter();
    const { t } = useTranslation();
    const [token, setToken] = useState("");
    const [inv, setInv] = useState<InviteInfo | null | undefined>(undefined);
    const [loadErr, setLoadErr] = useState("");
    const [uid, setUid] = useState("");
    const [phone, setPhone] = useState("");
    const [pw, setPw] = useState("");
    const [pw2, setPw2] = useState("");
    const [agree, setAgree] = useState(false);
    const [err, setErr] = useState("");
    const [busy, setBusy] = useState(false);
    const [av, setAv] = useState<IdCheck | null>(null);
    const seq = useRef(0);

    useEffect(() => {
        const tk = new URLSearchParams(window.location.search).get("t") ?? "";
        setToken(tk);
        if (!tk) {
            setInv(null);
            setLoadErr(t("au.inv.invalid"));
            return;
        }
        inviteInfo(tk)
            .then((r) => {
                setInv(r);
                setUid(r.suggestedUserId);
            })
            .catch((e) => {
                setInv(null);
                setLoadErr(authErrorText(e, t));
            });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        if (!inv || !uid.trim() || !ID_RE.test(uid.trim())) return;
        const n = ++seq.current;
        const h = setTimeout(() => {
            idCheck(uid)
                .then((r) => {
                    if (n === seq.current) setAv(r);
                })
                .catch(() => undefined);
        }, 400);
        return () => clearTimeout(h);
    }, [uid, inv]);

    const idState = !uid.trim() ? "empty" : !ID_RE.test(uid.trim()) ? "rule" : !av ? "checking" : !av.valid ? "rule" : av.available ? "ok" : "taken";
    const accept = async () => {
        if (!inv) return;
        setErr("");
        setBusy(true);
        try {
            await acceptInvite({ token, userId: uid, phone, name: inv.name, password: pw, agree });
            router.replace("/dashboard");
        } catch (e) {
            setErr(authErrorText(e, t));
            setBusy(false);
        }
    };

    return (
        <AuthCard>
            {inv === undefined ? (
                <p className="text-wb-13 text-wb-ntrl-6">…</p>
            ) : !inv ? (
                <div data-testid="inv-expired">
                    <h2 className="text-wb-22 font-bold text-wb-dark">{t("au.inv.expired_title")}</h2>
                    <Alert kind="warn">{loadErr || t("au.inv.expired")}</Alert>
                    <Link href="/login" className="mt-5 block text-center text-wb-13 font-medium text-brand hover:underline">
                        ← {t("au.back_login")}
                    </Link>
                </div>
            ) : (
                <div data-testid="inv-form">
                    <h2 className="text-wb-22 font-bold text-wb-dark">{t("au.inv.hello", { n: inv.name })}</h2>
                    <p className="mt-1 text-wb-13 text-wb-ntrl-6">{t("au.inv.lead", { o: inv.company || inv.inviter || "WeInvoice" })}</p>
                    {inv.existingIds.length > 0 && (
                        <Alert kind="info" testId="inv-existing">
                            {t("au.inv.existing", { n: inv.existingIds.length, ids: inv.existingIds.join(", ") })}
                        </Alert>
                    )}
                    <Field label={t("au.email")}>
                        <input value={inv.email} disabled className={inputCls} />
                    </Field>
                    <Field
                        label={t("au.id")}
                        req
                        hint={
                            idState === "rule" ? (
                                <span className="text-wb-status-rejected-text">{t("au.err.id_rule")}</span>
                            ) : idState === "taken" ? (
                                <span className="text-wb-status-rejected-text">
                                    {t("au.err.id_taken")} {t("au.su.suggest")}:{" "}
                                    {(av?.suggestions ?? []).map((s, i) => (
                                        <button key={s} type="button" onClick={() => { setUid(s); setAv(null); }} className="cursor-pointer font-semibold text-brand underline">
                                            {i ? " · " : ""}
                                            {s}
                                        </button>
                                    ))}
                                </span>
                            ) : idState === "ok" ? (
                                <span className="text-wb-status-approved-text">✓ {t("au.su.id_ok")}</span>
                            ) : null
                        }
                    >
                        <input value={uid} onChange={(e) => { setUid(e.target.value); setAv(null); }} autoComplete="username" className={inputCls} data-testid="inv-id" />
                    </Field>
                    <Field label={t("au.phone")} req>
                        <input value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" placeholder="09xx xxx xxx" className={inputCls} data-testid="inv-phone" />
                    </Field>
                    <Field label={t("login.password")} req>
                        <PwInput value={pw} onChange={setPw} testId="inv-pw" />
                    </Field>
                    <PwRules pw={pw} loginId={uid} email={inv.email} />
                    <Field label={t("au.pw2")} req hint={pw2 && pw !== pw2 ? <span className="text-wb-status-rejected-text">{t("au.err.pw_mismatch")}</span> : null}>
                        <PwInput value={pw2} onChange={setPw2} testId="inv-pw2" />
                    </Field>
                    <div className="mt-4 text-wb-13">
                        <LabeledCheckbox checked={agree} onChange={setAgree} label={`${t("au.su.agree_1")} ${t("au.su.terms")} ${t("au.su.and")} ${t("au.su.privacy")}`} />
                    </div>
                    {err && (
                        <Alert kind="error" testId="inv-err">
                            {err}
                        </Alert>
                    )}
                    <Button
                        variant="primary"
                        className="mt-5 h-11 w-full"
                        disabled={busy || !agree || idState !== "ok" || !checkPw(pw, uid, inv.email).ok || pw !== pw2 || normPhone(phone).length < 9}
                        onClick={() => void accept()}
                        data-testid="inv-accept"
                    >
                        {t("au.inv.activate")}
                    </Button>
                </div>
            )}
        </AuthCard>
    );
}

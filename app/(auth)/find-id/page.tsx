"use client";

import Link from "next/link";
import { useState } from "react";

import { Alert, AuthCard, authErrorText, Field, inputCls, MailStatus } from "@/components/auth/AuthUI";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/lib/i18n";
import { findId, normPhone, type MailStatus as MailResult, type MaskedAccount } from "@/lib/weinvoice/accounts";

/** Find ID (UI Spec v1.4 A3): by phone number; the screen shows only masked IDs / e-mails, the full ID goes by e-mail (C3). */
export default function FindIdPage() {
    const { t } = useTranslation();
    const [phone, setPhone] = useState("");
    const [res, setRes] = useState<{ accounts: MaskedAccount[]; mail: MailResult | null } | null>(null);
    const [err, setErr] = useState("");
    const [busy, setBusy] = useState(false);

    const go = async () => {
        setErr("");
        setBusy(true);
        try {
            setRes(await findId(phone));
        } catch (e) {
            setErr(authErrorText(e, t));
        } finally {
            setBusy(false);
        }
    };

    return (
        <AuthCard>
            <h2 className="text-wb-22 font-bold text-wb-dark">{t("au.forgot_id")}</h2>
            {res === null ? (
                <form
                    data-testid="fid-1"
                    onSubmit={(e) => {
                        e.preventDefault();
                        void go();
                    }}
                >
                    <p className="mt-1 text-wb-13 text-wb-ntrl-6">{t("au.fid.lead")}</p>
                    <Field label={t("au.phone")}>
                        <input value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" placeholder="09xx xxx xxx" className={inputCls} data-testid="fid-phone" />
                    </Field>
                    {err && (
                        <Alert kind="error" testId="fid-err">
                            {err}
                        </Alert>
                    )}
                    <Button type="submit" variant="primary" className="mt-5 h-11 w-full" disabled={busy || normPhone(phone).length < 9} data-testid="fid-go">
                        {t("au.fid.go")}
                    </Button>
                </form>
            ) : (
                <div data-testid="fid-2">
                    <Alert kind="ok">{t("au.fid.sent")}</Alert>
                    <MailStatus m={res.mail} />
                    {res.accounts.length > 0 && (
                        <ul className="mt-3 flex flex-col gap-1 text-wb-13" data-testid="fid-list">
                            {res.accounts.map((r, i) => (
                                <li key={i}>
                                    {t("au.id")}: <b className="font-mono">{r.userId}</b> · {t("au.fid.to")} <b>{r.email}</b>
                                </li>
                            ))}
                        </ul>
                    )}
                    <Link href="/login" className="mt-5 flex h-11 w-full items-center justify-center rounded-md bg-brand text-wb-14 font-semibold text-white hover:bg-brand-hover">
                        {t("login.title")}
                    </Link>
                </div>
            )}
            <div className="mt-4 flex justify-center gap-3 text-wb-13">
                <Link href="/login" className="font-medium text-brand hover:underline">
                    ← {t("au.back_login")}
                </Link>
                <Link href="/reset-password" className="font-medium text-brand hover:underline">
                    {t("au.forgot_pw")}
                </Link>
            </div>
        </AuthCard>
    );
}

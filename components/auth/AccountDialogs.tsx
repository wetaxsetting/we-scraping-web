"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Alert, authErrorText, Field, inputCls, PwInput, PwRules } from "@/components/auth/AuthUI";
import { useDialog } from "@/components/shared/dialog";
import { Modal } from "@/components/shared/Modal";
import { Button } from "@/components/ui/button";
import { userStorage } from "@/lib/auth/storage";
import { useTranslation } from "@/lib/i18n";
import { changePassword, checkPw, IDLE_MIN } from "@/lib/weinvoice/accounts";
import { accountEmail, LAST_ACTIVE_KEY, login, logout, session } from "@/lib/weinvoice/auth";

/**
 * Change password (UI Spec v1.4 B3, avatar menu). The server checks the current password, the rules and the last 3
 * passwords, signs every other session out and e-mails C5; this browser gets a fresh session and stays signed in.
 */
export function ChangePasswordDialog({ open, onClose, email }: { open: boolean; onClose: () => void; email?: string }) {
    const { t } = useTranslation();
    const { toast } = useDialog();
    const me = session.get();
    const mail = email ?? accountEmail(me?.userId);
    const [cur, setCur] = useState("");
    const [pw, setPw] = useState("");
    const [pw2, setPw2] = useState("");
    const [err, setErr] = useState("");
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        if (open) {
            setCur("");
            setPw("");
            setPw2("");
            setErr("");
        }
    }, [open]);
    const save = async () => {
        setErr("");
        if (!cur || !pw || !pw2) return setErr(t("au.err.required"));
        if (pw !== pw2) return setErr(t("au.err.pw_mismatch"));
        setBusy(true);
        try {
            const m = await changePassword(cur, pw);
            toast(t("au.cp.done"));
            if (m && !m.sent && m.error !== "not_configured") toast(t("au.mail_fail", { e: m.error ?? "" }), "error");
            onClose();
        } catch (e) {
            setErr(authErrorText(e, t));
        } finally {
            setBusy(false);
        }
    };
    return (
        <Modal
            open={open}
            onClose={onClose}
            width={460}
            title={t("au.cp.title")}
            footer={
                <>
                    <Button size="md" variant="neutral" onClick={onClose}>
                        {t("common.cancel")}
                    </Button>
                    <Button size="md" variant="primary" onClick={() => void save()} disabled={busy || !cur || !checkPw(pw, me?.userId, mail).ok || pw !== pw2} data-testid="cp-save">
                        {t("common.save")}
                    </Button>
                </>
            }
        >
            <div data-testid="cp-dialog">
                <Field label={t("au.cp.cur")} req>
                    <PwInput value={cur} onChange={setCur} testId="cp-cur" autoFocus autoComplete="current-password" />
                </Field>
                <Field label={t("au.pw_new")} req>
                    <PwInput value={pw} onChange={setPw} testId="cp-new" />
                </Field>
                <PwRules pw={pw} loginId={me?.userId} email={mail} />
                <Field label={t("au.pw2")} req hint={pw2 && pw !== pw2 ? <span className="text-wb-status-rejected-text">{t("au.err.pw_mismatch")}</span> : null}>
                    <PwInput value={pw2} onChange={setPw2} testId="cp-new2" />
                </Field>
                {err && (
                    <Alert kind="error" testId="cp-err">
                        {err}
                    </Alert>
                )}
                <p className="mt-3 text-wb-12 text-wb-ntrl-6">{t("au.cp.note")}</p>
            </div>
        </Modal>
    );
}

const readLast = (): number => Number(window.localStorage.getItem(LAST_ACTIVE_KEY) || 0) || Date.now();

/**
 * Idle timeout (UI Spec v1.4 A6): after 60 minutes without a click / key / scroll in any tab, a popup asks for the
 * password and keeps the page as it is. A wrong password counts towards the 5-wrong lock like a login. A password
 * reset elsewhere revokes this session on the server — the next request lands on /login.
 */
export function SessionGuard({ idleMinutes = IDLE_MIN }: { idleMinutes?: number }) {
    const router = useRouter();
    const { t } = useTranslation();
    const [expired, setExpired] = useState(false);
    const [pw, setPw] = useState("");
    const [err, setErr] = useState("");
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        let last = 0;
        const touch = () => {
            const n = Date.now();
            if (expired || n - last < 15_000) return;
            last = n;
            window.localStorage.setItem(LAST_ACTIVE_KEY, String(n));
        };
        const tick = () => {
            if (session.get() && Date.now() - readLast() > idleMinutes * 60_000) setExpired(true);
        };
        if (!window.localStorage.getItem(LAST_ACTIVE_KEY)) window.localStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
        const ev = ["mousedown", "keydown", "scroll", "touchstart"] as const;
        ev.forEach((e) => window.addEventListener(e, touch, { passive: true }));
        const iv = setInterval(tick, 30_000);
        tick();
        return () => {
            ev.forEach((e) => window.removeEventListener(e, touch));
            clearInterval(iv);
        };
    }, [expired, idleMinutes]);

    if (!expired) return null;
    const me = session.get();
    const go = async () => {
        if (!me) return;
        setErr("");
        setBusy(true);
        try {
            await login(me.userId, pw, userStorage.get()?.bizKey || undefined);
            window.localStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
            setPw("");
            setExpired(false);
        } catch (e) {
            setErr(authErrorText(e, t));
        } finally {
            setBusy(false);
        }
    };
    return (
        <Modal
            open
            onClose={() => {}}
            closeOnBackdrop={false}
            width={420}
            title={t("au.exp.title")}
            footer={
                <>
                    <Button
                        size="md"
                        variant="neutral"
                        onClick={async () => {
                            await logout();
                            router.replace("/login");
                        }}
                    >
                        {t("au.exp.relogin")}
                    </Button>
                    <Button size="md" variant="primary" onClick={() => void go()} disabled={busy || !pw} data-testid="exp-go">
                        {t("au.continue")}
                    </Button>
                </>
            }
        >
            <form
                data-testid="exp-dialog"
                onSubmit={(e) => {
                    e.preventDefault();
                    if (pw) void go();
                }}
            >
                <p className="text-wb-13 text-wb-ntrl-7">{t("au.exp.lead", { n: idleMinutes })}</p>
                <Field label={t("au.id")}>
                    <input value={me?.userId ?? ""} disabled className={inputCls} />
                </Field>
                <Field label={t("login.password")}>
                    <PwInput value={pw} onChange={setPw} testId="exp-pw" autoFocus autoComplete="current-password" />
                </Field>
                {err && <Alert kind="error">{err}</Alert>}
            </form>
        </Modal>
    );
}

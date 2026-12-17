"use client";

import { CheckCircle2, Circle, Eye, EyeOff } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { AuthShell } from "@/components/auth/AuthShell";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { checkPw, type MailStatus as MailResult } from "@/lib/weinvoice/accounts";
import { AuthError } from "@/lib/weinvoice/auth";

/**
 * Building blocks of the public account screens (UI Spec v1.4 A2–A5: sign-up, find ID, reset password, invite) —
 * ported from the spec source `components/auth/AuthUI.tsx`, on the WeCMS `AuthShell` frame.
 */
export function AuthCard({ children, width = 420 }: { children: ReactNode; width?: number }) {
    return (
        <AuthShell>
            <div className="w-full rounded-2xl bg-white p-8 shadow-wb-popup" style={{ maxWidth: width }}>
                {children}
            </div>
        </AuthShell>
    );
}

export function Field({ label, req, hint, children }: { label: string; req?: boolean; hint?: ReactNode; children: ReactNode }) {
    return (
        <label className="mt-4 block">
            <span className="block text-wb-13 font-medium text-wb-ntrl-8">
                {label}
                {req && <span className="text-wb-status-rejected-text"> *</span>}
            </span>
            <span className="mt-1.5 block">{children}</span>
            {hint && <span className="mt-1 block text-wb-12">{hint}</span>}
        </label>
    );
}

export const inputCls = "h-11 w-full rounded-md bg-white px-3 text-wb-14 shadow-wb-outline outline-none focus:shadow-wb-focus disabled:bg-wb-bg-sidebar disabled:text-wb-ntrl-6";

export function PwInput({ value, onChange, testId, autoFocus, autoComplete = "new-password" }: { value: string; onChange: (v: string) => void; testId?: string; autoFocus?: boolean; autoComplete?: string }) {
    const [show, setShow] = useState(false);
    return (
        <span className="relative block">
            <input type={show ? "text" : "password"} value={value} onChange={(e) => onChange(e.target.value)} autoFocus={autoFocus} autoComplete={autoComplete} className={cn(inputCls, "pr-10")} data-testid={testId} />
            <button type="button" tabIndex={-1} onClick={() => setShow((v) => !v)} className="absolute top-1/2 right-3 -translate-y-1/2 cursor-pointer text-wb-ntrl-5">
                {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
        </span>
    );
}

/** Password conditions, ticked green as they are met (§3.23: 8–64, 3/4 kinds, no ID / e-mail). */
export function PwRules({ pw, loginId, email }: { pw: string; loginId?: string; email?: string }) {
    const { t } = useTranslation();
    const c = checkPw(pw, loginId, email);
    const items: [string, boolean][] = [
        [t("au.pw.len"), c.len],
        [t("au.pw.kinds", { n: c.kinds }), c.kindsOk],
        [t("au.pw.upper"), c.upper],
        [t("au.pw.lower"), c.lower],
        [t("au.pw.digit"), c.digit],
        [t("au.pw.special"), c.special],
        [t("au.pw.noid"), c.noId],
    ];
    return (
        <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-0.5 text-wb-12" data-testid="pw-rules">
            {items.map(([l, ok]) => (
                <li key={l} className={cn("flex items-center gap-1", ok ? "text-wb-status-approved-text" : "text-wb-ntrl-6")}>
                    {ok ? <CheckCircle2 className="size-3.5" /> : <Circle className="size-3.5" />}
                    {l}
                </li>
            ))}
        </ul>
    );
}

/** 6-digit code input (pasting a whole code fills every box). */
export function CodeInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
    const refs = useRef<(HTMLInputElement | null)[]>([]);
    const digits = Array.from({ length: 6 }, (_, i) => value[i] ?? "");
    const set = (i: number, d: string) => {
        const arr = digits.slice();
        arr[i] = d;
        onChange(arr.join("").replace(/\s/g, "").slice(0, 6));
    };
    return (
        <div className="mt-3 flex gap-2" data-testid="code-input">
            {digits.map((d, i) => (
                <input
                    key={i}
                    ref={(el) => {
                        refs.current[i] = el;
                    }}
                    value={d}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    aria-label={`${i + 1}`}
                    onChange={(e) => {
                        const v = e.target.value.replace(/\D/g, "");
                        if (v.length > 1) {
                            onChange((value.slice(0, i) + v).slice(0, 6));
                            refs.current[Math.min(5, i + v.length)]?.focus();
                            return;
                        }
                        set(i, v);
                        if (v && i < 5) refs.current[i + 1]?.focus();
                    }}
                    onKeyDown={(e) => {
                        if (e.key === "Backspace" && !d && i > 0) refs.current[i - 1]?.focus();
                    }}
                    onPaste={(e) => {
                        const v = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
                        if (v) {
                            e.preventDefault();
                            onChange(v);
                            refs.current[Math.min(5, v.length)]?.focus();
                        }
                    }}
                    className="h-13 w-12 rounded-md text-center text-wb-22 font-bold shadow-wb-outline outline-none focus:shadow-wb-focus"
                />
            ))}
        </div>
    );
}

export function Alert({ kind, children, testId }: { kind: "error" | "warn" | "ok" | "info"; children: ReactNode; testId?: string }) {
    const cls = { error: "bg-wb-status-rejected-bg/60 text-wb-status-rejected-text", warn: "bg-wb-warn-bg text-wb-warn-text", ok: "bg-wb-status-approved-bg text-wb-status-approved-text", info: "bg-brand-soft text-brand" }[kind];
    return (
        <div className={cn("mt-3 rounded-md px-3 py-2 text-wb-13 leading-snug", cls)} data-testid={testId} role={kind === "error" ? "alert" : undefined}>
            {children}
        </div>
    );
}

/** The server could not send the e-mail → say so (the code / link only ever travels by e-mail). Sent → nothing extra. */
export function MailStatus({ m }: { m?: MailResult | null }) {
    const { t } = useTranslation();
    if (!m || m.sent) return null;
    const why = m.error === "not_configured" ? t("au.mail_not_configured") : (m.error ?? "");
    return (
        <Alert kind="warn" testId="mail-fail">
            {t("au.mail_fail", { e: why })}
        </Alert>
    );
}

export function Steps({ labels, cur }: { labels: string[]; cur: number }) {
    return (
        <div className="mb-5 flex gap-2 text-wb-12">
            {labels.map((l, i) => (
                <div key={l} className={cn("flex-1 border-t-[3px] pt-1.5", i < cur ? "border-wb-status-approved-text text-wb-status-approved-text" : i === cur ? "border-brand font-semibold text-brand" : "border-wb-table-border text-wb-ntrl-6")}>
                    {l}
                </div>
            ))}
        </div>
    );
}

/** "Resend code in 0:xx" countdown (§3.23: resend after 60 s). */
export function useCountdown(sec = 60): [number, () => void] {
    const [left, setLeft] = useState(0);
    const timer = useRef<ReturnType<typeof setInterval> | null>(null);
    useEffect(() => () => {
        if (timer.current) clearInterval(timer.current);
    }, []);
    const start = () => {
        setLeft(sec);
        if (timer.current) clearInterval(timer.current);
        timer.current = setInterval(
            () =>
                setLeft((v) => {
                    if (v <= 1 && timer.current) clearInterval(timer.current);
                    return Math.max(0, v - 1);
                }),
            1000,
        );
    };
    return [left, start];
}

/** Error text for a failed account call: the backend message is already in the user's language. */
export function authErrorText(e: unknown, t: (k: string) => string): string {
    const a = e instanceof AuthError ? e : null;
    const code = a?.code ?? (e as { code?: string })?.code;
    if (code === "WBE_NETWORK") return t("login.network_error");
    return (a?.message ?? (e as Error)?.message) || String(e);
}

/** Backend codes of the 6-digit-code checks (§3.23): wrong · expired · 5 wrong entries. */
export const CODE_ERRORS = new Set(["WBE3060", "WBE3061", "WBE3062"]);

"use client";

import { useEffect, useState } from "react";

import { ChangePasswordDialog } from "@/components/auth/AccountDialogs";
import { inputCls } from "@/components/auth/AuthUI";
import { useDialog } from "@/components/shared/dialog";
import PageLayout from "@/components/shared/PageLayout";
import { StatusPill } from "@/components/shared/StatusPill";
import { Button } from "@/components/ui/button";
import { userStorage } from "@/lib/auth/storage";
import { DATA_SOURCE } from "@/lib/api/weinvoice/source";
import { useTranslation } from "@/lib/i18n";
import { fmtDateTime } from "@/lib/weinvoice/format";
import { fetchLoginHistory, fetchProfile, normPhone, saveProfile, type LoginHistoryItem, type Profile } from "@/lib/weinvoice/accounts";
import { session } from "@/lib/weinvoice/auth";

/**
 * Hồ sơ cá nhân (UI Spec v1.4 B2): ID (fixed), e-mail, full name, phone; change password (B3); the 10 latest logins.
 * api mode: `/api/v1/weinvoice/account/{profile,login-history}`. Mock mode: the session profile only.
 */
export default function ProfilePage() {
    const { t } = useTranslation();
    const { toast } = useDialog();
    const me = session.get();
    const [profile, setProfile] = useState<Profile | null>(null);
    const [rows, setRows] = useState<LoginHistoryItem[]>([]);
    const [name, setName] = useState(me?.name ?? "");
    const [phone, setPhone] = useState("");
    const [busy, setBusy] = useState(false);
    const [cp, setCp] = useState(false);
    const api = DATA_SOURCE === "api";

    useEffect(() => {
        if (!api) return;
        fetchProfile()
            .then((p) => {
                setProfile(p);
                setName(p.userNm ?? "");
                setPhone(p.clphNo ?? "");
            })
            .catch((e: Error) => toast(e.message, "error"));
        fetchLoginHistory()
            .then(setRows)
            .catch((e: Error) => toast(e.message, "error"));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const save = async () => {
        if (!name.trim() || normPhone(phone).length < 9) {
            toast(!name.trim() ? t("au.err.name") : t("au.err.phone"), "error");
            return;
        }
        setBusy(true);
        try {
            const p = await saveProfile(name, phone);
            setProfile(p);
            // The header avatar reads the stored profile.
            const u = userStorage.get();
            if (u) userStorage.set({ ...u, userName: p.userNm || u.userName });
            toast(t("au.pf.saved"));
        } catch (e) {
            toast((e as Error).message, "error");
        } finally {
            setBusy(false);
        }
    };

    const box = "rounded-lg bg-white p-5 shadow-wb-card";
    const lbl = "mb-1.5 block text-wb-13 font-medium text-wb-ntrl-8";
    return (
        <PageLayout>
            <div className="mx-auto flex w-full max-w-[900px] flex-col gap-4 py-6" data-testid="profile">
                <h1 className="text-wb-22 font-bold tracking-wb-tight text-wb-dark">{t("au.profile")}</h1>
                <div className={box}>
                    <div className="grid gap-4 sm:grid-cols-2">
                        <label>
                            <span className={lbl}>
                                {t("au.id")} <span className="font-normal text-wb-ntrl-6">({t("au.pf.id_fixed")})</span>
                            </span>
                            <input className={inputCls} value={profile?.userId ?? me?.userId ?? ""} disabled />
                        </label>
                        <label>
                            <span className={lbl}>{t("au.email")}</span>
                            <input className={inputCls} value={profile?.email ?? ""} disabled />
                        </label>
                        <label>
                            <span className={lbl}>{t("au.name")}</span>
                            <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} disabled={!api} data-testid="pf-name" />
                        </label>
                        <label>
                            <span className={lbl}>{t("au.phone")}</span>
                            <input className={inputCls} value={phone} onChange={(e) => setPhone(e.target.value)} disabled={!api} data-testid="pf-phone" />
                        </label>
                        {profile?.role && (
                            <p className="text-wb-13 text-wb-ntrl-7 sm:col-span-2">
                                {t(profile.role === "sub" ? "au.role.sub" : "au.role.owner")}
                                {profile.cmpnNm ? ` · ${profile.cmpnNm}` : ""}
                                {profile.cmpnMst ? ` · MST ${profile.cmpnMst}` : ""}
                            </p>
                        )}
                    </div>
                    <div className="mt-4 flex gap-2">
                        {api && (
                            <Button size="md" variant="primary" onClick={() => void save()} disabled={busy} data-testid="pf-save">
                                {t("common.save")}
                            </Button>
                        )}
                        <Button size="md" variant="neutral" onClick={() => setCp(true)} data-testid="pf-cp">
                            {t("au.cp.title")}
                        </Button>
                    </div>
                </div>
                <div className={box}>
                    <h2 className="mb-3 text-wb-15 font-semibold">{t("au.pf.history")}</h2>
                    <table className="w-full border-collapse text-wb-13" data-testid="pf-history">
                        <thead>
                            <tr className="border-b border-wb-table-border bg-wb-bg-sidebar text-left">
                                <th className="px-3 py-2">{t("au.pf.at")}</th>
                                <th className="px-3 py-2">{t("au.pf.agent")}</th>
                                <th className="px-3 py-2">{t("au.pf.result")}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.slice(0, 10).map((h, i) => (
                                <tr key={i} className="border-b border-wb-table-border">
                                    <td className="px-3 py-2 whitespace-nowrap">{fmtDateTime(h.at)}</td>
                                    <td className="px-3 py-2">{h.agent || "—"}</td>
                                    <td className="px-3 py-2">
                                        <StatusPill size="sm" label={h.ok ? (h.reason === "signup" || h.reason === "invite" ? t(`au.pf.r.${h.reason}`) : t("au.pf.ok")) : t(`au.pf.r.${h.reason ?? "bad_pw"}`)} variant={h.ok ? "success" : "failed"} />
                                    </td>
                                </tr>
                            ))}
                            {!rows.length && (
                                <tr>
                                    <td colSpan={3} className="px-3 py-6 text-center text-wb-ntrl-6">
                                        —
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
            <ChangePasswordDialog open={cp} onClose={() => setCp(false)} email={profile?.email} />
        </PageLayout>
    );
}

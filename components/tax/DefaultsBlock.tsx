"use client";

import { useEffect, useMemo, useState } from "react";

import { guarded } from "@/components/catalog/shared";
import { useDialog } from "@/components/shared/dialog";
import { Modal } from "@/components/shared/Modal";
import { AccountPicker } from "@/components/tax/AccountPicker";
import { Button } from "@/components/ui/button";
import { addDays } from "@/lib/api/weinvoice/journal";
import { findAccount, listDefaultVersions, POSTING_KEYS, postable, resetDefaults, saveDefaultVersion, type DefaultVersion, type PostingDefaults, type PostingKey } from "@/lib/api/weinvoice/ledger";
import { fmtDate } from "@/lib/weinvoice/format";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/*
 * "Mặc định — khi không khớp quy tắc nào" inside the posting-rules panel (UI Spec v1.4 F7, file 02 §3.25): the posting
 * defaults are kept as versions by validity period (invoice issue date); a button per version selects it; editing asks
 * "Áp dụng từ ngày …" (the version ends the day before, a new version starts) or "Sửa cho khoảng hiệu lực đang chọn".
 * Record: docs/features/weinvoice/weinvoice-posting-rule-validity-2026-12-16.md.
 */

type AccList = Parameters<typeof AccountPicker>[0]["accounts"];

const CASES: { k: string; debit: PostingKey[]; credit: PostingKey[] }[] = [
    { k: "service", debit: ["service", "vatIn"], credit: ["payable"] },
    { k: "goods", debit: ["goods", "vatIn"], credit: ["payable"] },
    { k: "sales", debit: ["receivable"], credit: ["revenue", "vatOut"] },
    { k: "sales_svc", debit: ["receivable"], credit: ["revenueSvc", "vatOut"] },
    { k: "sales_disc", debit: ["salesDisc"], credit: ["receivable"] },
    { k: "sales_fee", debit: ["receivable"], credit: ["feeOut"] },
];

/** "Từ đầu → 31/10/2026" · "01/11/2026 → nay" */
export function versionLabel(v: { from?: string; to?: string }, t: (k: string) => string): string {
    return `${v.from ? fmtDate(v.from) : t("jr.begin")} → ${v.to ? fmtDate(v.to) : t("jr.now")}`;
}

/** The version a period opens on: the one valid on the period's last day, else the last one. */
export function versionFor(versions: DefaultVersion[], date: string): number {
    const i = versions.findIndex((v) => (!v.from || date >= v.from) && (!v.to || date <= v.to));
    return i >= 0 ? i : Math.max(0, versions.length - 1);
}

export function DefaultsBlock({ taxId, period, accList, onChanged }: { taxId: string; period: { from: string; to: string }; accList: AccList; onChanged?: () => void }) {
    const { t } = useTranslation();
    const { toast } = useDialog();
    const [versions, setVersions] = useState<DefaultVersion[] | null>(null);
    const [sel, setSel] = useState(0);
    const [edit, setEdit] = useState<PostingDefaults | null>(null);
    const [ask, setAsk] = useState(false);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        let live = true;
        if (!taxId) return;
        listDefaultVersions(taxId)
            .then((vs) => {
                if (!live) return;
                setVersions(vs);
                setSel(versionFor(vs, period.to));
            })
            .catch(() => live && setVersions([]));
        return () => {
            live = false;
        };
    }, [taxId, period.to]);

    const v = versions?.[sel];
    const run = (fn: () => Promise<void>) => {
        setBusy(true);
        return guarded(toast, t("jn.err"), fn).finally(() => setBusy(false));
    };
    const save = (applyFrom?: string) =>
        void run(async () => {
            if (!edit || !v) return;
            const r = await saveDefaultVersion(taxId, v.from, edit, applyFrom);
            setVersions(r.versions);
            if (r.err === "apply_from") return toast(v.from && applyFrom && applyFrom <= v.from ? t("jr.err_from_before", { d: fmtDate(v.from) }) : t("jr.err_from_after", { d: v.to ? fmtDate(v.to) : t("jr.now") }), "error");
            if (r.err) return toast(t("jn.pd_invalid", { a: edit[r.key as PostingKey] || "—" }), "error");
            setSel(applyFrom ? Math.max(0, r.versions.findIndex((x) => x.from === applyFrom)) : sel);
            setEdit(null);
            setAsk(false);
            toast(applyFrom ? t("jr.versioned", { d: fmtDate(applyFrom) }) : t("jn.pd_saved"));
            onChanged?.();
        });
    const startSave = () => {
        if (!edit) return;
        const bad = POSTING_KEYS.find((k) => postable(taxId, edit[k]) !== "ok");
        if (bad) return toast(t("jn.pd_invalid", { a: edit[bad] || "—" }), "error");
        setAsk(true);
    };
    const reset = () =>
        void run(async () => {
            await resetDefaults(taxId);
            const vs = await listDefaultVersions(taxId);
            setVersions(vs);
            setSel(0);
            setEdit(null);
            toast(t("jn.pd_reset_done"));
            onChanged?.();
        });

    const shown = edit ?? v?.defaults;
    return (
        <div className="mt-3 rounded-md bg-wb-bg-sidebar/60 p-3" data-testid="defaults-block">
            <div className="mb-2 flex flex-wrap items-center gap-2">
                <p className="text-wb-13 font-semibold">{t("jr.def_title")}</p>
                <div className="flex flex-wrap gap-1" data-testid="default-versions">
                    {(versions ?? []).map((x, i) => (
                        <button
                            key={x.from ?? "start"}
                            type="button"
                            disabled={!!edit}
                            onClick={() => setSel(i)}
                            className={cn("h-7 cursor-pointer rounded-md px-2.5 text-wb-12 font-medium shadow-wb-outline disabled:cursor-default", i === sel ? "bg-brand text-white" : "bg-white text-wb-ink hover:bg-wb-bg-sidebar")}
                        >
                            {versionLabel(x, t)}
                        </button>
                    ))}
                </div>
            </div>
            {shown ? (
                <div className="overflow-x-auto">
                    <table className="w-full text-wb-13">
                        <thead>
                            <tr className="border-b border-wb-table-border text-left text-wb-12 text-wb-ntrl-6">
                                <th className="w-[160px] py-2 font-medium">{t("jn.case")}</th>
                                <th className="py-2 font-medium">{t("jn.debit")}</th>
                                <th className="py-2 font-medium">{t("jn.credit")}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {CASES.map((c) => (
                                <tr key={c.k} className="border-b border-wb-table-border last:border-0">
                                    <td className="py-2 font-semibold">{t(`jn.case.${c.k}`)}</td>
                                    {(["debit", "credit"] as const).map((side) => (
                                        <td key={side} className="py-2">
                                            <div className="flex flex-wrap gap-1.5">
                                                {c[side].map((k) =>
                                                    edit ? (
                                                        <label key={k} className="flex items-center gap-1 text-wb-11 text-wb-ntrl-6">
                                                            {t(`jn.pd.${k}`)}
                                                            <AccountPicker width={240} value={edit[k]} onChange={(val) => setEdit({ ...edit, [k]: val })} accounts={accList} invalid={postable(taxId, edit[k]) !== "ok"} />
                                                        </label>
                                                    ) : (
                                                        <span key={k} className={cn("rounded px-1.5 py-0.5 font-mono text-wb-12", side === "debit" ? "bg-wb-status-progress-bg text-wb-status-progress-text" : "bg-wb-status-approved-bg text-wb-status-approved-text")} title={findAccount(taxId, shown[k])?.name}>
                                                            {shown[k] || "—"}
                                                        </span>
                                                    ),
                                                )}
                                            </div>
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ) : (
                <p className="text-wb-12 text-wb-ntrl-6">{t("common.loading")}</p>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-2">
                {edit ? (
                    <>
                        <Button variant="primary" size="wb-sm" disabled={busy} onClick={startSave} data-testid="defaults-save">{t("common.save")}</Button>
                        <Button variant="neutral" size="wb-sm" onClick={() => setEdit(null)}>{t("common.cancel")}</Button>
                    </>
                ) : (
                    <>
                        <Button variant="brand" size="wb-sm" disabled={!v} onClick={() => v && setEdit({ ...v.defaults })} data-testid="defaults-edit">{t("jn.pd_edit")}</Button>
                        <button type="button" className="cursor-pointer text-wb-12 text-brand hover:underline" disabled={busy} onClick={reset}>{t("jn.pd_reset")}</button>
                    </>
                )}
            </div>
            <p className="mt-2 text-wb-12 text-wb-ntrl-6">{t("jn.default_note")}</p>
            {ask && v && edit && <ApplyFromModal title={t("jr.def_ask")} min={v.from ? addDays(v.from, 1) : undefined} max={v.to} initial={period.from} allLabel={`${t("jr.def_this")} (${versionLabel(v, t)})`} allHint={t("jr.def_this_d")} busy={busy} onClose={() => setAsk(false)} onApply={(d) => save(d)} onAll={() => save()} />}
        </div>
    );
}

/**
 * "Áp dụng từ ngày …" (recommended) / edit for the whole period — shared by rules (F6) and default versions (F7).
 * `min` / `max`: allowed dates (ISO), the date must be after the current start and inside the current period.
 */
export function ApplyFromModal({ title, min, max, initial, allLabel, allHint, busy, onClose, onApply, onAll }: { title: string; min?: string; max?: string; initial: string; allLabel: string; allHint: string; busy?: boolean; onClose: () => void; onApply: (date: string) => void; onAll: () => void }) {
    const { t } = useTranslation();
    const clamp = (d: string) => (min && d < min ? min : max && d > max ? max : d);
    const [date, setDate] = useState(() => clamp(initial));
    const ok = useMemo(() => !!date && (!min || date >= min) && (!max || date <= max), [date, min, max]);
    return (
        <Modal open stackLevel={2} onClose={onClose} width={520} title={title}>
            <div className="flex flex-col gap-3 text-wb-13" data-testid="apply-from">
                <div className="rounded-md p-3 ring-1 ring-brand/30">
                    <p className="font-semibold">{t("jr.ask_from")}</p>
                    <p className="mt-0.5 text-wb-12 text-wb-ntrl-6">{t("jr.ask_from_d")}</p>
                    <div className="mt-2 flex items-center gap-2">
                        <input type="date" value={date} min={min} max={max} onChange={(e) => setDate(e.target.value)} className="h-9 rounded-md bg-white px-2.5 text-wb-13 shadow-wb-outline outline-none focus:shadow-wb-focus" data-testid="apply-from-date" />
                        <Button variant="primary" size="wb-sm" disabled={!ok || busy} onClick={() => onApply(date)} data-testid="apply-from-go">{t("jr.confirm_save")}</Button>
                    </div>
                    {!ok && <p className="mt-1 text-wb-12 text-wb-status-rejected-text">{min && date < min ? t("jr.err_from_before", { d: fmtDate(addDays(min, -1)) }) : t("jr.err_from_after", { d: max ? fmtDate(max) : t("jr.now") })}</p>}
                </div>
                <div className="rounded-md p-3 ring-1 ring-wb-table-border">
                    <p className="font-semibold">{allLabel}</p>
                    <p className="mt-0.5 text-wb-12 text-wb-ntrl-6">{allHint}</p>
                    <Button className="mt-2" variant="neutral" size="wb-sm" disabled={busy} onClick={onAll} data-testid="apply-all">{t("jr.confirm_save")}</Button>
                </div>
            </div>
        </Modal>
    );
}

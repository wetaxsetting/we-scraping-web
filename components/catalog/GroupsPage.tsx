"use client";

import { FolderTree, Plus } from "lucide-react";
import { useMemo, useState } from "react";

import { Field, guarded, LedgerGate, RowMenu, StatusText, inputCls } from "@/components/catalog/shared";
import { useDialog } from "@/components/shared/dialog";
import { LabeledCheckbox as Checkbox } from "@/components/shared/LabeledCheckbox";
import { Modal } from "@/components/shared/Modal";
import PageHeader from "@/components/shared/PageHeader";
import PageLayout from "@/components/shared/PageLayout";
import SearchInput from "@/components/shared/SearchInput";
import { Button } from "@/components/ui/button";
import { foldKey, getGroups, groupUsage, removeGroup, saveGroup, setGroupActive, useLedger, type ItemGroup } from "@/lib/api/weinvoice/ledger";
import { useStore } from "@/lib/api/weinvoice/store";
import { useTranslation } from "@/lib/i18n";

/**
 * Nhóm vật tư, hàng hoá, dịch vụ (UI Spec v1.2 §3.17) — mỗi VTHH thuộc 1 nhóm; tiền tố nhóm dùng sinh mã VTHH (HH00001…).
 * Record: docs/features/weinvoice/weinvoice-ledger-catalog-v1-2-2026-12-02.md.
 */
export default function GroupsPage() {
    const taxId = useStore((s) => s.activeTaxId);
    const { ready, error, version } = useLedger(taxId, { catalog: true });
    const { t } = useTranslation();
    return (
        <PageLayout>
            <PageHeader title={<span className="flex items-center gap-2"><FolderTree className="size-5 text-wb-ntrl-7" />{t("nav.i.item_groups")}</span>} subtitle={t("cat.grp.subtitle", { mst: taxId })} />
            <LedgerGate taxId={taxId} ready={ready} error={error}>
                <GroupsBody taxId={taxId} version={version} />
            </LedgerGate>
        </PageLayout>
    );
}

function GroupsBody({ taxId, version }: { taxId: string; version: number }) {
    const { t } = useTranslation();
    const { toast, confirm } = useDialog();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const list = useMemo(() => getGroups(taxId), [taxId, version]);
    const [q, setQ] = useState("");
    const [form, setForm] = useState<{ g: ItemGroup; original?: string } | null>(null);
    const kw = foldKey(q);
    const rows = list.filter((g) => !kw || foldKey(`${g.code} ${g.name}`).includes(kw));
    const usage = useMemo(() => Object.fromEntries(list.map((g) => [g.code, groupUsage(taxId, g.code)])), [list, taxId]);
    const del = async (g: ItemGroup) => {
        if (!(await confirm({ title: t("cat.grp.delete_q", { n: g.name }), danger: true, confirmLabel: t("common.delete") }))) return;
        await guarded(toast, t("cat.load_failed"), async () => {
            const err = await removeGroup(taxId, g.code);
            toast(err ? t(err, { n: usage[g.code] }) : t("cat.deleted"), err ? "error" : "success");
        });
    };
    const blank: ItemGroup = { code: "", name: "", prefix: "", active: true };
    return (
        <>
            <div className="flex flex-wrap items-center gap-2">
                <SearchInput value={q} onChange={setQ} placeholder={t("cat.grp.search")} />
                <div className="ml-auto"><Button size="md" variant="primary" icon={<Plus />} onClick={() => setForm({ g: { ...blank } })} data-testid="grp-add">{t("cat.add")}</Button></div>
            </div>
            <div className="flex min-h-[300px] flex-1 flex-col overflow-hidden rounded-lg bg-white shadow-wb-card">
                <div className="custom-scrollbar min-h-0 flex-1 overflow-auto">
                    <table className="w-full min-w-[760px] border-collapse text-wb-13" data-testid="grp-table">
                        <thead className="sticky top-0 z-10">
                            <tr className="h-[var(--h-wb-table-head)] border-b border-wb-table-border bg-wb-bg-sidebar text-left font-semibold text-wb-ntrl-8">
                                <th className="w-[180px] px-3">{t("cat.grp.c.code")}</th>
                                <th className="px-3">{t("cat.grp.c.name")}</th>
                                <th className="w-[150px] px-3">{t("cat.grp.c.prefix")}</th>
                                <th className="w-[110px] px-3 text-right">{t("cat.grp.c.items")}</th>
                                <th className="w-[140px] px-3">{t("cat.c.status")}</th>
                                <th className="w-[110px] px-3 text-center">{t("cat.c.actions")}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((g) => (
                                <tr key={g.code} className="h-[38px] border-b border-wb-table-border hover:bg-black/[0.02]" onDoubleClick={() => setForm({ g: { ...g }, original: g.code })} data-testid="grp-row">
                                    <td className="px-3 font-mono font-semibold">{g.code}</td>
                                    <td className="px-3">{g.name}</td>
                                    <td className="px-3 font-mono text-wb-12 text-wb-ntrl-7">{g.prefix}00001</td>
                                    <td className="px-3 text-right tabular-nums">{usage[g.code] || ""}</td>
                                    <td className="px-3"><StatusText active={g.active} on={t("cat.st.active")} off={t("cat.st.inactive")} /></td>
                                    <td className="px-3"><RowMenu onEdit={() => setForm({ g: { ...g }, original: g.code })} active={g.active} onToggle={() => void guarded(toast, t("cat.load_failed"), () => setGroupActive(taxId, g.code, !g.active))} onDelete={() => void del(g)} /></td>
                                </tr>
                            ))}
                            {rows.length === 0 && <tr><td colSpan={6} className="px-3 py-10 text-center text-wb-ntrl-6">{t("cat.empty")}</td></tr>}
                        </tbody>
                    </table>
                </div>
                <div className="border-t border-wb-table-border px-4 py-2 text-wb-13 font-semibold">{t("cat.total", { n: list.length })}</div>
            </div>
            {form && <GroupForm taxId={taxId} init={form.g} original={form.original} used={form.original ? usage[form.original] ?? 0 : 0} onClose={() => setForm(null)} onSaved={(again) => setForm(again ? { g: { ...blank } } : null)} />}
        </>
    );
}

function GroupForm({ taxId, init, original, used, onClose, onSaved }: { taxId: string; init: ItemGroup; original?: string; used: number; onClose: () => void; onSaved: (again: boolean) => void }) {
    const { t } = useTranslation();
    const { toast } = useDialog();
    const [g, setG] = useState(init);
    const [err, setErr] = useState("");
    const [busy, setBusy] = useState(false);
    const save = async (again: boolean) => {
        if (!g.code.trim() || !g.name.trim()) return setErr(t("cat.err.group_required"));
        setBusy(true);
        await guarded(toast, t("cat.load_failed"), async () => {
            const e = await saveGroup(taxId, g, original);
            if (e) return setErr(t(e));
            toast(t("cat.saved"), "success");
            onSaved(again);
        });
        setBusy(false);
    };
    return (
        <Modal open onClose={onClose} width={540} title={t(original ? "cat.grp.edit_t" : "cat.grp.add_t")}
            footer={<div className="flex w-full justify-end gap-2"><Button size="md" variant="neutral" onClick={onClose}>{t("common.cancel")}</Button><Button size="md" variant="brand" disabled={busy} onClick={() => void save(false)} data-testid="grp-save">{t("cat.save")}</Button>{!original && <Button size="md" variant="primary" disabled={busy} onClick={() => void save(true)}>{t("cat.save_add")}</Button>}</div>}>
            <div className="grid grid-cols-2 gap-3" data-testid="grp-form">
                <Field label={t("cat.grp.c.code")} req><input autoFocus className={inputCls()} value={g.code} maxLength={20} onChange={(e) => { const v = e.target.value.toUpperCase(); setG({ ...g, code: v, prefix: !g.prefix || g.prefix === g.code ? v : g.prefix }); setErr(""); }} data-testid="grp-code" /></Field>
                <Field label={t("cat.grp.c.prefix")} hint={t("cat.grp.prefix_hint", { p: g.prefix || g.code || "XX" })}><input className={inputCls()} value={g.prefix} maxLength={10} onChange={(e) => { setG({ ...g, prefix: e.target.value.toUpperCase() }); setErr(""); }} /></Field>
                <Field label={t("cat.grp.c.name")} req className="col-span-2"><input className={inputCls()} value={g.name} onChange={(e) => { setG({ ...g, name: e.target.value }); setErr(""); }} data-testid="grp-name" /></Field>
                <div className="col-span-2"><Checkbox checked={g.active} onChange={(v) => setG({ ...g, active: v })} label={t("cat.st.active")} /></div>
                {original && used > 0 && <p className="col-span-2 text-wb-12 text-wb-ntrl-6">{t("cat.grp.edit_note", { n: used })}</p>}
                {err && <p className="col-span-2 text-wb-13 text-wb-status-rejected-text">{err}</p>}
            </div>
        </Modal>
    );
}

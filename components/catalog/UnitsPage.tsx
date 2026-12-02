"use client";

import { Download, Plus, Ruler, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Field, guarded, LedgerGate, RowMenu, StatusText, inputCls } from "@/components/catalog/shared";
import { useDialog } from "@/components/shared/dialog";
import { LabeledCheckbox as Checkbox } from "@/components/shared/LabeledCheckbox";
import { Modal } from "@/components/shared/Modal";
import PageHeader from "@/components/shared/PageHeader";
import PageLayout from "@/components/shared/PageLayout";
import SearchInput from "@/components/shared/SearchInput";
import { Select } from "@/components/shared/Select";
import { Button } from "@/components/ui/button";
import { downloadUnits, foldKey, getUnits, removeUnit, saveUnit, setUnitActive, unitsFromInvoices, unitUsage, useLedger, type Unit } from "@/lib/api/weinvoice/ledger";
import { useStore } from "@/lib/api/weinvoice/store";
import { useTranslation } from "@/lib/i18n";

const blankUnit = (): Unit => ({ id: "", name: "", desc: "", aliases: "", active: true });

/**
 * Danh mục Đơn vị tính (UI Spec v1.2 §3.17) — tên + cách viết khác trên HĐ; gợi ý từ dòng hàng HĐ.
 * Record: docs/features/weinvoice/weinvoice-ledger-catalog-v1-2-2026-12-02.md.
 */
export default function UnitsPage() {
    const taxId = useStore((s) => s.activeTaxId);
    const { ready, error, version } = useLedger(taxId, { catalog: true });
    const { t } = useTranslation();
    return (
        <PageLayout>
            <PageHeader title={<span className="flex items-center gap-2"><Ruler className="size-5 text-wb-ntrl-7" />{t("nav.i.units")}</span>} subtitle={t("cat.unit.subtitle", { mst: taxId })} />
            <LedgerGate taxId={taxId} ready={ready} error={error}>
                <UnitsBody taxId={taxId} version={version} />
            </LedgerGate>
        </PageLayout>
    );
}

function UnitsBody({ taxId, version }: { taxId: string; version: number }) {
    const { t } = useTranslation();
    const { toast, confirm } = useDialog();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const list = useMemo(() => getUnits(taxId), [taxId, version]);
    const [q, setQ] = useState("");
    const [st, setSt] = useState<"active" | "inactive" | "all">("active");
    const [form, setForm] = useState<Unit | null>(null);
    const [suggest, setSuggest] = useState(false);
    const kw = foldKey(q);
    const rows = list.filter((u) => (st === "all" || (st === "active") === u.active) && (!kw || foldKey(`${u.name} ${u.desc} ${u.aliases}`).includes(kw)));
    const usage = useMemo(() => Object.fromEntries(list.map((u) => [u.id, unitUsage(taxId, u.id)])), [list, taxId]);

    const del = async (u: Unit) => {
        if (!(await confirm({ title: t("cat.unit.delete_q", { n: u.name }), danger: true, confirmLabel: t("common.delete") }))) return;
        await guarded(toast, t("cat.load_failed"), async () => {
            const err = await removeUnit(taxId, u.id);
            toast(err ? t(err, { n: usage[u.id] }) : t("cat.deleted"), err ? "error" : "success");
        });
    };
    const toggle = (u: Unit) => void guarded(toast, t("cat.load_failed"), () => setUnitActive(taxId, [u.id], !u.active));
    const exportXlsx = () => void guarded(toast, t("cat.load_failed"), () => downloadUnits(taxId));

    return (
        <>
            <div className="flex flex-wrap items-center gap-2">
                <SearchInput value={q} onChange={setQ} placeholder={t("cat.unit.search")} />
                <Select value={st} width={180} options={(["active", "inactive", "all"] as const).map((v) => ({ value: v, label: t(`cat.st.${v}`) }))} onChange={setSt} />
                <div className="ml-auto flex gap-2">
                    <Button size="md" variant="neutral" icon={<Sparkles />} onClick={() => setSuggest(true)} data-testid="unit-suggest">{t("cat.unit.from_inv")}</Button>
                    <Button size="md" variant="brand" icon={<Download />} disabled={!list.length} onClick={exportXlsx}>{t("cat.export")}</Button>
                    <Button size="md" variant="primary" icon={<Plus />} onClick={() => setForm(blankUnit())} data-testid="unit-add">{t("cat.add")}</Button>
                </div>
            </div>
            <div className="flex min-h-[360px] flex-1 flex-col overflow-hidden rounded-lg bg-white shadow-wb-card">
                <div className="custom-scrollbar min-h-0 flex-1 overflow-auto">
                    <table className="w-full min-w-[820px] border-collapse text-wb-13" data-testid="unit-table">
                        <thead className="sticky top-0 z-10">
                            <tr className="h-[var(--h-wb-table-head)] border-b border-wb-table-border bg-wb-bg-sidebar text-left font-semibold text-wb-ntrl-8">
                                <th className="w-[180px] px-3">{t("cat.unit.c.name")}</th>
                                <th className="w-[220px] px-3">{t("cat.c.desc")}</th>
                                <th className="px-3">{t("cat.unit.c.aliases")}</th>
                                <th className="w-[110px] px-3 text-right">{t("cat.c.used")}</th>
                                <th className="w-[140px] px-3">{t("cat.c.status")}</th>
                                <th className="w-[110px] px-3 text-center">{t("cat.c.actions")}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((u) => (
                                <tr key={u.id} className="h-[38px] border-b border-wb-table-border hover:bg-black/[0.02]" onDoubleClick={() => setForm({ ...u })} data-testid="unit-row">
                                    <td className="px-3 font-medium">{u.name}</td>
                                    <td className="px-3 text-wb-ntrl-7">{u.desc}</td>
                                    <td className="px-3 text-wb-12 text-wb-ntrl-7">{u.aliases}</td>
                                    <td className="px-3 text-right tabular-nums">{usage[u.id] || ""}</td>
                                    <td className="px-3"><StatusText active={u.active} on={t("cat.st.active")} off={t("cat.st.inactive")} /></td>
                                    <td className="px-3">
                                        <RowMenu onEdit={() => setForm({ ...u })} active={u.active} onToggle={() => toggle(u)} onDelete={() => void del(u)} />
                                    </td>
                                </tr>
                            ))}
                            {rows.length === 0 && <tr><td colSpan={6} className="px-3 py-10 text-center text-wb-ntrl-6">{t("cat.empty")}</td></tr>}
                        </tbody>
                    </table>
                </div>
                <div className="border-t border-wb-table-border px-4 py-2 text-wb-13 font-semibold">{t("cat.total", { n: list.length })}</div>
            </div>
            {form && <UnitForm taxId={taxId} init={form} onClose={() => setForm(null)} onSaved={(again) => setForm(again ? blankUnit() : null)} />}
            {suggest && <SuggestUnits taxId={taxId} onClose={() => setSuggest(false)} />}
        </>
    );
}

function UnitForm({ taxId, init, onClose, onSaved }: { taxId: string; init: Unit; onClose: () => void; onSaved: (again: boolean) => void }) {
    const { t } = useTranslation();
    const { toast } = useDialog();
    const [u, setU] = useState(init);
    const [err, setErr] = useState("");
    const [busy, setBusy] = useState(false);
    const isNew = !init.id;
    const save = async (again: boolean) => {
        if (!u.name.trim()) return setErr(t("cat.err.unit_required"));
        setBusy(true);
        await guarded(toast, t("cat.load_failed"), async () => {
            const r = await saveUnit(taxId, u);
            if (r.err) return setErr(t(r.err, r.params));
            toast(t("cat.saved"), "success");
            onSaved(again);
        });
        setBusy(false);
    };
    return (
        <Modal open onClose={onClose} width={520} title={t(isNew ? "cat.unit.add_t" : "cat.unit.edit_t")}
            footer={<div className="flex w-full justify-end gap-2"><Button size="md" variant="neutral" onClick={onClose}>{t("common.cancel")}</Button><Button size="md" variant="brand" disabled={busy} onClick={() => void save(false)} data-testid="unit-save">{t("cat.save")}</Button><Button size="md" variant="primary" disabled={busy} onClick={() => void save(true)}>{t("cat.save_add")}</Button></div>}>
            <div className="flex flex-col gap-3" data-testid="unit-form">
                <Field label={t("cat.unit.c.name")} req err={err}><input autoFocus className={inputCls(!!err)} value={u.name} maxLength={50} onChange={(e) => { setU({ ...u, name: e.target.value }); setErr(""); }} data-testid="unit-name" /></Field>
                <Field label={t("cat.c.desc")}><input className={inputCls()} value={u.desc} onChange={(e) => setU({ ...u, desc: e.target.value })} /></Field>
                <Field label={t("cat.unit.c.aliases")} hint={t("cat.unit.aliases_hint")}><input className={inputCls()} value={u.aliases} onChange={(e) => { setU({ ...u, aliases: e.target.value }); setErr(""); }} placeholder="Pcs; EA" data-testid="unit-aliases" /></Field>
                <Checkbox checked={u.active} onChange={(v) => setU({ ...u, active: v })} label={t("cat.st.active")} />
            </div>
        </Modal>
    );
}

function SuggestUnits({ taxId, onClose }: { taxId: string; onClose: () => void }) {
    const { t } = useTranslation();
    const { toast } = useDialog();
    const [sug, setSug] = useState<{ name: string; count: number }[] | null>(null);
    const [loadErr, setLoadErr] = useState("");
    const [sel, setSel] = useState<Set<string>>(new Set());
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        let live = true;
        unitsFromInvoices(taxId).then(
            (r) => live && setSug(r),
            (e: unknown) => live && setLoadErr(e instanceof Error && e.message ? e.message : t("cat.load_failed")),
        );
        return () => { live = false; };
    }, [taxId, t]);
    const add = async () => {
        setBusy(true);
        let n = 0;
        await guarded(toast, t("cat.load_failed"), async () => {
            for (const s of sug ?? []) if (sel.has(s.name) && !(await saveUnit(taxId, { id: "", name: s.name, desc: "", aliases: "", active: true })).err) n++;
        });
        setBusy(false);
        toast(t("cat.unit.added_n", { n }), "success");
        onClose();
    };
    return (
        <Modal open onClose={onClose} width={560} title={t("cat.unit.from_inv")}
            footer={<div className="flex w-full justify-end gap-2"><Button size="md" variant="neutral" onClick={onClose}>{t("common.cancel")}</Button><Button size="md" variant="primary" disabled={!sel.size || busy} onClick={() => void add()}>{t("cat.unit.add_sel", { n: sel.size })}</Button></div>}>
            <p className="mb-2 text-wb-13 text-wb-ntrl-7">{t("cat.unit.from_inv_hint")}</p>
            {loadErr ? (
                <p className="py-6 text-center text-wb-13 text-wb-status-rejected-text">{loadErr}</p>
            ) : !sug ? (
                <p className="py-6 text-center text-wb-13 text-wb-ntrl-6">{t("common.loading")}</p>
            ) : sug.length === 0 ? (
                <p className="py-6 text-center text-wb-13 text-wb-ntrl-6">{t("cat.unit.from_inv_none")}</p>
            ) : (
                <div className="custom-scrollbar max-h-[50vh] overflow-auto rounded-md ring-1 ring-wb-table-border" data-testid="unit-suggest-list">
                    {sug.map((s) => (
                        <div key={s.name} className="flex items-center justify-between border-b border-wb-table-border px-3 py-1.5 text-wb-13 last:border-b-0">
                            <Checkbox checked={sel.has(s.name)} onChange={(v) => setSel((c) => { const n = new Set(c); if (v) n.add(s.name); else n.delete(s.name); return n; })} label={s.name} />
                            <span className="text-wb-12 text-wb-ntrl-6">{t("cat.unit.seen_n", { n: s.count })}</span>
                        </div>
                    ))}
                </div>
            )}
        </Modal>
    );
}

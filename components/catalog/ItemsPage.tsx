"use client";

import { Boxes, ChevronDown, Copy, Download, FileUp, Hammer, Layers, Package, PackageCheck, Plus, Trash2, Wrench } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";

import { Field, guarded, LedgerGate, MenuItem, RowMenu, StatusText, inputCls } from "@/components/catalog/shared";
import { useDialog } from "@/components/shared/dialog";
import { LabeledCheckbox as Checkbox } from "@/components/shared/LabeledCheckbox";
import { Modal } from "@/components/shared/Modal";
import PageHeader from "@/components/shared/PageHeader";
import PageLayout from "@/components/shared/PageLayout";
import Pagination from "@/components/shared/Pagination";
import { Popover } from "@/components/shared/Popover";
import SearchInput from "@/components/shared/SearchInput";
import { Select } from "@/components/shared/Select";
import { AccountPicker } from "@/components/tax/AccountPicker";
import { Button } from "@/components/ui/button";
import {
    ACC_KEYS, ITEM_TYPES, TYPE_DEFAULTS, TYPE_GROUP, VAT_RATES,
    applyImport, blankItem, bulkUpdate, changeType, downloadItems, foldKey, getChart, getGroups, getItems, getUnits, hasChildren, itemHistory, nextCode, parseImport, postable, removeItems, sameName, saveItem, saveUnit, setItemsActive, useLedger, validateItem,
    type AccKey, type BulkPatch, type ImportApplied, type ImportResult, type Item, type ItemErr, type ItemType, type UnitConv, type VatRateCd,
} from "@/lib/api/weinvoice/ledger";
import { useStore } from "@/lib/api/weinvoice/store";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { readXlsxQuiet } from "@/lib/xlsxReader";

const TYPE_ICON: Record<ItemType, React.ReactNode> = { goods: <Package />, service: <Wrench />, material: <Layers />, product: <PackageCheck />, tool: <Hammer /> };
const rateLabel = (r: VatRateCd) => (r === "" ? "—" : /^\d+$/.test(r) ? `${r}%` : r);

/**
 * Danh mục Vật tư, hàng hoá, dịch vụ (UI Spec v1.2 §3.17) — chỉ thiết lập danh mục (TK ngầm định theo tính chất,
 * thuế suất, ĐVT + quy đổi); chưa quản lý tồn kho. Record: docs/features/weinvoice/weinvoice-ledger-catalog-v1-2-2026-12-02.md.
 */
export default function ItemsPage() {
    const taxId = useStore((s) => s.activeTaxId);
    const { ready, error, version } = useLedger(taxId, { catalog: true });
    const { t } = useTranslation();
    return (
        <PageLayout>
            <PageHeader title={<span className="flex items-center gap-2"><Boxes className="size-5 text-wb-ntrl-7" />{t("nav.i.items")}</span>} subtitle={t("cat.item.subtitle", { mst: taxId })} />
            <LedgerGate taxId={taxId} ready={ready} error={error}>
                <ItemsBody taxId={taxId} version={version} />
            </LedgerGate>
        </PageLayout>
    );
}

const errMap = (t: (k: string, p?: Record<string, string | number>) => string, e: ItemErr[]) => Object.fromEntries(e.map((x) => [x.field, t(x.key, x.params)]));

function ItemsBody({ taxId, version }: { taxId: string; version: number }) {
    const { t } = useTranslation();
    const { toast, confirm } = useDialog();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const list = useMemo(() => getItems(taxId), [taxId, version]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const groups = useMemo(() => getGroups(taxId), [taxId, version]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const units = useMemo(() => getUnits(taxId), [taxId, version]);
    const unitName = (id: string) => units.find((u) => u.id === id)?.name ?? "";

    const [q, setQ] = useState("");
    const [typeF, setTypeF] = useState<"all" | ItemType>("all");
    const [grpF, setGrpF] = useState("all");
    const [stF, setStF] = useState<"active" | "inactive" | "all">("active");
    const [rateF, setRateF] = useState<"all" | VatRateCd>("all");
    const [page, setPage] = useState(1);
    const [size, setSize] = useState(20);
    const [sel, setSel] = useState<Set<string>>(new Set());
    const [pickType, setPickType] = useState(false);
    const [form, setForm] = useState<Item | null>(null);
    const [bulk, setBulk] = useState(false);
    const [importOpen, setImportOpen] = useState(false);

    const kw = foldKey(q);
    const rows = list
        .filter((i) => (stF === "all" || (stF === "active") === i.active) && (typeF === "all" || i.type === typeF) && (grpF === "all" || i.group === grpF) && (rateF === "all" || i.vatRate === rateF))
        .filter((i) => !kw || foldKey(`${i.code} ${i.name} ${i.desc}`).includes(kw))
        .sort((a, b) => a.code.localeCompare(b.code));
    const pageRows = rows.slice((page - 1) * size, page * size);
    const allSel = pageRows.length > 0 && pageRows.every((i) => sel.has(i.id));

    const del = async (ids: string[]) => {
        if (!(await confirm({ title: t("cat.item.delete_q", { n: ids.length }), danger: true, confirmLabel: t("common.delete") }))) return;
        await guarded(toast, t("cat.load_failed"), async () => {
            await removeItems(taxId, ids);
            setSel(new Set());
            toast(t("cat.deleted"), "success");
        });
    };
    const setActive = (ids: string[], active: boolean, msg?: string) =>
        void guarded(toast, t("cat.load_failed"), async () => {
            await setItemsActive(taxId, ids, active);
            if (msg) toast(t(msg, { n: ids.length }), "success");
        });
    /** The list the screen shows, in its order — built by the server (no workbook writer in the browser). */
    const exportXlsx = () => void guarded(toast, t("cat.load_failed"), () => downloadItems(taxId, rows.map((i) => i.id)));
    const tpl = () => void guarded(toast, t("cat.load_failed"), () => downloadItems(taxId, [], true));

    const th = "px-3 text-left";
    return (
        <>
            <div className="flex flex-wrap items-center gap-2">
                <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder={t("cat.item.search")} />
                <Select value={typeF} prefix={t("cat.item.c.type")} width={190} highlight={typeF !== "all"} options={[{ value: "all" as const, label: t("common.all") }, ...ITEM_TYPES.map((k) => ({ value: k, label: t(`cat.type.${k}`) }))]} onChange={(v) => { setTypeF(v); setPage(1); }} />
                <Select value={grpF} prefix={t("cat.item.c.group")} width={170} highlight={grpF !== "all"} options={[{ value: "all", label: t("common.all") }, ...groups.map((g) => ({ value: g.code, label: `${g.code} · ${g.name}` }))]} onChange={(v) => { setGrpF(v); setPage(1); }} />
                <Select value={rateF} prefix={t("cat.item.c.vat")} width={170} highlight={rateF !== "all"} options={[{ value: "all" as const, label: t("common.all") }, ...VAT_RATES.map((r) => ({ value: r, label: r === "" ? t("cat.vat.none") : rateLabel(r) }))]} onChange={(v) => { setRateF(v); setPage(1); }} />
                <Select value={stF} width={180} options={(["active", "inactive", "all"] as const).map((v) => ({ value: v, label: t(`cat.st.${v}`) }))} onChange={(v) => { setStF(v); setPage(1); }} />
                <div className="ml-auto flex gap-2">
                    <Button size="md" variant="brand" icon={<Download />} disabled={!rows.length} onClick={exportXlsx}>{t("cat.export")}</Button>
                    <div className="flex">
                        <Button size="md" variant="primary" icon={<Plus />} className="rounded-r-none" onClick={() => setPickType(true)} data-testid="item-add">{t("cat.add")}</Button>
                        <Popover align="right" width={230} trigger={({ toggle }) => <Button size="md" variant="primary" className="rounded-l-none border-l border-white/30 px-2" onClick={toggle} aria-label="more"><ChevronDown /></Button>}>
                            {(close) => (
                                <div className="py-1">
                                    <MenuItem icon={<FileUp />} label={t("cat.import")} onClick={() => { close(); setImportOpen(true); }} />
                                    <MenuItem icon={<Download />} label={t("cat.template")} onClick={() => { close(); tpl(); }} />
                                </div>
                            )}
                        </Popover>
                    </div>
                </div>
            </div>
            {sel.size > 0 && (
                <div className="flex flex-wrap items-center gap-2 rounded-md bg-brand-softer px-3 py-2 text-wb-13" data-testid="item-bulkbar">
                    <b>{t("cat.selected", { n: sel.size })}</b>
                    <button type="button" className="cursor-pointer text-brand hover:underline" onClick={() => setSel(new Set())}>{t("cat.unselect")}</button>
                    <span className="mx-1 h-4 w-px bg-brand/30" />
                    <Button size="wb-sm" variant="brand" onClick={() => setBulk(true)} data-testid="item-bulk-edit">{t("cat.bulk_edit")}</Button>
                    <Button size="wb-sm" variant="neutral" onClick={() => setActive([...sel], false, "cat.stopped_n")}>{t("cat.stop")}</Button>
                    <Button size="wb-sm" variant="neutral" onClick={() => setActive([...sel], true, "cat.resumed_n")}>{t("cat.resume")}</Button>
                    <Button size="wb-sm" variant="neutral" icon={<Trash2 />} onClick={() => void del([...sel])}>{t("common.delete")}</Button>
                </div>
            )}
            <div className="flex min-h-[360px] flex-1 flex-col overflow-hidden rounded-lg bg-white shadow-wb-card">
                <div className="custom-scrollbar min-h-0 flex-1 overflow-auto">
                    <table className="w-full min-w-[1280px] border-collapse text-wb-13" data-testid="item-table">
                        <thead className="sticky top-0 z-10">
                            <tr className="h-[var(--h-wb-table-head)] border-b border-wb-table-border bg-wb-bg-sidebar font-semibold text-wb-ntrl-8">
                                <th className="w-[40px] px-3"><Checkbox checked={allSel} onChange={() => setSel((c) => { const n = new Set(c); pageRows.forEach((i) => (allSel ? n.delete(i.id) : n.add(i.id))); return n; })} /></th>
                                <th className={cn(th, "w-[120px]")}>{t("cat.item.c.code")}</th>
                                <th className={th}>{t("cat.item.c.name")}</th>
                                <th className={cn(th, "w-[130px]")}>{t("cat.item.c.type")}</th>
                                <th className={cn(th, "w-[80px]")}>{t("cat.item.c.group")}</th>
                                <th className={cn(th, "w-[80px]")}>{t("cat.item.c.unit")}</th>
                                <th className={cn(th, "w-[80px] text-right")}>{t("cat.item.c.vat")}</th>
                                <th className={cn(th, "w-[110px]")}>{t("cat.item.c.rdc")}</th>
                                <th className={cn(th, "w-[90px]")}>{t("cat.item.c.buy_acc")}</th>
                                <th className={cn(th, "w-[90px]")}>{t("cat.item.c.sell_acc")}</th>
                                <th className={cn(th, "w-[120px]")}>{t("cat.c.status")}</th>
                                <th className="w-[110px] px-3 text-center">{t("cat.c.actions")}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {pageRows.map((i) => (
                                <tr key={i.id} className={cn("h-[38px] border-b border-wb-table-border hover:bg-black/[0.02]", !i.active && "text-wb-ntrl-5", sel.has(i.id) && "bg-brand-softer/40")} onDoubleClick={() => setForm({ ...i })} data-testid="item-row">
                                    <td className="px-3"><Checkbox checked={sel.has(i.id)} onChange={() => setSel((c) => { const n = new Set(c); if (n.has(i.id)) n.delete(i.id); else n.add(i.id); return n; })} /></td>
                                    <td className="px-3 font-mono font-semibold">{i.code}</td>
                                    <td className="px-3"><span className="line-clamp-1" title={i.name}>{i.name}</span></td>
                                    <td className="px-3"><span className="inline-flex items-center gap-1 text-wb-12 [&_svg]:size-3.5 [&_svg]:text-wb-ntrl-6">{TYPE_ICON[i.type]}{t(`cat.type.${i.type}`)}</span></td>
                                    <td className="px-3 font-mono text-wb-12">{i.group}</td>
                                    <td className="px-3">{unitName(i.unitId)}</td>
                                    <td className="px-3 text-right">{rateLabel(i.vatRate)}</td>
                                    <td className="px-3 text-wb-12">{t(`cat.rdc.${i.taxRdc}`)}</td>
                                    <td className="px-3 font-mono text-wb-12">{i.type === "service" ? i.expAcc : i.invAcc}</td>
                                    <td className="px-3 font-mono text-wb-12">{i.revAcc}</td>
                                    <td className="px-3"><StatusText active={i.active} on={t("cat.st.active")} off={t("cat.st.inactive")} /></td>
                                    <td className="px-3">
                                        <RowMenu onEdit={() => setForm({ ...i })} active={i.active} onToggle={() => setActive([i.id], !i.active)} onDelete={() => void del([i.id])}
                                            extra={(close) => <MenuItem icon={<Copy />} label={t("cat.duplicate")} onClick={() => { close(); setForm({ ...i, id: "", code: nextCode(taxId, i.group), name: `${i.name} (bản sao)`, history: [] }); }} />} />
                                    </td>
                                </tr>
                            ))}
                            {pageRows.length === 0 && <tr><td colSpan={12} className="px-3 py-12 text-center text-wb-ntrl-6">{list.length ? t("cat.empty") : t("cat.item.empty_first")}</td></tr>}
                        </tbody>
                    </table>
                </div>
                <div className="border-t border-wb-table-border px-4 py-2 text-wb-13"><b>{t("cat.total", { n: list.length })}</b>{rows.length !== list.length && <span className="text-wb-ntrl-6"> · {t("cat.showing", { n: rows.length })}</span>}</div>
            </div>
            <Pagination
                page={page}
                pageCount={Math.max(1, Math.ceil(rows.length / size))}
                pageSize={size}
                totalLabel={t("common.showing", { from: rows.length ? (page - 1) * size + 1 : 0, to: Math.min(page * size, rows.length), total: rows.length })}
                onPageChange={setPage}
                onPageSizeChange={(n) => { setSize(n); setPage(1); }}
            />

            {pickType && <TypePicker onClose={() => setPickType(false)} onPick={(ty) => { setPickType(false); setForm(blankItem(taxId, ty)); }} />}
            {form && <ItemForm key={form.id || form.code} taxId={taxId} init={form} onClose={() => setForm(null)} onSaved={(again, last) => setForm(again ? { ...blankItem(taxId, last.type), group: last.group, code: nextCode(taxId, last.group) } : null)} />}
            {bulk && <BulkDialog taxId={taxId} ids={[...sel]} onClose={() => setBulk(false)} />}
            {importOpen && <ImportDialog taxId={taxId} onClose={() => setImportOpen(false)} />}
        </>
    );
}

function TypePicker({ onClose, onPick }: { onClose: () => void; onPick: (t: ItemType) => void }) {
    const { t } = useTranslation();
    return (
        <Modal open onClose={onClose} width={560} title={t("cat.item.pick_type")}>
            <div className="flex flex-col" data-testid="item-type-picker">
                {ITEM_TYPES.map((k) => (
                    <button key={k} type="button" onClick={() => onPick(k)} className="flex cursor-pointer items-center gap-4 border-b border-wb-table-border px-2 py-3 text-left last:border-b-0 hover:bg-brand-softer/50" data-testid={`type-${k}`}>
                        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-brand text-white [&_svg]:size-5">{TYPE_ICON[k]}</span>
                        <span><b className="block text-wb-14">{t(`cat.type.${k}`)}</b><span className="text-wb-12 text-wb-ntrl-6">{t(`cat.type_hint.${k}`)}</span></span>
                    </button>
                ))}
            </div>
        </Modal>
    );
}

const ACC_LABEL: Record<AccKey, string> = { invAcc: "cat.acc.inv", expAcc: "cat.acc.exp", revAcc: "cat.acc.rev", discAcc: "cat.acc.disc", allowAcc: "cat.acc.allow", rtnAcc: "cat.acc.rtn" };

function usePostable(taxId: string) {
    const chart = getChart(taxId);
    return useMemo(() => chart.filter((a) => a.active && !hasChildren(chart, a.no)), [chart]);
}

function ItemForm({ taxId, init, onClose, onSaved }: { taxId: string; init: Item; onClose: () => void; onSaved: (again: boolean, last: Item) => void }) {
    const { t } = useTranslation();
    const { toast } = useDialog();
    const accs = usePostable(taxId);
    const groups = getGroups(taxId);
    const allUnits = getUnits(taxId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const units = useMemo(() => allUnits.filter((u) => u.active || u.id === init.unitId || init.convs.some((c) => c.unitId === u.id)), [allUnits]);
    const [it, setIt] = useState<Item>(init);
    const [errs, setErrs] = useState<Record<string, string>>({});
    const [typeOpen, setTypeOpen] = useState(false);
    const [codeTouched, setCodeTouched] = useState(!!init.id);
    const isNew = !init.id;
    /** Change log of a stored item (§3.17 "Lưu lịch sử thay đổi"), newest first — read when the form opens. */
    const [history, setHistory] = useState<{ at: string; by: string; what: string }[]>([]);
    useEffect(() => {
        if (!init.id) return;
        let live = true;
        itemHistory(taxId, init.id)
            .then((h) => { if (live) setHistory(h ?? []); })
            .catch(() => { /* the footer line is optional — the form works without it */ });
        return () => { live = false; };
    }, [taxId, init.id]);
    const set = (p: Partial<Item>) => { setIt((c) => ({ ...c, ...p })); setErrs({}); };
    const dup = sameName(taxId, it);
    const [busy, setBusy] = useState(false);
    const save = async (again: boolean) => {
        const local = validateItem(taxId, it);
        if (local.length) return setErrs(errMap(t, local));
        setBusy(true);
        await guarded(toast, t("cat.load_failed"), async () => {
            const e = await saveItem(taxId, it);
            if (e.length) return setErrs(errMap(t, e));
            toast(t("cat.saved"), "success");
            onSaved(again, it);
        });
        setBusy(false);
    };
    /** Quick-add a unit from the form; returns the server id ("" when it was refused). */
    const addUnit = async (name: string): Promise<string> => {
        let id = "";
        await guarded(toast, t("cat.load_failed"), async () => {
            const r = await saveUnit(taxId, { id: "", name, desc: "", aliases: "", active: true });
            if (r.err) toast(t(r.err, r.params), "error");
            else id = r.id ?? "";
        });
        return id;
    };
    const setConv = (i: number, p: Partial<UnitConv>) => set({ convs: it.convs.map((c, k) => (k === i ? { ...c, ...p } : c)) });
    const mainName = units.find((u) => u.id === it.unitId)?.name ?? "";
    const convDesc = (c: UnitConv) => { const n = units.find((u) => u.id === c.unitId)?.name; return n && mainName && c.rate > 0 ? (c.op === "mul" ? `1 ${n} = ${c.rate} ${mainName}` : `1 ${mainName} = ${c.rate} ${n}`) : ""; };
    const accField = (k: AccKey) => {
        if (k === "invAcc" && it.type === "service") return null;
        const label = k === "expAcc" && it.type === "service" ? t("cat.acc.exp_svc") : t(ACC_LABEL[k]);
        return (
            <Field key={k} label={label} err={errs[k]} hint={it[k] !== TYPE_DEFAULTS[it.type][k] && TYPE_DEFAULTS[it.type][k] ? t("cat.acc.default_is", { a: TYPE_DEFAULTS[it.type][k] }) : undefined}>
                <AccountPicker value={it[k]} onChange={(v) => set({ [k]: v, accEdited: { ...it.accEdited, [k]: true } } as Partial<Item>)} accounts={accs} width={250} invalid={!!it[k] && postable(taxId, it[k]) !== "ok"} highlight={!!it.accEdited[k]} testId={`item-${k}`} />
            </Field>
        );
    };
    const sec = "rounded-md p-3 ring-1 ring-wb-table-border";
    return (
        <Modal open onClose={onClose} width="min(980px, 96vw)" title={t(isNew ? "cat.item.add_t" : "cat.item.edit_t")}
            footer={<div className="flex w-full items-center gap-2">{!isNew && history.length ? <span className="text-wb-11 text-wb-ntrl-5" data-testid="item-history" title={history.slice(0, 8).map((h) => [h.at.slice(0, 16).replace("T", " "), h.by, h.what].filter(Boolean).join(" · ")).join("\n")}>{t("cat.item.updated", { d: (it.updatedAt || history[0].at).slice(0, 16).replace("T", " ") })}</span> : null}<span className="ml-auto" /><Button size="md" variant="neutral" onClick={onClose}>{t("common.cancel")}</Button><Button size="md" variant="brand" disabled={busy} onClick={() => void save(false)} data-testid="item-save">{t("cat.save")}</Button><Button size="md" variant="primary" disabled={busy} onClick={() => void save(true)} data-testid="item-save-add">{t("cat.save_add")}</Button></div>}>
            <div className="flex flex-col gap-3" data-testid="item-form">
                <div className="flex items-center gap-3">
                    <span className="flex size-9 items-center justify-center rounded-full bg-brand text-white [&_svg]:size-4">{TYPE_ICON[it.type]}</span>
                    <b className="text-wb-14">{t(`cat.type.${it.type}`)}</b>
                    <Popover width={240} trigger={({ toggle }) => <button type="button" className="cursor-pointer text-wb-13 font-medium text-brand underline" onClick={() => { toggle(); setTypeOpen(!typeOpen); }} data-testid="item-change-type">{t("cat.item.change_type")}</button>}>
                        {(close) => <div className="py-1">{ITEM_TYPES.filter((k) => k !== it.type).map((k) => <MenuItem key={k} icon={TYPE_ICON[k]} label={t(`cat.type.${k}`)} onClick={() => { close(); setIt((c) => { const n = changeType(c, k); const g = groups.some((x) => x.code === c.group) && c.group !== "" && c.group !== TYPE_GROUP[c.type] ? c.group : TYPE_GROUP[k]; return { ...n, group: g, code: codeTouched ? n.code : nextCode(taxId, g) }; }); }} />)}</div>}
                    </Popover>
                </div>
                <div className="grid grid-cols-6 gap-3">
                    <Field label={t("cat.item.c.name")} req err={errs.name} hint={dup ? t("cat.item.dup_name", { c: dup.code }) : undefined} className="col-span-6"><input autoFocus className={inputCls(!!errs.name)} value={it.name} maxLength={255} onChange={(e) => set({ name: e.target.value })} data-testid="item-name" /></Field>
                    <Field label={t("cat.item.c.code")} req err={errs.code} className="col-span-2"><input className={cn(inputCls(!!errs.code), "font-mono")} value={it.code} maxLength={25} onChange={(e) => { setCodeTouched(true); set({ code: e.target.value.replace(/\s/g, "") }); }} data-testid="item-code" /></Field>
                    <Field label={t("cat.item.c.group")} className="col-span-2">
                        <select className={inputCls()} value={it.group} onChange={(e) => { const g = e.target.value; set({ group: g, ...(codeTouched ? {} : { code: nextCode(taxId, g) }) }); }} data-testid="item-group">
                            <option value="">—</option>
                            {groups.filter((g) => g.active || g.code === it.group).map((g) => <option key={g.code} value={g.code}>{g.code} · {g.name}</option>)}
                        </select>
                    </Field>
                    <Field label={t("cat.item.c.unit_main")} err={errs.unitId} className="col-span-2">
                        <UnitSelect units={units} value={it.unitId} onChange={(v) => set({ unitId: v })} onAdd={addUnit} testId="item-unit" />
                    </Field>
                    <Field label={t("cat.item.c.vat_full")} className="col-span-2">
                        <select className={inputCls()} value={it.vatRate} onChange={(e) => set({ vatRate: e.target.value as VatRateCd })} data-testid="item-vat">
                            {VAT_RATES.map((r) => <option key={r} value={r}>{r === "" ? t("cat.vat.none") : rateLabel(r)}</option>)}
                        </select>
                    </Field>
                    <Field label={t("cat.item.c.rdc_full")} className="col-span-2">
                        <select className={inputCls()} value={it.taxRdc} onChange={(e) => set({ taxRdc: e.target.value as Item["taxRdc"] })}>
                            {(["unknown", "yes", "no"] as const).map((r) => <option key={r} value={r}>{t(`cat.rdc.${r}`)}</option>)}
                        </select>
                    </Field>
                    <Field label={t("cat.c.status")} className="col-span-2"><select className={inputCls()} value={it.active ? "1" : "0"} onChange={(e) => set({ active: e.target.value === "1" })}><option value="1">{t("cat.st.active")}</option><option value="0">{t("cat.st.inactive")}</option></select></Field>
                    <Field label={t("cat.c.desc")} className="col-span-6"><textarea className={cn(inputCls(), "h-16 py-1.5")} value={it.desc} onChange={(e) => set({ desc: e.target.value })} /></Field>
                    <Field label={t("cat.item.buy_desc")} className="col-span-3"><input className={inputCls()} value={it.buyDesc} placeholder={it.name} onChange={(e) => set({ buyDesc: e.target.value })} /></Field>
                    <Field label={t("cat.item.sell_desc")} className="col-span-3"><input className={inputCls()} value={it.sellDesc} placeholder={it.name} onChange={(e) => set({ sellDesc: e.target.value })} /></Field>
                </div>
                <div className={sec} data-testid="item-acc-sec">
                    <p className="mb-2 text-wb-13 font-semibold">{t("cat.item.sec_acc")} <span className="font-normal text-wb-12 text-wb-ntrl-6">· {t("cat.item.sec_acc_hint")}</span></p>
                    <div className="grid grid-cols-3 gap-3">{ACC_KEYS.map(accField)}</div>
                </div>
                <div className={sec} data-testid="item-conv-sec">
                    <p className="mb-1 text-wb-13 font-semibold">{t("cat.item.sec_conv")}</p>
                    <p className="mb-2 text-wb-12 text-wb-ntrl-6">{t("cat.item.sec_conv_hint")}</p>
                    {it.convs.length > 0 && (
                        <table className="mb-2 w-full text-wb-13">
                            <thead><tr className="text-left text-wb-12 text-wb-ntrl-6"><th className="py-1 pr-2">{t("cat.conv.unit")}</th><th className="py-1 pr-2">{t("cat.conv.rate")}</th><th className="py-1 pr-2">{t("cat.conv.op")}</th><th className="py-1 pr-2">{t("cat.c.desc")}</th><th /></tr></thead>
                            <tbody>
                                {it.convs.map((c, i) => (
                                    <tr key={i} className="align-top" data-testid="conv-row">
                                        <td className="w-[200px] py-1 pr-2"><UnitSelect units={units.filter((u) => u.id !== it.unitId)} value={c.unitId} onChange={(v) => setConv(i, { unitId: v })} onAdd={addUnit} />{errs[`conv${i}`] && <span className="text-wb-12 text-wb-status-rejected-text">{errs[`conv${i}`]}</span>}</td>
                                        <td className="w-[130px] py-1 pr-2"><input type="number" min={0} step="any" className={cn(inputCls(), "text-right")} value={c.rate || ""} onChange={(e) => setConv(i, { rate: Number(e.target.value) })} data-testid="conv-rate" /></td>
                                        <td className="w-[110px] py-1 pr-2"><select className={inputCls()} value={c.op} onChange={(e) => setConv(i, { op: e.target.value as UnitConv["op"] })}><option value="mul">{t("cat.conv.mul")}</option><option value="div">{t("cat.conv.div")}</option></select></td>
                                        <td className="py-1 pr-2"><input className={inputCls()} value={c.desc} placeholder={convDesc(c)} onChange={(e) => setConv(i, { desc: e.target.value })} /></td>
                                        <td className="w-[32px] py-1"><button type="button" className="cursor-pointer rounded p-1.5 text-wb-ntrl-6 hover:bg-black/5" onClick={() => set({ convs: it.convs.filter((_, k) => k !== i) })} aria-label="remove"><Trash2 className="size-4" /></button></td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                    <Button size="wb-sm" variant="neutral" icon={<Plus />} disabled={!it.unitId} onClick={() => set({ convs: [...it.convs, { unitId: "", rate: 1, op: "mul", desc: "" }] })} data-testid="conv-add">{t("cat.conv.add")}</Button>
                    {!it.unitId && <span className="ml-2 text-wb-12 text-wb-ntrl-6">{t("cat.err.conv_need_main")}</span>}
                </div>
                <details className={sec}>
                    <summary className="cursor-pointer text-wb-13 font-semibold">{t("cat.item.sec_other")}</summary>
                    <div className="mt-2 grid grid-cols-3 gap-3">
                        <Field label={t("cat.item.sct")}><input className={inputCls()} value={it.sctGroup} onChange={(e) => set({ sctGroup: e.target.value })} /></Field>
                    </div>
                </details>
            </div>
        </Modal>
    );
}

function UnitSelect({ units, value, onChange, onAdd, testId }: { units: { id: string; name: string }[]; value: string; onChange: (v: string) => void; onAdd: (name: string) => Promise<string>; testId?: string }) {
    const { t } = useTranslation();
    const [adding, setAdding] = useState(false);
    const [nm, setNm] = useState("");
    const [busy, setBusy] = useState(false);
    const commit = async () => {
        if (!nm.trim() || busy) return;
        setBusy(true);
        const id = await onAdd(nm.trim());
        setBusy(false);
        if (id) { onChange(id); setAdding(false); setNm(""); }
    };
    if (adding)
        return (
            <span className="flex gap-1">
                <input autoFocus className={inputCls()} value={nm} placeholder={t("cat.unit.c.name")} onChange={(e) => setNm(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void commit(); if (e.key === "Escape") setAdding(false); }} data-testid="unit-quick-name" />
                <Button size="wb-sm" variant="primary" disabled={busy || !nm.trim()} onClick={() => void commit()}>{t("cat.save")}</Button>
            </span>
        );
    return (
        <span className="flex gap-1">
            <select className={inputCls()} value={value} onChange={(e) => onChange(e.target.value)} data-testid={testId}>
                <option value="">—</option>
                {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
            <button type="button" className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-md text-brand shadow-wb-outline hover:bg-brand-softer" onClick={() => setAdding(true)} title={t("cat.unit.quick_add")}><Plus className="size-4" /></button>
        </span>
    );
}

function BulkDialog({ taxId, ids, onClose }: { taxId: string; ids: string[]; onClose: () => void }) {
    const { t } = useTranslation();
    const { toast } = useDialog();
    const accs = usePostable(taxId);
    const groups = getGroups(taxId);
    const units = getUnits(taxId).filter((u) => u.active);
    const [p, setP] = useState<BulkPatch>({});
    const [err, setErr] = useState("");
    const [busy, setBusy] = useState(false);
    const apply = async () => {
        setBusy(true);
        await guarded(toast, t("cat.load_failed"), async () => {
            const e = await bulkUpdate(taxId, ids, p);
            if (e.length) return setErr(`${ACC_LABEL[e[0].field as AccKey] ? t(ACC_LABEL[e[0].field as AccKey]) : e[0].field}: ${t(e[0].key, e[0].params)}`);
            toast(t("cat.bulk_done", { n: ids.length }), "success");
            onClose();
        });
        setBusy(false);
    };
    const keep = t("cat.bulk_keep");
    return (
        <Modal open onClose={onClose} width={720} title={t("cat.bulk_t", { n: ids.length })}
            footer={<div className="flex w-full justify-end gap-2"><Button size="md" variant="neutral" onClick={onClose}>{t("common.cancel")}</Button><Button size="md" variant="primary" disabled={!Object.keys(p).length || busy} onClick={() => void apply()} data-testid="bulk-apply">{t("cat.bulk_apply")}</Button></div>}>
            <p className="mb-3 text-wb-13 text-wb-ntrl-6">{t("cat.bulk_hint")}</p>
            <div className="grid grid-cols-3 gap-3" data-testid="bulk-form">
                <Field label={t("cat.item.c.group")}><select className={inputCls()} value={p.group ?? "__"} onChange={(e) => setP((c) => { const n = { ...c }; if (e.target.value === "__") delete n.group; else n.group = e.target.value; return n; })}><option value="__">{keep}</option>{groups.map((g) => <option key={g.code} value={g.code}>{g.code} · {g.name}</option>)}</select></Field>
                <Field label={t("cat.item.c.unit_main")}><select className={inputCls()} value={p.unitId ?? "__"} onChange={(e) => setP((c) => { const n = { ...c }; if (e.target.value === "__") delete n.unitId; else n.unitId = e.target.value; return n; })}><option value="__">{keep}</option>{units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>
                <Field label={t("cat.item.c.vat_full")}><select className={inputCls()} value={p.vatRate ?? "__"} onChange={(e) => setP((c) => { const n = { ...c }; if (e.target.value === "__") delete n.vatRate; else n.vatRate = e.target.value as VatRateCd; return n; })} data-testid="bulk-vat"><option value="__">{keep}</option>{VAT_RATES.map((r) => <option key={r} value={r}>{r === "" ? t("cat.vat.none") : rateLabel(r)}</option>)}</select></Field>
                <Field label={t("cat.item.c.rdc_full")}><select className={inputCls()} value={p.taxRdc ?? "__"} onChange={(e) => setP((c) => { const n = { ...c }; if (e.target.value === "__") delete n.taxRdc; else n.taxRdc = e.target.value as Item["taxRdc"]; return n; })}><option value="__">{keep}</option>{(["unknown", "yes", "no"] as const).map((r) => <option key={r} value={r}>{t(`cat.rdc.${r}`)}</option>)}</select></Field>
                {ACC_KEYS.map((k) => (
                    <Field key={k} label={t(ACC_LABEL[k])}>
                        <span className="flex items-center gap-1">
                            <AccountPicker value={p[k] ?? ""} onChange={(v) => setP((c) => ({ ...c, [k]: v }))} accounts={accs} width={180} />
                            {p[k] !== undefined && <button type="button" className="cursor-pointer text-wb-12 text-brand" onClick={() => setP((c) => { const n = { ...c }; delete n[k]; return n; })}>×</button>}
                        </span>
                    </Field>
                ))}
            </div>
            {err && <p className="mt-2 text-wb-13 text-wb-status-rejected-text">{err}</p>}
        </Modal>
    );
}

function ImportDialog({ taxId, onClose }: { taxId: string; onClose: () => void }) {
    const { t } = useTranslation();
    const { toast } = useDialog();
    const file = useRef<HTMLInputElement>(null);
    const [rows, setRows] = useState<Record<string, unknown>[] | null>(null);
    const [name, setName] = useState("");
    const [onDup, setOnDup] = useState<"skip" | "update">("skip");
    const preview: ImportResult[] = useMemo(() => (rows ? parseImport(taxId, rows, onDup) : []), [rows, onDup, taxId]);
    /** Outcome of "Nhập": rows the server refused replace their preview row (status Lỗi + reason). */
    const [applied, setApplied] = useState<ImportApplied | null>(null);
    const res: ImportResult[] = useMemo(() => {
        if (!applied?.failed.length) return preview;
        const byRow = new Map(applied.failed.map((f) => [f.row, f]));
        return preview.map((r) => byRow.get(r.row) ?? r);
    }, [preview, applied]);
    const read = async (f: File) => {
        setApplied(null);
        const wb = readXlsxQuiet(await f.arrayBuffer());
        const ws = wb.Sheets[wb.SheetNames[0]];
        // tìm dòng tiêu đề (dòng có ô "Mã" và "Tên")
        const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: "" });
        const hi = aoa.findIndex((r) => r.some((c) => /^mã/i.test(String(c).trim())) && r.some((c) => /^tên/i.test(String(c).trim())));
        const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { range: Math.max(0, hi), defval: "" });
        setRows(json);
        setName(f.name);
    };
    const cnt = (s: ImportResult["status"]) => res.filter((r) => r.status === s).length;
    const [busy, setBusy] = useState(false);
    const go = async () => {
        setBusy(true);
        await guarded(toast, t("cat.load_failed"), async () => {
            const r = await applyImport(taxId, res);
            if (!r.failed.length) {
                toast(t("cat.import_done", { n: r.saved }), "success");
                onClose();
                return;
            }
            setApplied(r);
            toast(t("cat.import_partial", { n: r.saved, f: r.failed.length }), "error");
        });
        setBusy(false);
    };
    const tpl = () => void guarded(toast, t("cat.load_failed"), () => downloadItems(taxId, [], true));
    return (
        <Modal open onClose={onClose} width="min(900px, 96vw)" title={t("cat.import")}
            footer={<div className="flex w-full justify-end gap-2"><Button size="md" variant="neutral" onClick={onClose}>{t("common.cancel")}</Button><Button size="md" variant="primary" disabled={(!cnt("new") && !cnt("update")) || busy || !!applied} onClick={() => void go()} data-testid="import-apply">{t("cat.import_apply", { n: cnt("new") + cnt("update") })}</Button></div>}>
            <div className="flex flex-col gap-3" data-testid="import-dialog">
                <p className="text-wb-13 text-wb-ntrl-7">{t("cat.import_hint")}</p>
                <div className="flex flex-wrap items-center gap-3">
                    <input ref={file} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => e.target.files?.[0] && void read(e.target.files[0])} data-testid="import-file" />
                    <Button size="md" variant="brand" icon={<FileUp />} onClick={() => file.current?.click()}>{t("cat.import_pick")}</Button>
                    <Button size="md" variant="subtle" icon={<Download />} onClick={tpl}>{t("cat.template")}</Button>
                    {name && <span className="text-wb-13">{name}</span>}
                    <span className="ml-auto flex items-center gap-2 text-wb-13">{t("cat.import_dup")}
                        <select className={cn(inputCls(), "w-[150px]")} value={onDup} onChange={(e) => { setApplied(null); setOnDup(e.target.value as "skip" | "update"); }}><option value="skip">{t("cat.import_skip")}</option><option value="update">{t("cat.import_update")}</option></select>
                    </span>
                </div>
                {rows && (
                    <>
                        {applied ? (
                            <p className="text-wb-13 font-semibold text-wb-status-rejected-text" data-testid="import-partial">{t("cat.import_partial", { n: applied.saved, f: applied.failed.length })}</p>
                        ) : (
                            <p className="text-wb-13">{t("cat.import_sum", { a: cnt("new"), b: cnt("update"), c: cnt("skip"), d: cnt("error") })}</p>
                        )}
                        <div className="custom-scrollbar max-h-[45vh] overflow-auto rounded-md ring-1 ring-wb-table-border">
                            <table className="w-full text-wb-12" data-testid="import-preview">
                                <thead className="sticky top-0 bg-wb-bg-sidebar"><tr className="text-left"><th className="px-2 py-1.5">#</th><th className="px-2">{t("cat.item.c.code")}</th><th className="px-2">{t("cat.item.c.name")}</th><th className="px-2">{t("cat.import_result")}</th><th className="px-2">{t("cat.import_note")}</th></tr></thead>
                                <tbody>
                                    {res.map((r) => (
                                        <tr key={r.row} className="border-t border-wb-table-border">
                                            <td className="px-2 py-1 text-wb-ntrl-5">{r.row}</td><td className="px-2 font-mono">{r.code}</td><td className="px-2">{r.name}</td>
                                            <td className={cn("px-2 font-semibold", r.status === "error" ? "text-wb-status-rejected-text" : r.status === "skip" ? "text-wb-ntrl-5" : "text-wb-status-approved-text")}>{t(`cat.imp.${r.status}`)}</td>
                                            <td className="px-2 text-wb-ntrl-6">{r.msg?.replace(/cat\.err\.[a-z_]+|jn\.acc_[a-z]+/g, (k) => t(k))}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </>
                )}
            </div>
        </Modal>
    );
}

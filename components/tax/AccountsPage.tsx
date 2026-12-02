"use client";

import { ChevronDown, ChevronRight, Columns3, Copy, Download, FileUp, ListTree, Pause, Pencil, Play, Plus, RotateCcw, Trash2, Upload } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";

import { guarded, LedgerGate, MenuItem } from "@/components/catalog/shared";
import { useDialog } from "@/components/shared/dialog";
import { LabeledCheckbox as Checkbox } from "@/components/shared/LabeledCheckbox";
import { Modal } from "@/components/shared/Modal";
import PageHeader from "@/components/shared/PageHeader";
import PageLayout from "@/components/shared/PageLayout";
import Pagination from "@/components/shared/Pagination";
import { Popover } from "@/components/shared/Popover";
import SearchInput from "@/components/shared/SearchInput";
import { Select } from "@/components/shared/Select";
import { Button } from "@/components/ui/button";
import {
    deleteAccount,
    downloadAccounts,
    getChart,
    importAccounts,
    isCustomized,
    resetChart,
    saveAccount,
    setActive,
    useLedger,
    validate,
    type ImportRow,
    type LedgerAccount,
    type Nature,
    type TrackObject,
} from "@/lib/api/weinvoice/ledger";
import { useStore } from "@/lib/api/weinvoice/store";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { readXlsxQuiet } from "@/lib/xlsxReader";

type Col = "nature" | "nameEn" | "nameKo" | "fx" | "track" | "desc" | "status";
const ALL_COLS: Col[] = ["nature", "nameEn", "nameKo", "fx", "track", "desc", "status"];
const DEFAULT_COLS: Col[] = ["nature", "nameEn", "nameKo", "desc", "status"];
const NATURE_FROM_VI: Record<string, Nature> = { "dư nợ": "D", "dư có": "C", "lưỡng tính": "B", "không có số dư": "N" };
const EMPTY: LedgerAccount = { no: "", name: "", nature: "D", active: true, track: "", trackBank: false, fx: false };

/**
 * Hệ thống tài khoản (UI Spec v1.2 §3.16) — cây TK cha–con theo TT99, tính chất, theo dõi chi tiết, tên EN/KO; mỗi MST
 * một bộ, tạo từ chuẩn TT99 lần đầu mở. Dữ liệu ở máy chủ (`lib/api/weinvoice/ledger.ts`).
 * Record: docs/features/weinvoice/weinvoice-ledger-catalog-v1-2-2026-12-02.md.
 */
export default function AccountsPage() {
    const taxId = useStore((s) => s.activeTaxId);
    const { ready, error, version } = useLedger(taxId);
    const { t } = useTranslation();
    return (
        <PageLayout>
            <PageHeader title={<span className="flex items-center gap-2"><ListTree className="size-5 text-wb-ntrl-7" />{t("acc.title")}</span>} subtitle={t("acc.subtitle", { mst: taxId })} />
            <LedgerGate taxId={taxId} ready={ready} error={error}>
                <AccountsBody taxId={taxId} version={version} />
            </LedgerGate>
        </PageLayout>
    );
}

function AccountsBody({ taxId, version }: { taxId: string; version: number }) {
    const { t } = useTranslation();
    const { toast, confirm } = useDialog();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const list = useMemo(() => getChart(taxId), [taxId, version]);
    const custom = isCustomized(taxId);

    const [q, setQ] = useState("");
    const [status, setStatus] = useState<"all" | "active" | "inactive">("all");
    const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
    const [cols, setCols] = useState<Col[]>(DEFAULT_COLS);
    const [page, setPage] = useState(1);
    const [size, setSize] = useState(100);
    const [form, setForm] = useState<{ acc: LedgerAccount; original?: string } | null>(null);
    const [importOpen, setImportOpen] = useState(false);

    const depth = useMemo(() => {
        const m = new Map<string, number>();
        const byNo = new Map(list.map((a) => [a.no, a]));
        const d = (a: LedgerAccount): number => (m.has(a.no) ? m.get(a.no)! : (m.set(a.no, a.parent && byNo.get(a.parent) ? d(byNo.get(a.parent)!) + 1 : 0), m.get(a.no)!));
        list.forEach(d);
        return m;
    }, [list]);
    const parents = useMemo(() => new Set(list.filter((a) => a.parent).map((a) => a.parent!)), [list]);

    const visible = useMemo(() => {
        const kw = q.trim().toLowerCase();
        const byStatus = list.filter((a) => status === "all" || (status === "active" ? a.active : !a.active));
        if (kw) return byStatus.filter((a) => a.no.includes(kw) || a.name.toLowerCase().includes(kw) || (a.nameEn ?? "").toLowerCase().includes(kw) || (a.nameKo ?? "").includes(kw));
        // hide descendants of collapsed accounts
        return byStatus.filter((a) => ![...collapsed].some((c) => a.no !== c && a.no.startsWith(c) && isAncestor(list, c, a)));
    }, [list, q, status, collapsed]);
    const pageRows = visible.slice((page - 1) * size, page * size);

    const allCollapsed = collapsed.size > 0;
    const toggleAll = () => setCollapsed(allCollapsed ? new Set() : new Set(list.filter((a) => !a.parent && parents.has(a.no)).map((a) => a.no)));
    const toggle = (no: string) => setCollapsed((c) => { const n = new Set(c); if (n.has(no)) n.delete(no); else n.add(no); return n; });

    const doDelete = async (a: LedgerAccount) => {
        if (!(await confirm({ title: t("acc.delete_q", { no: a.no }), message: a.name, danger: true, confirmLabel: t("common.delete") }))) return;
        await guarded(toast, t("cat.load_failed"), async () => {
            const err = await deleteAccount(taxId, a.no);
            if (err) toast(t(`acc.err.${err.err}`, { u: err.u }), "error");
            else toast(t("acc.deleted", { no: a.no }));
        });
    };
    const doToggleActive = (a: LedgerAccount) =>
        guarded(toast, t("cat.load_failed"), async () => {
            await setActive(taxId, a.no, !a.active);
            toast(t(a.active ? "acc.stopped" : "acc.resumed", { no: a.no }));
        });
    const doReset = async () => {
        if (!(await confirm({ title: t("acc.reset_q"), message: t("acc.reset_msg"), danger: true, confirmLabel: t("acc.reset") }))) return;
        await guarded(toast, t("cat.load_failed"), async () => {
            await resetChart(taxId);
            toast(t("acc.reset_done"));
        });
    };

    /** The list is built by the server (the browser never writes workbooks). */
    const exportXlsx = () =>
        guarded(toast, t("cat.load_failed"), async () => {
            await downloadAccounts(taxId);
            toast(t("acc.exported", { n: list.length }));
        });

    const colLabel = (c: Col) => t(`acc.col.${c}`);
    return (
        <>
            <div className="flex flex-wrap items-center gap-2">
                <span className={cn("rounded-full px-2.5 py-1 text-wb-12 font-semibold ring-1", custom ? "bg-wb-warn-bg text-wb-warn-text ring-wb-warn-border" : "bg-brand-softer text-brand ring-brand/20")} data-testid="acc-badge">
                    {custom ? t("acc.badge_custom") : t("acc.badge_std")}
                </span>
                <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder={t("acc.search")} />
                <Select value={status} width={170} options={(["all", "active", "inactive"] as const).map((v) => ({ value: v, label: t(`acc.st.${v}`) }))} onChange={(v) => { setStatus(v); setPage(1); }} />
                <div className="ml-auto flex flex-wrap items-center gap-2">
                    <Button variant="neutral" icon={<ListTree />} onClick={toggleAll} disabled={!!q}>{allCollapsed ? t("acc.expand") : t("acc.collapse")}</Button>
                    <Popover
                        align="right"
                        width={240}
                        trigger={({ toggle: tg }) => <Button variant="neutral" icon={<Columns3 />} onClick={tg}>{t("acc.columns")}</Button>}
                    >
                        <div className="flex flex-col gap-2 p-3">
                            <p className="text-wb-12 font-semibold text-wb-ntrl-6">{t("acc.columns_hint")}</p>
                            <Checkbox checked disabled onChange={() => undefined} label={t("acc.col.no")} />
                            <Checkbox checked disabled onChange={() => undefined} label={t("acc.col.name")} />
                            {ALL_COLS.map((c) => (
                                <Checkbox key={c} checked={cols.includes(c)} onChange={(on) => setCols((cur) => ALL_COLS.filter((x) => (x === c ? on : cur.includes(x))))} label={colLabel(c)} />
                            ))}
                            <button type="button" className="mt-1 cursor-pointer self-start text-wb-12 text-brand hover:underline" onClick={() => setCols(DEFAULT_COLS)}>{t("acc.columns_reset")}</button>
                        </div>
                    </Popover>
                    <Button variant="brand" icon={<Download />} onClick={() => void exportXlsx()}>{t("acc.export")}</Button>
                    <div className="flex">
                        <Button variant="primary" icon={<Plus />} className="rounded-r-none" onClick={() => setForm({ acc: { ...EMPTY } })}>{t("acc.add")}</Button>
                        <Popover
                            align="right"
                            width={250}
                            trigger={({ toggle: tg }) => <Button variant="primary" className="rounded-l-none border-l border-white/30 px-2" onClick={tg} aria-label={t("acc.more")}><ChevronDown /></Button>}
                        >
                            {(close) => (
                                <div className="py-1">
                                    <MenuItem icon={<FileUp />} label={t("acc.import")} onClick={() => { close(); setImportOpen(true); }} />
                                    <MenuItem icon={<RotateCcw />} label={t("acc.reset")} onClick={() => { close(); void doReset(); }} disabled={!custom} />
                                </div>
                            )}
                        </Popover>
                    </div>
                </div>
            </div>

            <div className="flex min-h-[360px] flex-1 flex-col overflow-hidden rounded-lg bg-white shadow-wb-card">
                <div className="custom-scrollbar min-h-0 flex-1 overflow-auto">
                    <table className="w-full min-w-[980px] border-collapse text-wb-13" data-testid="acc-table">
                        <thead className="sticky top-0 z-10">
                            <tr className="h-[var(--h-wb-table-head)] border-b border-wb-table-border bg-wb-bg-sidebar text-left font-semibold text-wb-ntrl-8">
                                <th className="w-[150px] px-3">{t("acc.col.no")}</th>
                                <th className="px-3">{t("acc.col.name")}</th>
                                {cols.map((c) => <th key={c} className={cn("px-3", c === "nature" && "w-[110px]", c === "status" && "w-[130px]", c === "fx" && "w-[90px]", c === "nameKo" && "w-[210px]")}>{colLabel(c)}</th>)}
                                <th className="sticky right-0 w-[130px] bg-wb-bg-sidebar px-3 text-center">{t("acc.col.actions")}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {pageRows.map((a) => {
                                const isParent = parents.has(a.no);
                                const lvl = q ? 0 : depth.get(a.no) ?? 0;
                                return (
                                    <tr key={a.no} className={cn("h-[40px] border-b border-wb-table-border hover:bg-black/[0.02]", !a.active && "text-wb-ntrl-5")} onDoubleClick={() => setForm({ acc: { ...a }, original: a.no })}>
                                        <td className="px-3">
                                            <span className="flex items-center gap-1" style={{ paddingLeft: lvl * 16 }}>
                                                {isParent && !q ? (
                                                    <button type="button" className="cursor-pointer rounded p-0.5 text-wb-ntrl-6 hover:bg-black/5" onClick={() => toggle(a.no)} aria-label="toggle">
                                                        {collapsed.has(a.no) ? <ChevronRight className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                                                    </button>
                                                ) : (
                                                    <span className="w-[18px]" />
                                                )}
                                                <span className={cn("font-mono", isParent && "font-bold")}>{a.no}</span>
                                            </span>
                                        </td>
                                        <td className={cn("px-3", isParent && "font-semibold")}>
                                            {a.name}
                                            {!a.std && <span className="ml-2 rounded bg-brand-softer px-1.5 py-0.5 text-wb-11 font-medium text-brand">{t("acc.user_made")}</span>}
                                        </td>
                                        {cols.map((c) => (
                                            <td key={c} className="px-3 text-wb-ntrl-7">
                                                {c === "nature" && NATURE_LABEL(t, a.nature)}
                                                {c === "nameEn" && <span className="line-clamp-1">{a.nameEn}</span>}
                                                {c === "nameKo" && <span className="line-clamp-1 [word-break:keep-all]" title={a.nameKo}>{a.nameKo}</span>}
                                                {c === "fx" && (a.fx ? "✓" : "")}
                                                {c === "track" && [a.track ? t(`acc.track.${a.track}`) : "", a.trackBank ? t("acc.track_bank") : ""].filter(Boolean).join(", ")}
                                                {c === "desc" && a.desc}
                                                {c === "status" && <span className={cn("font-medium", a.active ? "text-wb-status-approved-text" : "text-wb-ntrl-5")}>{a.active ? t("acc.st.active") : t("acc.st.inactive")}</span>}
                                            </td>
                                        ))}
                                        <td className="sticky right-0 bg-white px-3">
                                            <div className="flex items-center justify-center gap-0.5">
                                                <button type="button" className="cursor-pointer rounded px-1.5 py-1 text-wb-13 font-medium text-brand hover:bg-brand-softer" onClick={() => setForm({ acc: { ...a }, original: a.no })}>{t("acc.edit")}</button>
                                                <Popover
                                                    align="right"
                                                    width={210}
                                                    trigger={({ toggle: tg }) => <button type="button" className="cursor-pointer rounded p-1 text-wb-ntrl-6 hover:bg-black/5" onClick={tg} aria-label={t("acc.more")}><ChevronDown className="size-4" /></button>}
                                                >
                                                    {(close) => (
                                                        <div className="py-1">
                                                            <MenuItem icon={<Pencil />} label={t("acc.edit")} onClick={() => { close(); setForm({ acc: { ...a }, original: a.no }); }} />
                                                            <MenuItem icon={<Copy />} label={t("acc.duplicate")} onClick={() => { close(); setForm({ acc: { ...a, no: a.parent ?? a.no, std: false } }); }} />
                                                            <MenuItem icon={a.active ? <Pause /> : <Play />} label={a.active ? t("acc.stop") : t("acc.resume")} onClick={() => { close(); void doToggleActive(a); }} />
                                                            <MenuItem icon={<Trash2 />} label={t("common.delete")} danger onClick={() => { close(); void doDelete(a); }} />
                                                        </div>
                                                    )}
                                                </Popover>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                            {pageRows.length === 0 && <tr><td colSpan={cols.length + 3} className="px-3 py-10 text-center text-wb-ntrl-6">{t("acc.empty")}</td></tr>}
                        </tbody>
                    </table>
                </div>
                <div className="flex items-center gap-3 border-t border-wb-table-border px-4 py-2 text-wb-13">
                    <span className="font-semibold">{t("acc.total", { n: list.length })}</span>
                    {visible.length !== list.length && <span className="text-wb-ntrl-6">· {t("acc.showing", { n: visible.length })}</span>}
                </div>
            </div>
            <Pagination
                page={page}
                pageCount={Math.max(1, Math.ceil(visible.length / size))}
                pageSize={size}
                totalLabel={t("common.showing", { from: visible.length ? (page - 1) * size + 1 : 0, to: Math.min(page * size, visible.length), total: visible.length })}
                onPageChange={setPage}
                onPageSizeChange={(n) => { setSize(n); setPage(1); }}
            />

            {form && <AccountForm taxId={taxId} list={list} init={form.acc} original={form.original} onClose={() => setForm(null)} onSaved={(again) => (again ? setForm({ acc: { ...EMPTY, parent: form.acc.parent, nature: form.acc.nature, no: form.acc.parent ?? "" } }) : setForm(null))} />}
            {importOpen && <ImportDialog taxId={taxId} onClose={() => setImportOpen(false)} />}
        </>
    );
}

function isAncestor(list: LedgerAccount[], anc: string, a: LedgerAccount): boolean {
    let p = a.parent;
    const byNo = new Map(list.map((x) => [x.no, x]));
    while (p) {
        if (p === anc) return true;
        p = byNo.get(p)?.parent;
    }
    return false;
}

function NATURE_LABEL(t: (k: string) => string, n: Nature) {
    return t(`acc.nature.${n}`);
}

/* ------------------------------------------------------------------ form */

function AccountForm({ taxId, list, init, original, onClose, onSaved }: { taxId: string; list: LedgerAccount[]; init: LedgerAccount; original?: string; onClose: () => void; onSaved: (again: boolean) => void }) {
    const { t } = useTranslation();
    const { toast } = useDialog();
    const [a, setA] = useState<LedgerAccount>(init);
    const [err, setErr] = useState<string | null>(null);
    const set = <K extends keyof LedgerAccount>(k: K, v: LedgerAccount[K]) => setA((x) => ({ ...x, [k]: v }));
    const [busy, setBusy] = useState(false);
    const input = "h-9 w-full rounded-md bg-white px-2.5 text-wb-13 shadow-wb-outline outline-none focus:shadow-wb-focus";
    const childCount = original ? list.filter((x) => x.parent === original).length : 0;

    const submit = async (again: boolean) => {
        const e = validate(list, a, original);
        if (e) return setErr(t(`acc.err.${e}`));
        setBusy(true);
        try {
            const se = await saveAccount(taxId, a, original);
            if (se) return setErr(t(`acc.err.${se}`));
            toast(t(original ? "acc.updated" : "acc.created", { no: a.no }));
            onSaved(again);
        } catch (x) {
            setErr(x instanceof Error ? x.message : t("cat.load_failed"));
        } finally {
            setBusy(false);
        }
    };

    return (
        <Modal
            open
            onClose={onClose}
            width={720}
            title={original ? t("acc.form_edit") : t("acc.form_add")}
            footer={
                <>
                    <Button variant="neutral" onClick={onClose}>{t("common.cancel")}</Button>
                    <Button variant="brand" disabled={busy} onClick={() => void submit(false)} data-testid="acc-save">{t("acc.save")}</Button>
                    <Button variant="primary" disabled={busy} onClick={() => void submit(true)}>{t("acc.save_add")}</Button>
                </>
            }
        >
            <div className="flex flex-col gap-4 text-wb-13" data-testid="acc-form">
                <div className="grid grid-cols-[180px_1fr] gap-3">
                    <label className="flex flex-col gap-1">
                        <span className="font-medium">{t("acc.col.no")} <b className="text-wb-red-07">*</b></span>
                        <input className={cn(input, "font-mono font-semibold")} value={a.no} onChange={(e) => { set("no", e.target.value.replace(/\D/g, "")); setErr(null); }} autoFocus />
                    </label>
                    <label className="flex flex-col gap-1">
                        <span className="font-medium">{t("acc.col.name")} <b className="text-wb-red-07">*</b></span>
                        <input className={input} value={a.name} onChange={(e) => { set("name", e.target.value); setErr(null); }} />
                    </label>
                    <label className="flex flex-col gap-1">
                        <span className="font-medium">{t("acc.parent")}</span>
                        <input list="acc-parents" className={cn(input, "font-mono")} value={a.parent ?? ""} placeholder="—" onChange={(e) => {
                            const p = e.target.value.replace(/\D/g, "");
                            const pa = list.find((x) => x.no === p);
                            setA((x) => ({ ...x, parent: p || undefined, nature: pa && !original ? pa.nature : x.nature, no: !original && pa && (!x.no || x.no.length <= p.length) ? p : x.no }));
                            setErr(null);
                        }} />
                        <datalist id="acc-parents">{list.filter((x) => x.no !== original).map((x) => <option key={x.no} value={x.no}>{x.name}</option>)}</datalist>
                        {a.parent && <span className="text-wb-11 text-wb-ntrl-6">{list.find((x) => x.no === a.parent)?.name ?? t("acc.err.parent_missing")}</span>}
                    </label>
                    <label className="flex flex-col gap-1">
                        <span className="font-medium">{t("acc.col.nature")} <b className="text-wb-red-07">*</b></span>
                        <select className={cn(input, "w-[220px]")} value={a.nature} onChange={(e) => set("nature", e.target.value as Nature)}>
                            {(["D", "C", "B", "N"] as Nature[]).map((n) => <option key={n} value={n}>{t(`acc.nature.${n}`)}</option>)}
                        </select>
                    </label>
                </div>
                <label className="flex flex-col gap-1">
                    <span className="font-medium">{t("acc.col.desc")}</span>
                    <textarea className={cn(input, "h-16 py-2")} value={a.desc ?? ""} onChange={(e) => set("desc", e.target.value)} />
                </label>
                <Checkbox checked={!!a.fx} onChange={(v) => set("fx", v)} label={t("acc.fx")} />

                <section className="rounded-md bg-wb-bg-sidebar/70 p-3">
                    <p className="mb-2 font-semibold">{t("acc.track_title")}</p>
                    <div className="grid grid-cols-2 gap-x-6 gap-y-2">
                        <div className="flex items-center gap-2">
                            <Checkbox checked={!!a.track} onChange={(v) => set("track", v ? "supplier" : "")} label={t("acc.track_object")} />
                            <select disabled={!a.track} className={cn(input, "h-8 w-[150px]")} value={a.track || "supplier"} onChange={(e) => set("track", e.target.value as TrackObject)}>
                                {(["customer", "supplier", "employee", "any"] as const).map((o) => <option key={o} value={o}>{t(`acc.track.${o}`)}</option>)}
                            </select>
                        </div>
                        <Checkbox checked={!!a.trackBank} onChange={(v) => set("trackBank", v)} label={t("acc.track_bank")} />
                        {(["contract_sale", "contract_buy", "project", "cost_item", "dept", "stat"] as const).map((k) => (
                            <span key={k} className="flex items-center gap-2 text-wb-ntrl-5" title={t("acc.later")}>
                                <span className="size-4 rounded-[4px] border border-wb-ntrl-4 bg-white" />
                                {t(`acc.track_more.${k}`)} <span className="text-wb-11">({t("acc.later")})</span>
                            </span>
                        ))}
                    </div>
                </section>

                <section>
                    <p className="mb-2 font-semibold">{t("acc.lang_title")}</p>
                    <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1">
                            <span>{t("acc.col.nameEn")}</span>
                            <input className={input} value={a.nameEn ?? ""} onChange={(e) => set("nameEn", e.target.value)} />
                        </label>
                        <label className="flex flex-col gap-1">
                            <span>{t("acc.col.nameKo")}</span>
                            <input className={input} value={a.nameKo ?? ""} onChange={(e) => set("nameKo", e.target.value)} />
                        </label>
                    </div>
                </section>

                {original && childCount > 0 && <p className="text-wb-12 text-wb-ntrl-6">{t("acc.has_children_note", { n: childCount })}</p>}
                {err && <p className="rounded-md bg-wb-status-rejected-bg px-3 py-2 text-wb-12 font-medium text-wb-status-rejected-text">{err}</p>}
            </div>
        </Modal>
    );
}

/* ---------------------------------------------------------------- import */

function ImportDialog({ taxId, onClose }: { taxId: string; onClose: () => void }) {
    const { t } = useTranslation();
    const { toast } = useDialog();
    const ref = useRef<HTMLInputElement>(null);
    const [rows, setRows] = useState<ImportRow[] | null>(null);
    const [fileName, setFileName] = useState("");
    const [mode, setMode] = useState<"add" | "update">("add");
    const [err, setErr] = useState("");
    const existing = useMemo(() => new Set(getChart(taxId).map((a) => a.no)), [taxId]);

    const read = async (f: File) => {
        setErr("");
        setFileName(f.name);
        try {
            const wb = readXlsxQuiet(await f.arrayBuffer());
            const ws = wb.Sheets[wb.SheetNames[0]];
            const aoa = XLSX.utils.sheet_to_json<(string | number | null)[]>(ws, { header: 1, defval: null });
            const hi = aoa.findIndex((r) => r.some((c) => String(c ?? "").trim().toLowerCase() === "số tài khoản"));
            if (hi < 0) return setErr(t("acc.imp_no_header"));
            const h = aoa[hi].map((c) => String(c ?? "").trim().toLowerCase());
            const col = (...names: string[]) => h.findIndex((x) => names.includes(x));
            const c = { no: col("số tài khoản"), name: col("tên tài khoản"), nature: col("tính chất"), en: col("tên tiếng anh"), ko: col("tên tiếng hàn"), desc: col("diễn giải"), st: col("trạng thái"), parent: col("tài khoản tổng hợp", "tk tổng hợp") };
            const out: ImportRow[] = [];
            for (const r of aoa.slice(hi + 1)) {
                const no = String(r[c.no] ?? "").trim();
                if (!no) continue;
                const v = (i: number) => (i >= 0 ? String(r[i] ?? "").trim() : "");
                out.push({ no, name: v(c.name), nature: NATURE_FROM_VI[v(c.nature).toLowerCase()], nameEn: v(c.en) || undefined, nameKo: v(c.ko) || undefined, desc: v(c.desc) || undefined, active: c.st >= 0 ? !/ngừng/i.test(v(c.st)) : true, parent: v(c.parent) || undefined });
            }
            if (!out.length) return setErr(t("acc.imp_empty"));
            setRows(out);
        } catch {
            setErr(t("acc.imp_bad_file"));
        }
    };

    const template = () => guarded(toast, t("cat.load_failed"), () => downloadAccounts(taxId, true));

    const [busy, setBusy] = useState(false);
    const run = async () => {
        if (!rows) return;
        setBusy(true);
        await guarded(toast, t("cat.load_failed"), async () => {
            const r = await importAccounts(taxId, rows, mode);
            toast(t("acc.imp_done", { a: r.added, u: r.updated, s: r.skipped, e: r.errors.length }));
            onClose();
        });
        setBusy(false);
    };
    const newCount = rows?.filter((r) => !existing.has(r.no)).length ?? 0;

    return (
        <Modal
            open
            onClose={onClose}
            width={640}
            title={t("acc.import_title")}
            footer={
                <>
                    <Button variant="neutral" onClick={onClose}>{t("common.cancel")}</Button>
                    <Button variant="primary" icon={<Upload />} disabled={!rows || busy} onClick={() => void run()}>{t("acc.imp_run")}</Button>
                </>
            }
        >
            <div className="flex flex-col gap-3 text-wb-13" data-testid="acc-import">
                <button type="button" onClick={() => ref.current?.click()} className="flex cursor-pointer flex-col items-center gap-1 rounded-lg border-2 border-dashed border-wb-border-sidebar px-4 py-6 hover:bg-wb-bg-sidebar">
                    <FileUp className="size-6 text-wb-ntrl-6" />
                    <span className="font-semibold text-brand">{fileName || t("acc.imp_choose")}</span>
                    <span className="text-wb-12 text-wb-ntrl-6">{t("acc.imp_hint")}</span>
                </button>
                <input ref={ref} type="file" accept=".xlsx,.xls" className="hidden" onChange={(e) => e.target.files?.[0] && read(e.target.files[0])} />
                <button type="button" onClick={() => void template()} className="flex cursor-pointer items-center justify-between rounded-md bg-wb-bg-sidebar px-3 py-2 text-left">
                    <span><b className="text-brand">{t("acc.imp_template")}</b><span className="block text-wb-12 text-wb-ntrl-6">{t("acc.imp_template_hint")}</span></span>
                    <Download className="size-4 text-wb-ntrl-6" />
                </button>
                <div className="flex flex-col gap-1.5">
                    <p className="font-semibold">{t("acc.imp_mode")}</p>
                    {(["add", "update"] as const).map((m) => (
                        <label key={m} className="flex cursor-pointer items-start gap-2">
                            <input type="radio" checked={mode === m} onChange={() => setMode(m)} className="mt-1" />
                            <span><b>{t(`acc.imp_${m}`)}</b><span className="block text-wb-12 text-wb-ntrl-6">{t(`acc.imp_${m}_hint`)}</span></span>
                        </label>
                    ))}
                </div>
                {rows && <p className="rounded-md bg-brand-softer px-3 py-2 text-wb-13">{t("acc.imp_preview", { n: rows.length, a: newCount, u: rows.length - newCount })}</p>}
                {err && <p className="rounded-md bg-wb-status-rejected-bg px-3 py-2 text-wb-12 font-medium text-wb-status-rejected-text">{err}</p>}
            </div>
        </Modal>
    );
}

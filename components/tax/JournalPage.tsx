"use client";
/*
 * Tự động hạch toán (UI Spec v1.2 §3.9, §3.13–3.15) — record docs/features/weinvoice/weinvoice-auto-journal-v1-2-2026-12-02.md.
 * Layout follows the v1.2 prototype (`components/tax/JournalPage.tsx`); the vouchers, rules, VAT reconciliation and the
 * listing / import files come from the server (`lib/api/weinvoice/journal.ts`). The company's chart of accounts
 * (`ledger.ts`) decides which accounts are postable — there is no regime selector.
 */
import { AlertTriangle, BookOpen, Eye, EyeOff, CheckSquare, ChevronDown, Copy, Download, FileSpreadsheet, Info, Lock, Pencil, Plus, RefreshCw, RotateCcw, SlidersHorizontal, Square, Trash2, Unlock, Zap } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { guarded } from "@/components/catalog/shared";
import { useDialog } from "@/components/shared/dialog";
import { EmptyState } from "@/components/shared/EmptyState";
import { LabeledCheckbox as Checkbox } from "@/components/shared/LabeledCheckbox";
import { Modal } from "@/components/shared/Modal";
import PageLayout from "@/components/shared/PageLayout";
import Pagination from "@/components/shared/Pagination";
import SearchInput from "@/components/shared/SearchInput";
import { Select } from "@/components/shared/Select";
import StatusPill, { type StatusPillVariant } from "@/components/shared/StatusPill";
import { AccountPicker } from "@/components/tax/AccountPicker";
import { ApplyFromModal, DefaultsBlock } from "@/components/tax/DefaultsBlock";
import { PartnerPicker } from "@/components/tax/PartnerPicker";
import { Button } from "@/components/ui/button";
import { periodRange, type PeriodKind } from "@/lib/api/weinvoice/checks";
import {
    addDays,
    bulkSetAccount,
    duplicateRule,
    editVoucher,
    exportJournal,
    fold,
    moveRule,
    periodsOverlap,
    RATE_KEYS,
    ratePct,
    removeRule,
    removeVoucher,
    reprocess,
    retryJournal,
    ruleInsertAt,
    ruleMatches,
    saveRule,
    setLineClass,
    setRuleEnabled,
    setVatSrc,
    setVoucherRate,
    setVoucherStatus,
    unlockVoucher,
    useJournal,
    validityOf,
    type BulkSide,
    type CaseKey,
    type ImportFmt,
    type JournalEntry,
    type JournalRule,
    type LineCls,
    type LineKindCond,
    type Period,
    type ReprocessMode,
    type RuleDraft,
    type ValidityFilter,
    type VatCheck,
    type VatSrc,
    type VatStatus,
    type VoucherMeta,
} from "@/lib/api/weinvoice/journal";
import { findAccount, getChart, getDefaults, hasChildren, postable, retryLedger, useLedger, type PostingDefaults } from "@/lib/api/weinvoice/ledger";
import { useStore } from "@/lib/api/weinvoice/store";
import { fmtDate, fmtInvoiceAmount, fmtMoney, fmtPrice, fmtQty, fmtRate } from "@/lib/weinvoice/format";
import { useTranslation } from "@/lib/i18n";
import type { Direction, InvoiceStatus } from "@/lib/weinvoice/types";
import { cn, storage } from "@/lib/utils";

/** Browser key for the Dashboard (KPI strip) toggle — UI Spec v1.4 §3.26. */
const JN_KPI_KEY = "weinvoice.jn.kpi";

type T = (k: string, p?: Record<string, string | number>) => string;
const fmtFcy = (v: number, cur: string) => fmtInvoiceAmount(v, cur);
const accName = (taxId: string, a: string) => findAccount(taxId, a)?.name ?? "";

/** Active detail accounts of the company chart — what a journal line may use. */
export function usePostable(taxId: string, version: number) {
    return useMemo(() => {
        const list = getChart(taxId);
        return list.filter((a) => a.active && !hasChildren(list, a.no));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [taxId, version]);
}

function AccChip({ a, tone, taxId }: { a: string; tone: "debit" | "credit"; taxId: string }) {
    return (
        <span className={cn("inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-wb-12 ring-1", tone === "debit" ? "bg-brand-softer text-wb-ntrl-8 ring-brand/15" : "bg-wb-status-approved-bg text-wb-ntrl-8 ring-wb-status-approved-text/15")}>
            <b className={tone === "debit" ? "text-brand" : "text-wb-status-approved-text"}>{a}</b>
            {accName(taxId, a)}
        </span>
    );
}

type StatusF = "all" | "pending" | "approved" | "exported" | "unexported" | "outdated" | "no_rate" | "vat_diff" | "vat_bad" | "total_bad" | "edited" | "auto" | "check" | "invalid";
const STATUS_F: StatusF[] = ["all", "pending", "approved", "exported", "unexported", "outdated", "no_rate", "vat_diff", "vat_bad", "total_bad", "edited", "auto", "check", "invalid"];
const INV_ST: InvoiceStatus[] = ["original", "replacement", "replaced", "adjustment", "adjusted", "cancelled"];
const INV_ST_VARIANT: Record<InvoiceStatus, StatusPillVariant> = { original: "success", replacement: "progress", replaced: "neutral", adjustment: "progress", adjusted: "warning", cancelled: "failed" };
type EditMap = VoucherMeta["edited"];
type Row = JournalEntry & { edited: boolean };
type Line = { account: string; debit: number; credit: number; targets: { id: string; side: "debit" | "credit" }[]; edited: boolean };
/** Double entry: 1 row = debit account / credit account / amount. */
type Pair = { id: string; debit: string; credit: string; amount: number; fcy: number; desc: string; edited: boolean; line: JournalEntry["line"]; itemSeq?: number; itemKind?: JournalEntry["itemKind"]; cls?: LineCls; vatRate?: string; ruleId?: string; fromOrig?: boolean };
type Group = { invId: string; date: string; number: string; ref: string; vno: string; cur: string; rate: number | null; direction: Direction; partnerName: string; partnerTaxId: string; caseKey: CaseKey; ruleId?: string; ruleSome?: boolean; edited: boolean; relVno?: string; relKind?: "replace" | "adjust"; lines: Line[]; pairs: Pair[] };
type RowState = {
    meta: VoucherMeta;
    expanded: boolean;
    onExpand: () => void;
    onBulk: () => void;
    onCls: (screenId: string, c: LineCls) => void;
    ruleNo: Record<string, number>;
    onRate: (r: number | null) => void;
    onUnlock: () => void;
    onRemove: () => void;
    onRepropose: () => void;
    onVatSrc: (s: VatSrc) => void;
};
const lockedOf = (m?: VoucherMeta) => !!m && (m.status === "exported" || m.srcChanged);
const num = (ref: string) => {
    const s = ref.split("-").pop() ?? ref;
    return String(Number(s) || s);
};
const rateText = (r?: string) => r ?? "";

export type EmptyExportReason = "not_approved" | "all_exported" | "other";
const EMPTY_EXPORT_MSG: Record<EmptyExportReason, string> = {
    not_approved: "jn.nothing_approved",
    all_exported: "jn.nothing_all_exported",
    other: "jn.nothing_export",
};

/**
 * Vouchers "Tải file nhập" / "Bảng kê" would send, and — when none — why, so the toast can say what to do next
 * (docs/issues/weinvoice-journal-export-empty-message-2026-12-04.md). Filter unchanged from UI Spec v1.2.
 */
export function pickExport(
    invIds: string[],
    meta: Record<string, Pick<VoucherMeta, "status" | "srcChanged" | "noRate"> | undefined>,
    opt: { withExported: boolean; onlyApproved: boolean },
): { ids: string[]; reason?: EmptyExportReason } {
    const eligible = invIds.filter((id) => {
        const m = meta[id];
        return m && !m.srcChanged && !m.noRate;
    });
    const notExported = eligible.filter((id) => opt.withExported || meta[id]!.status !== "exported");
    const ids = notExported.filter((id) => !opt.onlyApproved || meta[id]!.status !== "draft");
    if (ids.length) return { ids };
    return { ids, reason: notExported.length ? "not_approved" : eligible.length ? "all_exported" : "other" };
}

function groupByInvoice(rows: Row[]): Group[] {
    const map = new Map<string, Row[]>();
    for (const r of rows) map.set(r.invId, [...(map.get(r.invId) ?? []), r]);
    const out: Group[] = [];
    for (const [invId, es] of map) {
        const m = es.find((e) => e.line !== "vat") ?? es[0];
        const acc = new Map<string, Line>();
        const add = (account: string, side: "debit" | "credit", amt: number, e: Row) => {
            const k = `${side}|${account}`;
            const l = acc.get(k) ?? { account, debit: 0, credit: 0, targets: [], edited: false };
            l[side] += amt;
            l.targets.push({ id: e.id, side });
            l.edited = l.edited || e.edited;
            acc.set(k, l);
        };
        for (const e of es) {
            add(e.debit, "debit", e.amount, e);
            add(e.credit, "credit", e.amount, e);
        }
        const lines = [...acc.values()].sort((a, b) => (a.debit ? 0 : 1) - (b.debit ? 0 : 1));
        const kind = m.direction === "purchase" ? (m.caseKey === "goods" ? "Hàng hoá" : "Chi phí dịch vụ") : "Doanh thu";
        const pairs: Pair[] = es.map((e) => ({
            id: e.id, debit: e.debit, credit: e.credit, amount: e.amount, fcy: e.fcy, edited: e.edited, line: e.line, itemSeq: e.itemSeq, itemKind: e.itemKind, cls: e.cls, vatRate: e.vatRate, ruleId: e.ruleId, fromOrig: e.fromOrig,
            desc: e.line === "vat" ? (e.vatRate ? `Thuế GTGT ${e.vatRate}` : e.direction === "purchase" ? "Thuế GTGT được khấu trừ" : "Thuế GTGT đầu ra phải nộp") : e.line === "item" || e.line === "fee" ? e.itemName ?? e.desc : e.desc || `${kind} - HĐ ${num(e.ref)} - ${e.partnerName}`,
        }));
        const posted = es.filter((e) => e.line !== "vat" && e.line !== "fee");
        out.push({
            invId, date: m.date, number: num(m.ref), ref: m.ref, vno: m.vno, cur: m.cur, rate: m.rate, direction: m.direction, partnerName: m.partnerName, partnerTaxId: m.partnerTaxId, caseKey: m.caseKey,
            ruleId: posted.length && posted.every((e) => e.ruleId) ? posted[0].ruleId : undefined, ruleSome: posted.some((e) => e.ruleId), edited: es.some((e) => e.edited),
            relVno: m.relVno, relKind: m.relKind, lines, pairs,
        });
    }
    return out;
}

/** Tự động hạch toán — period → saved vouchers (Nháp → Đã duyệt → Đã xuất) → listing / import files. */
export default function JournalPage() {
    const { t } = useTranslation();
    const { toast, confirm } = useDialog();
    const taxId = useStore((s) => s.activeTaxId);
    const ledger = useLedger(taxId);
    const accList = usePostable(taxId, ledger.version);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const pd = useMemo(() => getDefaults(taxId), [taxId, ledger.version]);

    const now = new Date();
    const [kind, setKind] = useState<PeriodKind>("month");
    const [n, setN] = useState(now.getMonth() === 0 ? 12 : now.getMonth());
    const [year, setYear] = useState(now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear());
    const [mtt, setMtt] = useState(false);
    // back from the rules page (UI Spec v1.4 F8): keep its period (`?kind=&n=&year=`)
    useEffect(() => {
        const p = readPeriodQuery(window.location.search);
        if (!p) return;
        setKind(p.kind);
        setN(p.n);
        setYear(p.year);
    }, []);
    const range = periodRange(kind, n, year);
    const period: Period = useMemo(() => ({ taxId, from: range.from, to: range.to, includeCashRegister: mtt }), [taxId, range.from, range.to, mtt]);
    const jr = useJournal(period);

    const [dir, setDir] = useState<"all" | Direction>("all");
    const [page, setPage] = useState(1);
    const [size, setSize] = useState(20);
    const [onlyApproved, setOnlyApproved] = useState(true);
    const [withExported, setWithExported] = useState(false);
    const [fmt, setFmt] = useState<ImportFmt>("generic");
    const [rulesOpen, setRulesOpen] = useState(false);
    /** Dashboard (KPI strip) — hidden by default, remembered in the browser (UI Spec v1.4 F2). */
    const [showKpi, setShowKpi] = useState(false);
    useEffect(() => {
        if (storage.get<boolean>(JN_KPI_KEY, false)) setShowKpi(true);
    }, []);
    const toggleKpi = () =>
        setShowKpi((v) => {
            storage.set(JN_KPI_KEY, !v);
            return !v;
        });
    const [q, setQ] = useState("");
    const [kindF, setKindF] = useState<"all" | CaseKey>("all");
    const [statusF, setStatusF] = useState<StatusF>("all");
    const [invStF, setInvStF] = useState<"all" | InvoiceStatus>("all");
    const [view, setView] = useState<"summary" | "lines">("summary");
    const [detail, setDetail] = useState<string | null>(null);
    const [ruleF, setRuleF] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    /** "Lưu thành quy tắc" — offered after the main account of an item line is changed by hand */
    const [learn, setLearn] = useState<{ e: JournalEntry; acc: string } | null>(null);
    const [learnSeed, setLearnSeed] = useState<Partial<RuleDraft> | null>(null);
    const [menu, setMenu] = useState(false);
    const [expanded, setExpanded] = useState<Set<string>>(new Set());
    const [bulk, setBulk] = useState<{ targets: { invId: string; entryIds?: string[] }[]; label: string } | null>(null);
    const menuRef = useRef<HTMLDivElement>(null);

    const [pStamp, setPStamp] = useState(period);
    if (pStamp !== period) {
        setPStamp(period);
        setPage(1);
    }
    const res = jr.view;
    /** Toast once per period when opening it saved new Nháp vouchers. */
    const toasted = useRef<string>("");
    useEffect(() => {
        const key = `${period.taxId}|${period.from}|${period.to}|${period.includeCashRegister}`;
        if (res && res.created > 0 && toasted.current !== key) {
            toasted.current = key;
            toast(t("jn.auto_created", { n: res.created }), "info");
        }
    }, [res, period, toast, t]);
    useEffect(() => {
        if (!menu) return;
        const h = (e: MouseEvent) => menuRef.current && !menuRef.current.contains(e.target as Node) && setMenu(false);
        document.addEventListener("mousedown", h);
        return () => document.removeEventListener("mousedown", h);
    }, [menu]);

    const meta = useMemo(() => res?.meta ?? {}, [res]);
    const rules = useMemo(() => res?.rules ?? [], [res]);
    const ruleNo = useMemo(() => Object.fromEntries(rules.map((r, i) => [r.id, i + 1])), [rules]);
    const edits = useMemo(() => Object.assign({}, ...Object.values(meta).map((v) => v.edited)) as EditMap, [meta]);
    const allRows: Row[] = useMemo(() => (res?.entries ?? []).map((e) => ({ ...e, edited: !!(edits[e.id]?.debit || edits[e.id]?.credit) })), [res, edits]);
    const rows = useMemo(() => allRows.filter((e) => dir === "all" || e.direction === dir), [allRows, dir]);
    const groups = useMemo(() => groupByInvoice(rows), [rows]);
    const allGroups = useMemo(() => groupByInvoice(allRows), [allRows]);
    const approved = useMemo(() => new Set(Object.values(meta).filter((m) => m.status !== "draft").map((m) => m.invId)), [meta]);
    const locked = (id: string) => lockedOf(meta[id]);
    const outdatedN = Object.values(meta).filter((m) => m.outdated).length;

    const shown = useMemo(() => {
        const kw = fold(q.trim());
        const digits = /^[\d.,\s]+$/.test(q.trim()) ? q.replace(/\D/g, "") : "";
        return groups.filter((g) => {
            const m = meta[g.invId];
            if (!m) return false;
            if (kindF !== "all" && g.caseKey !== kindF) return false;
            if (ruleF && !g.pairs.some((p) => p.ruleId === ruleF)) return false;
            if (invStF !== "all" && m.invStatus !== invStF) return false;
            if (statusF === "pending" && m.status !== "draft") return false;
            if (statusF === "approved" && m.status !== "approved") return false;
            if (statusF === "exported" && m.status !== "exported") return false;
            if (statusF === "unexported" && m.status === "exported") return false;
            if (statusF === "outdated" && !m.outdated) return false;
            if (statusF === "no_rate" && !m.noRate) return false;
            if (statusF === "vat_diff" && m.vat.status === "match") return false;
            if (statusF === "vat_bad" && m.vat.status !== "abnormal") return false;
            if (statusF === "total_bad" && !m.totalBad) return false;
            if (statusF === "edited" && !g.edited) return false;
            if (statusF === "auto" && !g.ruleId) return false;
            if (statusF === "check" && g.ruleId) return false;
            if (statusF === "invalid" && g.pairs.every((p) => postable(taxId, p.debit) === "ok" && postable(taxId, p.credit) === "ok")) return false;
            if (!kw) return true;
            const hay = fold([g.vno, g.number, g.ref, g.partnerName, g.partnerTaxId, ...g.pairs.flatMap((p) => [p.desc, p.debit, p.credit])].join(" | "));
            if (hay.includes(kw)) return true;
            return digits.length >= 3 && g.pairs.some((p) => String(Math.round(Math.abs(p.amount))).includes(digits));
        });
    }, [groups, q, kindF, statusF, invStF, meta, taxId, ruleF]);
    const filtering = !!q.trim() || kindF !== "all" || statusF !== "all" || invStF !== "all" || !!ruleF;
    /** Bulk edit: item lines whose name matches the search box (shown invoices, not locked). */
    const kwLines = useMemo(() => {
        const kw = fold(q.trim());
        if (kw.length < 2) return [];
        const ids = new Set(shown.map((g) => g.invId));
        return allRows.filter((e) => ids.has(e.invId) && e.line === "item" && !lockedOf(meta[e.invId]) && fold(e.itemName ?? "").includes(kw));
    }, [q, shown, allRows, meta]);
    const kpi = useMemo(() => {
        let debit = 0;
        let credit = 0;
        for (const g of allGroups)
            for (const l of g.lines) {
                debit += l.debit;
                credit += l.credit;
            }
        const auto = allGroups.filter((g) => g.ruleId).length;
        return { inv: allGroups.length, debit, credit, auto, check: allGroups.length - auto };
    }, [allGroups]);

    /** Runs a server action; failures become an error toast. */
    const act = (fn: () => Promise<void>) => {
        setBusy(true);
        return guarded(toast, t("jn.err"), fn).finally(() => setBusy(false));
    };
    const runReprocess = async (mode: ReprocessMode, ids?: string[]) => {
        setMenu(false);
        if (mode === "selected" && !(await confirm({ title: t("jn.rp.confirm_t", { n: ids?.length ?? 0 }), message: t("jn.rp.confirm_m"), danger: true, confirmLabel: t("jn.rp.do") }))) return;
        await act(async () => {
            const c = await reprocess(period, mode, ids);
            toast(t(`jn.rp.done_${mode}`, { n: c }), c ? "success" : "info");
        });
    };
    const approvedInGroups = groups.filter((g) => approved.has(g.invId)).length;
    const actionable = groups.filter((g) => !locked(g.invId));
    const allApproved = actionable.length > 0 && actionable.every((g) => approved.has(g.invId));
    const toggleAll = () => act(async () => void (await setVoucherStatus(period, actionable.map((g) => g.invId), allApproved ? "draft" : "approved")));
    const toggleOne = (id: string) => !locked(id) && act(async () => void (await setVoucherStatus(period, [id], approved.has(id) ? "draft" : "approved")));
    const editLine = (targets: { id: string; side: "debit" | "credit" }[], value: string) =>
        act(async () => {
            for (const tg of targets) {
                const e = allRows.find((x) => x.id === tg.id);
                if (!e || locked(e.invId)) continue;
                await editVoucher(period, e, tg.side, value);
                const mainSide = e.direction === "purchase" ? "debit" : "credit";
                if (e.line === "item" && e.itemKind !== "discount" && tg.side === mainSide && value.trim() && value.trim() !== e[mainSide]) setLearn({ e, acc: value.trim() });
            }
        });
    const seedFrom = (l: { e: JournalEntry; acc: string }): Partial<RuleDraft> => ({
        direction: l.e.direction, partnerTaxId: l.e.partnerTaxId, partnerName: l.e.partnerName, keyword: l.e.itemName, match: "equals", main: l.acc,
        counter: l.e.direction === "purchase" ? l.e.credit : l.e.debit, src: "learned", enabled: true,
        // UI Spec v1.4 §3.25: a rule learned from a hand edit is valid from the first day of the period on screen
        validFrom: period.from,
    });
    const rowProps = (id: string): RowState => ({
        meta: meta[id],
        expanded: expanded.has(id),
        onExpand: () => setExpanded((cur) => {
            const s = new Set(cur);
            if (s.has(id)) s.delete(id);
            else s.add(id);
            return s;
        }),
        onBulk: () => setBulk({ targets: [{ invId: id }], label: t("jn.bulk_inv_t") }),
        onCls: (screenId, c) => {
            const e = allRows.find((x) => x.id === screenId);
            if (e) void act(() => setLineClass(period, e, c));
        },
        ruleNo,
        onRate: (r) => void act(() => setVoucherRate(period, id, r)),
        onUnlock: () => void act(() => unlockVoucher(period, id)),
        onRemove: () => void act(() => removeVoucher(period, id)),
        onRepropose: () => void runReprocess("selected", [id]),
        onVatSrc: (v) => void act(() => setVatSrc(period, id, v)),
    });

    const runExport = (format: "listing" | ImportFmt) => {
        const { ids, reason } = pickExport(groups.map((g) => g.invId), meta, { withExported, onlyApproved });
        if (format !== "listing") {
            const miss = groups.filter((g) => meta[g.invId]?.noRate).length;
            if (miss) toast(t("jn.fx_skip", { n: miss }), "error");
        }
        if (!ids.length) return toast(t(EMPTY_EXPORT_MSG[reason!]), "info");
        void act(async () => {
            const c = await exportJournal(period, format, ids);
            toast(format === "listing" ? t("jn.exported_listing", { n: c }) : t("jn.exported_vouchers", { n: c }));
        });
    };

    const pageOf = (list: Group[]) => list.slice((page - 1) * size, page * size);
    const ruleDelete = async (id: string) => {
        if (await confirm({ title: t("jn.rule_delete"), danger: true, confirmLabel: t("common.delete") })) await act(() => removeRule(period, id));
    };

    let body: ReactNode;
    if (!taxId) body = <EmptyState title={t("cat.no_company")} />;
    else if (jr.error || ledger.error) {
        const code = jr.error ?? ledger.error;
        body = (
            <EmptyState
                title={t(code === "WBE3000" ? "cat.need_server" : "cat.load_failed")}
                hint={code === "WBE3000" ? undefined : code}
                action={code === "WBE3000" ? undefined : <Button variant="neutral" onClick={() => { retryLedger(taxId); retryJournal(period); }}>{t("cat.retry")}</Button>}
            />
        );
    } else if (!res || !ledger.ready) body = <p className="py-16 text-center text-wb-13 text-wb-ntrl-6" data-testid="jn-loading">{t("common.loading")}</p>;
    else
        body = (
            <>
                {/* rules */}
                <div className="rounded-lg bg-white shadow-wb-card">
                    <button type="button" onClick={() => setRulesOpen((x) => !x)} className="flex w-full cursor-pointer items-center gap-2 px-4 py-3 text-left">
                        <SlidersHorizontal className="size-4 text-wb-ntrl-7" />
                        <span className="text-wb-14 font-semibold">{t("jn.rules", { n: rules.length })}</span>
                        <span className="ml-auto flex items-center gap-1 text-wb-12 text-wb-ntrl-6">{rulesOpen ? t("jn.collapse") : t("jn.expand")}<ChevronDown className={cn("size-4 transition-transform", rulesOpen && "rotate-180")} /></span>
                    </button>
                    {rulesOpen && (
                        <RulesPanel
                            taxId={taxId}
                            period={period}
                            rules={rules}
                            entries={res.entries}
                            accList={accList}
                            pd={pd}
                            act={act}
                            onFilterRule={(id) => { setRuleF(id); setPage(1); }}
                            onDelete={ruleDelete}
                            onDefaultsChanged={() => { retryLedger(taxId); retryJournal(period); }}
                        />
                    )}
                </div>

                {outdatedN > 0 && (
                    <div className="flex flex-wrap items-center gap-3 rounded-lg bg-brand-softer px-4 py-3 text-wb-13 ring-1 ring-brand/20" data-testid="jn-outdated">
                        <Info className="size-4 shrink-0 text-brand" />
                        <span className="flex-1">{t("jn.outdated", { n: outdatedN })}</span>
                        <button type="button" onClick={() => { setStatusF("outdated"); setPage(1); }} className="cursor-pointer font-medium text-brand hover:underline">{t("jn.outdated_view")}</button>
                        <Button variant="primary" size="wb-sm" disabled={busy} onClick={() => void runReprocess("unedited")}>{t("jn.outdated_apply")}</Button>
                    </div>
                )}

                {/* KPI — part of "Dashboard", hidden by default (v1.4 F2) */}
                {showKpi && (
                <div className="grid grid-cols-2 gap-3 rounded-lg bg-white p-4 shadow-wb-card sm:grid-cols-4 lg:grid-cols-7" data-testid="jn-kpi">
                    <Kpi label={t("jn.k.inv")} value={String(kpi.inv)} />
                    <Kpi label={t("jn.k.debit")} value={fmtMoney(kpi.debit)} />
                    <Kpi label={t("jn.k.credit")} value={fmtMoney(kpi.credit)} />
                    <Kpi label={t("jn.k.balance")} value={kpi.debit === kpi.credit ? t("jn.k.balanced") : fmtMoney(kpi.debit - kpi.credit)} tone={kpi.debit === kpi.credit ? "ok" : "bad"} />
                    <Kpi label={t("jn.k.auto")} value={String(kpi.auto)} tone="ok" hint={t("jn.k.auto_hint")} />
                    <Kpi label={t("jn.k.check")} value={String(kpi.check)} tone={kpi.check ? "warn" : undefined} hint={t("jn.k.check_hint")} />
                    <Kpi label={t("jn.k.edited")} value={String(res.editedSides)} />
                </div>
                )}

                {/* approve + export bar */}
                <div className="flex flex-wrap items-center gap-2 rounded-lg bg-white px-4 py-3 shadow-wb-card">
                    <span className="text-wb-11 font-semibold uppercase text-wb-ntrl-6">{t("jn.approve")}</span>
                    <Button variant="neutral" size="wb-sm" icon={allApproved ? <Square /> : <CheckSquare />} disabled={!groups.length || busy} onClick={() => void toggleAll()} data-testid="jn-approve-all">
                        {allApproved ? t("jn.unapprove_all", { a: approvedInGroups, n: groups.length }) : t("jn.approve_all", { a: approvedInGroups, n: groups.length })}
                    </Button>
                    <Checkbox checked={onlyApproved} onChange={setOnlyApproved} label={t("jn.only_approved")} />
                    <Checkbox checked={withExported} onChange={setWithExported} label={t("jn.with_exported")} />
                    <span className="mx-1 h-6 w-px bg-wb-border-sidebar" />
                    <span className="text-wb-11 font-semibold uppercase text-wb-ntrl-6">{t("jn.export_lbl")}</span>
                    <Button variant="brand" size="wb-sm" icon={<FileSpreadsheet />} disabled={!groups.length || busy} onClick={() => runExport("listing")} data-testid="jn-listing">{t("jn.listing")}</Button>
                    <span className="mx-1 h-6 w-px bg-wb-border-sidebar" />
                    <span className="text-wb-13 text-wb-ntrl-7">{t("jn.import_into")}</span>
                    <Select value={fmt} width={170} options={(["generic", "misa", "fast"] as const).map((f) => ({ value: f, label: t(`jn.fmt.${f}`) }))} onChange={setFmt} />
                    <Button variant="primary" size="wb-sm" icon={<Download />} disabled={!groups.length || busy} onClick={() => runExport(fmt)} data-testid="jn-import">{t("jn.download_import")}</Button>
                </div>

                <div className="rounded-lg bg-white p-4 shadow-wb-card">
                    {learn && (
                        <LearnBar learn={learn} onSkip={() => setLearn(null)} onSave={() => { setLearnSeed(seedFrom(learn)); setLearn(null); }} testId="jn-learn" />
                    )}
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                        <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder={t("jn.search_ph")} className="md:w-[380px]" />
                        <Select value={kindF} width={160} options={(["all", "service", "goods", "sales"] as const).map((k) => ({ value: k, label: k === "all" ? t("jn.f.kind_all") : t(`jn.f.kind.${k}`) }))} onChange={(v) => { setKindF(v); setPage(1); }} />
                        <Select value={invStF} width={180} options={[{ value: "all" as const, label: t("jn.f.inv_all") }, ...INV_ST.map((k) => ({ value: k, label: t(`status.${k}`) }))]} onChange={(v) => { setInvStF(v); setPage(1); }} />
                        <Select value={statusF} width={200} options={STATUS_F.map((k) => ({ value: k, label: t(`jn.f.st.${k}`) }))} onChange={(v) => { setStatusF(v); setPage(1); }} />
                        {filtering && (
                            <button type="button" onClick={() => { setQ(""); setKindF("all"); setStatusF("all"); setInvStF("all"); setRuleF(null); setPage(1); }} className="cursor-pointer text-wb-13 font-medium text-brand hover:underline">{t("jn.f.clear")}</button>
                        )}
                        <span className="text-wb-12 text-wb-ntrl-6" data-testid="jn-found">{t("jn.f.found", { n: shown.length, total: groups.length })}</span>
                        {ruleF && <span className="inline-flex items-center gap-1 rounded-full bg-brand-softer px-2 py-0.5 text-wb-12 font-medium text-brand">{t("jn.f.by_rule", { n: ruleNo[ruleF] ?? "?" })}<button type="button" className="cursor-pointer" onClick={() => setRuleF(null)}>✕</button></span>}
                        {kwLines.length > 0 && (
                            <button type="button" data-testid="jn-bulk-kw" onClick={() => setBulk({ targets: [...new Set(kwLines.map((e) => e.invId))].map((invId) => ({ invId, entryIds: kwLines.filter((e) => e.invId === invId).map((e) => e.entryId) })), label: t("jn.bulk_kw_t", { q: q.trim(), n: kwLines.length }) })} className="cursor-pointer rounded-md px-2 py-1 text-wb-12 font-medium text-brand ring-1 ring-brand/30 hover:bg-brand-softer">
                                {t("jn.bulk_kw", { n: kwLines.length })}
                            </button>
                        )}
                        <div className="ml-auto flex flex-wrap items-center gap-2">
                            <Toggle value={view} options={(["summary", "lines"] as const).map((v) => ({ value: v, label: t(`jn.view.${v}`) }))} onChange={setView} />
                            <Toggle value={dir} options={(["all", "purchase", "sales"] as const).map((d) => ({ value: d, label: d === "all" ? t("jn.all") : t(`dir.${d}`) }))} onChange={(d) => { setDir(d); setPage(1); }} />
                        </div>
                    </div>
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                        <span className="text-wb-12 font-semibold text-wb-ntrl-7">{t("jn.sorted")}</span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-wb-status-approved-bg px-2 py-0.5 text-wb-11 font-semibold text-wb-status-approved-text"><Zap className="size-3" />{t("jn.tag_auto")}</span>
                        <span className="text-wb-12 text-wb-ntrl-6">= {t("jn.tag_auto_hint")}</span>
                        <span className="rounded-full bg-wb-bg-sidebar px-2 py-0.5 text-wb-11 font-semibold text-wb-ntrl-7">{t("jn.tag_check")}</span>
                        <span className="text-wb-12 text-wb-ntrl-6">= {t("jn.tag_check_hint")}</span>
                        <span className="inline-flex items-center gap-1.5 rounded-md bg-brand-softer px-2 py-0.5 text-wb-12 text-wb-ntrl-8">
                            <span className="inline-flex items-center gap-1 rounded bg-white px-1.5 font-mono text-wb-11 font-semibold text-brand shadow-wb-outline">1311<ChevronDown className="size-3" /></span>
                            {view === "summary" ? t("jn.click_to_detail") : t("jn.click_to_edit")}
                        </span>
                        {res.skipped.cancelled + res.skipped.replaced + res.skipped.cashRegister > 0 && (
                            <span className="text-wb-12 text-wb-ntrl-6">· {t("jn.skipped", { c: res.skipped.cancelled, r: res.skipped.replaced, m: res.skipped.cashRegister })}</span>
                        )}
                    </div>
                    <div className="custom-scrollbar-x overflow-x-auto rounded-md ring-1 ring-wb-table-border">
                        <table className={cn("w-full border-collapse text-wb-13", view === "lines" ? "min-w-[1660px]" : "min-w-[1540px]")} data-testid="jn-table">
                            <thead>
                                <tr className="h-10 border-b border-wb-table-border bg-wb-bg-sidebar text-left font-semibold whitespace-nowrap text-wb-ntrl-8">
                                    <th className="w-[40px] px-2" />
                                    <th className="w-[92px] px-2">{t("jn.l.doc_date")}</th>
                                    <th className="w-[76px] px-2">{t("jn.c.dir")}</th>
                                    <th className="w-[140px] px-2">{t("jn.l.ref_inv")}</th>
                                    <th className="w-[230px] px-2">{t("jn.c.partner")}</th>
                                    <th className="w-[104px] px-2">{t("jn.c.inv_state")}</th>
                                    <th className="w-[168px] px-2">{t("jn.c.state")}</th>
                                    <th className="min-w-[220px] px-2">{view === "lines" ? t("inv.col.items") : t("jn.c.content")}</th>
                                    <th className={cn("px-2", view === "lines" ? "w-[104px]" : "w-[84px]")}>{t("jn.c.debit")}</th>
                                    <th className={cn("px-2", view === "lines" ? "w-[104px]" : "w-[84px]")}>{t("jn.c.credit")}</th>
                                    <th className="w-[64px] px-2">{t("jn.c.cur")}</th>
                                    <th className="w-[100px] px-2 text-right">{t("jn.c.rate")}</th>
                                    <th className="w-[124px] px-2 text-right">{t("jn.c.fcy")}</th>
                                    <th className="w-[136px] px-2 text-right">{t("jn.c.amount_vnd")}</th>
                                    {view === "summary" && <th className="w-[84px] px-2" />}
                                </tr>
                            </thead>
                            <tbody>
                                {pageOf(shown).map((g) =>
                                    view === "lines" ? (
                                        <LedgerRows key={g.invId} {...rowProps(g.invId)} g={g} q={q} approved={approved.has(g.invId)} onToggle={() => toggleOne(g.invId)} onEdit={editLine} edits={edits} taxId={taxId} accList={accList} pd={pd} onDetail={() => setDetail(g.invId)} />
                                    ) : (
                                        <SummaryRows key={g.invId} {...rowProps(g.invId)} g={g} q={q} approved={approved.has(g.invId)} onToggle={() => toggleOne(g.invId)} taxId={taxId} onDetail={() => setDetail(g.invId)} />
                                    ),
                                )}
                                {shown.length === 0 && (
                                    <tr>
                                        <td colSpan={view === "lines" ? 14 : 15} className="px-3 py-8 text-center text-wb-ntrl-6">
                                            {filtering ? t("jn.f.none") : t("jn.empty")}
                                            {(invStF === "replaced" || invStF === "cancelled") && <div className="mt-1 text-wb-12">{t("jn.f.inv_skipped_note", { n: invStF === "replaced" ? res.skipped.replaced : res.skipped.cancelled })}</div>}
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                            {shown.length > 0 && (
                                <tfoot>
                                    {curTotals(shown).length > 1 &&
                                        curTotals(shown).map((c) => (
                                            <tr key={c.cur} className="bg-wb-bg-sidebar/60 text-wb-12" data-testid="jn-total-cur">
                                                <td colSpan={10} className="px-3 py-1.5 text-right text-wb-ntrl-6">{t("jn.total_cur", { n: c.count })}</td>
                                                <td className="px-2 py-1.5"><CurBadge cur={c.cur} /></td>
                                                <td className="px-2 py-1.5" />
                                                <td className="px-2 py-1.5 text-right tabular-nums">{fmtFcy(c.fcy, c.cur)}</td>
                                                <td className="px-2 py-1.5 text-right tabular-nums">{fmtMoney(c.vnd)}{c.noRate > 0 && <div className="text-wb-11 text-wb-status-rejected-text">{t("inv.fx_missing_n", { n: c.noRate })}</div>}</td>
                                                {view === "summary" && <td />}
                                            </tr>
                                        ))}
                                    <tr className="bg-wb-bg-sidebar font-semibold">
                                        <td colSpan={13} className="px-3 py-2.5">{t("jn.total")}{filtering && <span className="ml-1 font-normal text-wb-ntrl-6">({t("jn.f.filtered")})</span>}</td>
                                        <td className="px-2 py-2.5 text-right tabular-nums">{fmtMoney(shown.reduce((a, g) => a + g.pairs.reduce((x, p) => x + p.amount, 0), 0))}</td>
                                        {view === "summary" && <td />}
                                    </tr>
                                </tfoot>
                            )}
                        </table>
                    </div>
                    <div className="mt-3">
                        <Pagination
                            page={page}
                            pageCount={Math.max(1, Math.ceil(shown.length / size))}
                            pageSize={size}
                            totalLabel={t("jn.f.found", { n: shown.length, total: groups.length })}
                            onPageChange={setPage}
                            onPageSizeChange={(s) => { setSize(s); setPage(1); }}
                        />
                    </div>
                </div>
            </>
        );

    const detailNode = (() => {
        if (!detail || !res) return null;
        const idx = shown.findIndex((x) => x.invId === detail);
        const g = idx >= 0 ? shown[idx] : groups.find((x) => x.invId === detail);
        const m = meta[detail];
        if (!g || !m) return null;
        const go = (k: number) => {
            const nx = shown[idx + k];
            if (nx) {
                setDetail(nx.invId);
                setPage(Math.floor((idx + k) / size) + 1);
            }
        };
        return (
            <VoucherDetail
                g={g}
                idx={idx}
                total={shown.length}
                q={q}
                taxId={taxId}
                accList={accList}
                pd={pd}
                edits={edits}
                onEdit={editLine}
                approved={approved.has(g.invId)}
                rs={rowProps(g.invId)}
                busy={busy}
                learn={learn && learn.e.invId === g.invId ? learn : null}
                onLearnSave={() => { if (learn) { setLearnSeed(seedFrom(learn)); setLearn(null); } }}
                onLearnSkip={() => setLearn(null)}
                onToggle={() => toggleOne(g.invId)}
                onClose={() => setDetail(null)}
                onPrev={idx > 0 ? () => go(-1) : undefined}
                onNext={idx >= 0 && idx < shown.length - 1 ? () => go(1) : undefined}
                onApproveNext={() => {
                    if (!locked(g.invId) && !approved.has(g.invId)) void act(async () => void (await setVoucherStatus(period, [g.invId], "approved")));
                    if (idx >= 0 && idx < shown.length - 1) go(1);
                    else setDetail(null);
                }}
                onBulkLines={(ids) => setBulk({ targets: [{ invId: g.invId, entryIds: ids.map((id) => id.slice(id.indexOf("|") + 1)) }], label: t("jn.bulk_sel_t", { n: ids.length }) })}
            />
        );
    })();

    return (
        <PageLayout>
            <div className="mx-auto flex w-full max-w-[1560px] flex-col gap-4 py-6">
                {/* v1.4 F1: title + description + Dashboard (no 3-step strip, no yellow box) */}
                <div className="flex flex-wrap items-start gap-3">
                    <div className="min-w-0 flex-1">
                        <h1 className="flex items-center gap-2 text-wb-22 font-bold tracking-wb-tight text-wb-dark">
                            <BookOpen className="size-6 text-wb-ntrl-7" />
                            {t("jn.title")}
                        </h1>
                        <p className="mt-1 text-wb-13 text-wb-ntrl-6">{t("jn.subtitle")}</p>
                    </div>
                    <Button size="md" variant="neutral" icon={showKpi ? <EyeOff /> : <Eye />} onClick={toggleKpi} data-testid="jn-kpi-toggle" aria-pressed={showKpi}>
                        {t("inv.dashboard")}
                    </Button>
                </div>

                {/* period */}
                <div className="flex flex-wrap items-center gap-2 rounded-lg bg-white p-4 shadow-wb-card">
                    <Select value={kind} width={140} options={(["month", "quarter", "year"] as const).map((k) => ({ value: k, label: t(`jn.by_${k}`) }))} onChange={(v) => { setKind(v); setN(v === "quarter" ? Math.min(4, Math.ceil(n / 3)) : v === "month" ? Math.min(12, n) : 1); }} />
                    {kind !== "year" && (
                        <Select value={String(n)} width={120} options={Array.from({ length: kind === "month" ? 12 : 4 }, (_, i) => ({ value: String(i + 1), label: t(kind === "month" ? "per.month_n" : "per.quarter_n", { n: i + 1 }) }))} onChange={(v) => setN(Number(v))} />
                    )}
                    <Select value={String(year)} width={120} options={[now.getFullYear() - 2, now.getFullYear() - 1, now.getFullYear()].map((y) => ({ value: String(y), label: t("per.year_n", { n: y }) }))} onChange={(v) => setYear(Number(v))} />
                    <span className="ml-2"><Checkbox checked={mtt} onChange={setMtt} label={t("jn.include_mtt")} /></span>
                    <div ref={menuRef} className="relative ml-auto flex items-center gap-3">
                        {res && <span className="text-wb-12 text-wb-ntrl-6" data-testid="jn-saved">{t("jn.saved_auto", { n: res.invoices })}</span>}
                        <Button variant="brand" size="wb-sm" icon={<RefreshCw />} disabled={!res || busy} onClick={() => setMenu((x) => !x)} data-testid="jn-reprocess">
                            {t("jn.rp.btn")}
                            <ChevronDown className="size-4" />
                        </Button>
                        {menu && res && (
                            <div className="absolute top-full right-0 z-30 mt-1 w-[380px] rounded-lg bg-white py-1 shadow-wb-popup ring-1 ring-black/5">
                                {([["new", undefined], ["unedited", undefined], ["selected", shown.map((g) => g.invId).filter((id) => !locked(id))]] as [ReprocessMode, string[] | undefined][]).map(([mode, ids]) => (
                                    <button key={mode} type="button" disabled={mode === "selected" && !ids?.length} onClick={() => void runReprocess(mode, ids)} className="block w-full cursor-pointer px-3 py-2 text-left hover:bg-wb-bg-sidebar disabled:cursor-not-allowed disabled:opacity-50" data-testid={`jn-rp-${mode}`}>
                                        <p className="text-wb-13 font-semibold">{t(`jn.rp.${mode}`, { n: mode === "unedited" ? outdatedN : ids?.length ?? 0 })}</p>
                                        <p className="text-wb-12 text-wb-ntrl-6">{t(`jn.rp.${mode}_d`)}</p>
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                </div>

                {body}
            </div>
            {detailNode}
            {learnSeed && res && (
                <RuleModal rule={null} seed={learnSeed} taxId={taxId} period={period} rules={rules} entries={res.entries} accList={accList} pd={pd} act={act} onClose={() => setLearnSeed(null)} />
            )}
            {bulk && (
                <BulkModal
                    label={bulk.label}
                    taxId={taxId}
                    accList={accList}
                    onClose={() => setBulk(null)}
                    onApply={(side, a) =>
                        void act(async () => {
                            const c = await bulkSetAccount(period, bulk.targets, side, a);
                            toast(t("jn.bulk_done", { n: c }));
                            setBulk(null);
                        })
                    }
                />
            )}
        </PageLayout>
    );
}

function Toggle<V extends string>({ value, options, onChange }: { value: V; options: { value: V; label: string }[]; onChange: (v: V) => void }) {
    return (
        <div className="flex rounded-md bg-wb-bg-sidebar p-0.5">
            {options.map((o) => (
                <button key={o.value} type="button" onClick={() => onChange(o.value)} className={cn("h-8 cursor-pointer rounded px-3 text-wb-13 font-semibold", value === o.value ? "bg-white text-brand shadow-wb-btn" : "text-wb-ntrl-7")}>
                    {o.label}
                </button>
            ))}
        </div>
    );
}

function LearnBar({ learn, onSkip, onSave, testId }: { learn: { e: JournalEntry; acc: string }; onSkip: () => void; onSave: () => void; testId: string }) {
    const { t } = useTranslation();
    return (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg bg-wb-status-approved-bg px-4 py-2.5 text-wb-13 ring-1 ring-wb-status-approved-text/20" data-testid={testId}>
            <Zap className="size-4 shrink-0 text-wb-status-approved-text" />
            <span className="flex-1">{t("jn.learn_q", { p: learn.e.partnerName, i: learn.e.itemName ?? "", a: learn.acc })}</span>
            <Button variant="neutral" size="wb-sm" onClick={onSkip}>{t("jn.learn_skip")}</Button>
            <Button variant="primary" size="wb-sm" onClick={onSave} data-testid={`${testId}-save`}>{t("jn.learn_save")}</Button>
        </div>
    );
}

/** One account for many lines at once: main (cost / stock / revenue) · counter (payable / cash) · VAT. */
function BulkModal({ label, taxId, accList, onClose, onApply }: { label: string; taxId: string; accList: ReturnType<typeof getChart>; onClose: () => void; onApply: (side: BulkSide, acc: string) => void }) {
    const { t } = useTranslation();
    const [side, setSide] = useState<BulkSide>("main");
    const [acc, setAcc] = useState("");
    return (
        <Modal
            open
            onClose={onClose}
            title={label}
            width={520}
            footer={
                <>
                    <Button variant="neutral" onClick={onClose}>{t("common.cancel")}</Button>
                    <Button variant="primary" disabled={!acc || postable(taxId, acc) !== "ok"} onClick={() => onApply(side, acc)} data-testid="bulk-apply">{t("drp.apply")}</Button>
                </>
            }
        >
            <div className="flex flex-col gap-3" data-testid="bulk-modal">
                <div className="flex flex-wrap gap-2">
                    {(["main", "counter", "vat"] as const).map((k) => (
                        <button key={k} type="button" onClick={() => setSide(k)} className={cn("h-8 cursor-pointer rounded-md px-3 text-wb-13 font-medium", side === k ? "bg-brand text-white" : "bg-wb-bg-sidebar text-wb-ntrl-8 hover:bg-brand-softer")}>{t(`jn.bulk.${k}`)}</button>
                    ))}
                </div>
                <p className="text-wb-12 text-wb-ntrl-6">{t(`jn.bulk.${side}_d`)}</p>
                <AccountPicker value={acc} onChange={setAcc} accounts={accList} width={460} invalid={!!acc && postable(taxId, acc) !== "ok"} />
                <p className="text-wb-12 text-wb-ntrl-6">{t("jn.bulk_note")}</p>
            </div>
        </Modal>
    );
}

function Kpi({ label, value, tone, hint }: { label: string; value: string; tone?: "ok" | "warn" | "bad"; hint?: string }) {
    return (
        <div title={hint}>
            <p className="text-wb-12 text-wb-ntrl-6">{label}</p>
            <p className={cn("text-wb-16 font-bold tabular-nums text-wb-dark", tone === "ok" && "text-wb-status-approved-text", tone === "warn" && "text-wb-warn-text", tone === "bad" && "text-wb-status-rejected-text")}>{value}</p>
        </div>
    );
}

type Act = (fn: () => Promise<void>) => Promise<void>;
type AccList = ReturnType<typeof getChart>;

/** Posting rules by item line: ordered list, on/off, lines posted this period; add / edit in a dialog with a preview. */
/** `?kind=month|quarter|year&n=&year=` → period state (invalid → null). */
export function readPeriodQuery(search: string): { kind: PeriodKind; n: number; year: number } | null {
    const q = new URLSearchParams(search);
    const kind = q.get("kind");
    const n = Number(q.get("n"));
    const year = Number(q.get("year"));
    if (kind !== "month" && kind !== "quarter" && kind !== "year") return null;
    if (!Number.isInteger(year) || year < 2000 || year > 2100) return null;
    const max = kind === "month" ? 12 : kind === "quarter" ? 4 : 1;
    return { kind, n: Number.isInteger(n) && n >= 1 && n <= max ? n : 1, year };
}

/** `?kind=&n=&year=` of a period (month / quarter / year) — the rules page opens on the period of the journal screen. */
export function periodQuery(p: { from: string; to: string }): string {
    const y = Number(p.from.slice(0, 4));
    const m1 = Number(p.from.slice(5, 7));
    const m2 = Number(p.to.slice(0, 4)) === y ? Number(p.to.slice(5, 7)) : 12;
    if (m1 === m2) return `kind=month&n=${m1}&year=${y}`;
    if (m2 - m1 === 2 && (m1 - 1) % 3 === 0) return `kind=quarter&n=${(m1 + 2) / 3}&year=${y}`;
    return `kind=year&n=1&year=${y}`;
}

const VALIDITY_LABEL: Record<ValidityFilter, string> = { active: "jr.st.active", upcoming: "jr.st.future", expired: "jr.st.expired", all: "jr.f.all" };

/** Validity cell: "dd/mm/yyyy → nay" · "Từ đầu → dd/mm/yyyy" + tag Hết hiệu lực / Sắp áp dụng relative to the period (v1.4 F4). */
function ValidityCell({ r, period }: { r: JournalRule; period: { from: string; to: string } }) {
    const { t } = useTranslation();
    const st = validityOf(r, period);
    return (
        <span className={cn("flex flex-col whitespace-nowrap", !r.validFrom && !r.validTo && "text-wb-ntrl-5")}>
            <span>{`${r.validFrom ? fmtDate(r.validFrom) : t("jr.begin")} → ${r.validTo ? fmtDate(r.validTo) : t("jr.now")}`}</span>
            {st !== "active" && <span className={cn("w-fit rounded px-1 text-wb-11 font-semibold", st === "expired" ? "bg-wb-ntrl-3 text-wb-ntrl-7" : "bg-wb-warn-bg text-wb-warn-text")} data-testid="rule-validity-tag">{t(st === "expired" ? "jr.st.expired" : "jr.st.future")}</span>}
        </span>
    );
}

export function RulesPanel({ taxId, period, rules, entries, accList, pd, act, onDelete, onFilterRule, fullPage, onDefaultsChanged }: { taxId: string; period: Period; rules: JournalRule[]; entries: JournalEntry[]; accList: AccList; pd: PostingDefaults; act: Act; onDelete: (id: string) => void; onFilterRule?: (id: string) => void; fullPage?: boolean; onDefaultsChanged?: () => void }) {
    const { t } = useTranslation();
    const [edit, setEdit] = useState<JournalRule | "new" | null>(null);
    const [dirF, setDirF] = useState<"all" | Direction>("all");
    /** UI Spec v1.4 F4 — relative to the period on screen; "Đang áp dụng" by default */
    const [valF, setValF] = useState<ValidityFilter>("active");
    const [rq, setRq] = useState("");
    const [page, setPage] = useState(1);
    const names = usePartnerNames(entries, rules);
    const fq = fold(rq.trim());
    const list = rules.map((r, i) => ({ r, no: i + 1 })).filter(({ r }) => (dirF === "all" || r.direction === dirF) && (valF === "all" || validityOf(r, period) === valF) && (!fq || fold(`${r.keyword ?? ""} ${names.get(r.partnerTaxId ?? "") ?? ""} ${r.partnerTaxId ?? ""} ${r.main} ${r.counter}`).includes(fq)));
    /** UI Spec v1.4 F8 / §3.25: the rules page pages 20 rows */
    const PAGE = 20;
    const pageCount = Math.max(1, Math.ceil(list.length / PAGE));
    const cur = Math.min(page, pageCount);
    const rowsShown = fullPage ? list.slice((cur - 1) * PAGE, cur * PAGE) : list;
    // UI Spec v1.4 F3: about 6 rows high, scrolls, column headers stay put
    const th = "sticky top-0 z-10 bg-white py-2 pr-2 text-left font-medium whitespace-nowrap";
    const ib = "cursor-pointer rounded p-1 text-wb-ntrl-6 hover:bg-black/5 disabled:cursor-default disabled:opacity-30";
    return (
        <div className={cn("py-3", fullPage ? "px-0" : "border-t border-wb-table-border px-4")} data-testid="rules-panel">
            <div className="mb-2 flex flex-wrap items-center gap-2">
                <Button variant="primary" size="wb-sm" icon={<Plus />} onClick={() => setEdit("new")} data-testid="rule-add">{t("jn.rule_add_btn")}</Button>
                <Select value={dirF} width={130} options={[{ value: "all", label: t("jn.all") }, { value: "purchase", label: t("dir.purchase") }, { value: "sales", label: t("dir.sales") }]} onChange={(v) => { setDirF(v); setPage(1); }} />
                <Select value={valF} width={170} options={(["active", "upcoming", "expired", "all"] as const).map((v) => ({ value: v, label: t(VALIDITY_LABEL[v]) }))} onChange={(v) => { setValF(v); setPage(1); }} />
                <SearchInput value={rq} onChange={(v) => { setRq(v); setPage(1); }} placeholder={t("jn.r.search_ph")} className="md:w-[260px]" />
                <span className="text-wb-12 text-wb-ntrl-6">{t("jn.r.order_note")}</span>
            </div>
            {rules.length ? (
                <div className={cn("custom-scrollbar overflow-auto", !fullPage && "max-h-[300px]")} data-testid="rules-scroll">
                    <table className="w-full min-w-[1100px] text-wb-13">
                        <thead>
                            <tr className="border-b border-wb-table-border text-wb-12 text-wb-ntrl-6">
                                <th className={th}>#</th>
                                <th className={th}>{t("jn.r.on")}</th>
                                <th className={th}>{t("jn.r.dir")}</th>
                                <th className={th}>{t("jn.r.partner")}</th>
                                <th className={th}>{t("jn.r.item")}</th>
                                <th className={th}>{t("jn.r.kind")}</th>
                                <th className={th}>{t("jn.r.vat")}</th>
                                <th className={th}>{t("jn.r.main")}</th>
                                <th className={th}>{t("jn.r.counter")}</th>
                                <th className={th}>{t("jn.r.vat_acc")}</th>
                                <th className={th}>{t("jr.valid")}</th>
                                <th className={th}>{t("jn.r.hits")}</th>
                                <th className={th}>{t("jn.r.src")}</th>
                                <th className="sticky top-0 z-10 w-[150px] bg-white" />
                            </tr>
                        </thead>
                        <tbody>
                            {rowsShown.map(({ r, no }) => (
                                <tr key={r.id} className={cn("border-b border-wb-table-border last:border-0", r.enabled === false && "opacity-50")} data-testid="rule-row">
                                    <td className="py-1.5 pr-2 font-semibold text-wb-ntrl-7">{no}</td>
                                    <td className="py-1.5 pr-2"><Checkbox checked={r.enabled !== false} onChange={(v) => void act(() => setRuleEnabled(period, r.id, v))} /></td>
                                    <td className="py-1.5 pr-2 whitespace-nowrap">{t(`dir.${r.direction}`)}</td>
                                    <td className="max-w-[200px] py-1.5 pr-2"><span className="line-clamp-2" title={r.partnerTaxId}>{r.partnerTaxId ? r.partnerName || names.get(r.partnerTaxId) || r.partnerTaxId : <i className="text-wb-ntrl-5">{t("jn.r.any")}</i>}</span></td>
                                    <td className="max-w-[220px] py-1.5 pr-2">{r.keyword ? <span>{t(`jn.r.m.${r.match ?? "contains"}`)} <b>“{r.keyword}”</b></span> : <i className="text-wb-ntrl-5">{t("jn.r.all_lines")}</i>}</td>
                                    <td className="py-1.5 pr-2 whitespace-nowrap">{r.lineKind ? t(`jn.cls.${r.lineKind}`) : "—"}</td>
                                    <td className="py-1.5 pr-2">{r.vatRate ?? "—"}</td>
                                    <td className="py-1.5 pr-2"><AccChip a={r.main} tone={r.direction === "purchase" ? "debit" : "credit"} taxId={taxId} /></td>
                                    <td className="py-1.5 pr-2"><AccChip a={r.counter} tone={r.direction === "purchase" ? "credit" : "debit"} taxId={taxId} /></td>
                                    <td className="py-1.5 pr-2">{r.vatAcc ? <AccChip a={r.vatAcc} tone={r.direction === "purchase" ? "debit" : "credit"} taxId={taxId} /> : "—"}</td>
                                    <td className="py-1.5 pr-2 text-wb-12" data-testid="rule-validity"><ValidityCell r={r} period={period} /></td>
                                    <td className="py-1.5 pr-2">{r.hits ? (onFilterRule ? <button type="button" className="cursor-pointer font-semibold text-brand hover:underline" onClick={() => onFilterRule(r.id)} data-testid="rule-hits">{t("jn.r.n_lines", { n: r.hits })}</button> : <span className="font-semibold">{t("jn.r.n_lines", { n: r.hits })}</span>) : <span className="text-wb-ntrl-5">0</span>}</td>
                                    <td className="py-1.5 pr-2 whitespace-nowrap text-wb-12">{t(`jn.r.src_${r.src ?? "manual"}`)}</td>
                                    <td className="py-1.5 text-right whitespace-nowrap">
                                        <button type="button" className={ib} disabled={no === 1} onClick={() => void act(() => moveRule(period, r.id, -1))} title={t("jn.r.up")}><ChevronDown className="size-4 rotate-180" /></button>
                                        <button type="button" className={ib} disabled={no === rules.length} onClick={() => void act(() => moveRule(period, r.id, 1))} title={t("jn.r.down")}><ChevronDown className="size-4" /></button>
                                        <button type="button" className={ib} onClick={() => setEdit(r)} title={t("jn.r.edit")} data-testid="rule-edit"><Pencil className="size-4" /></button>
                                        <button type="button" className={ib} onClick={() => void act(() => duplicateRule(period, r.id))} title={t("jn.r.dup")}><Copy className="size-4" /></button>
                                        <button type="button" onClick={() => onDelete(r.id)} className={cn(ib, "hover:text-wb-status-rejected-text")} title={t("common.delete")} data-testid="rule-delete"><Trash2 className="size-4" /></button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ) : (
                <p className="mb-1 text-wb-13 text-wb-ntrl-6">{t("jn.rules_empty")}</p>
            )}
            {rules.length > 0 && list.length === 0 && <p className="py-2 text-wb-13 text-wb-ntrl-6" data-testid="rules-none-filter">{t("jr.none_filter")}</p>}
            {fullPage && list.length > PAGE && (
                <div className="mt-2 flex items-center justify-end gap-2 text-wb-12" data-testid="rules-pager">
                    <span className="text-wb-ntrl-6">{t("common.showing", { from: (cur - 1) * PAGE + 1, to: Math.min(list.length, cur * PAGE), total: list.length })}</span>
                    <Button variant="neutral" size="wb-sm" disabled={cur <= 1} onClick={() => setPage(cur - 1)}>‹</Button>
                    <span>{cur} / {pageCount}</span>
                    <Button variant="neutral" size="wb-sm" disabled={cur >= pageCount} onClick={() => setPage(cur + 1)}>›</Button>
                </div>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-3">
                <p className="text-wb-12 text-wb-ntrl-6">{t("jn.rule_priority")}</p>
                <a href="/tax/accounts" className="ml-auto text-wb-12 font-medium text-brand hover:underline" data-testid="rules-accounts-link">{t("jn.go_accounts")}</a>
                {!fullPage && <a href={`/tax/journal-rules?${periodQuery(period)}`} className="text-wb-12 font-medium text-brand hover:underline" data-testid="rules-page-link">{t("jn.go_rules")}</a>}
            </div>
            {/* UI Spec v1.4 F7: defaults inside the rules panel, by version */}
            <DefaultsBlock taxId={taxId} period={period} accList={accList} onChanged={onDefaultsChanged} />
            {edit && <RuleModal rule={edit === "new" ? null : edit} taxId={taxId} period={period} rules={rules} entries={entries} accList={accList} pd={pd} act={act} onClose={() => setEdit(null)} />}
        </div>
    );
}

/** MST → partner name, from the vouchers of the period and the rules. */
function usePartnerNames(entries: JournalEntry[], rules: JournalRule[]) {
    return useMemo(() => {
        const m = new Map<string, string>();
        for (const r of rules) if (r.partnerTaxId && r.partnerName) m.set(r.partnerTaxId, r.partnerName);
        for (const e of entries) if (e.partnerTaxId) m.set(e.partnerTaxId, e.partnerName);
        return m;
    }, [entries, rules]);
}

/** Add / edit a rule: conditions · posting · preview (lines it posts this period, account now → after, duplicate / shadowed warnings). */
function RuleModal({ rule, taxId, period, rules, entries, accList, pd, act, onClose, seed }: { rule: JournalRule | null; taxId: string; period: Period; rules: JournalRule[]; entries: JournalEntry[]; accList: AccList; pd: PostingDefaults; act: Act; onClose: () => void; seed?: Partial<RuleDraft> }) {
    const { t } = useTranslation();
    const { toast } = useDialog();
    const names = usePartnerNames(entries, rules);
    const init: RuleDraft = rule ?? { direction: "purchase", main: pd.service, counter: pd.payable, match: "contains", enabled: true, src: "manual", ...seed };
    const [r, setR] = useState<RuleDraft>(init);
    /** UI Spec v1.4 F6: a used rule whose conditions / accounts change asks "Áp dụng từ ngày …" */
    const [ask, setAsk] = useState(false);
    const set = (patch: Partial<RuleDraft>) => setR((x) => ({ ...x, ...patch }));
    const buy = r.direction === "purchase";
    const hasCond = !!(r.partnerTaxId || r.keyword?.trim() || r.lineKind || r.vatRate);
    /** §3.25: end ≥ start */
    const datesBad = !!r.validFrom && !!r.validTo && r.validTo < r.validFrom;
    const valid = hasCond && !datesBad && postable(taxId, r.main) === "ok" && postable(taxId, r.counter) === "ok" && (!r.vatAcc || postable(taxId, r.vatAcc) === "ok");
    const candidate: RuleDraft = { ...r, keyword: r.keyword?.trim() || undefined, enabled: true };
    /** where the rule applies: edit keeps its place, new goes before the first less specific rule */
    const pos = rule ? rules.findIndex((x) => x.id === rule.id) : ruleInsertAt(rules, candidate);
    const key = JSON.stringify(candidate);
    const preview = useMemo(() => {
        const out: { e: JournalEntry; by?: number }[] = [];
        for (const e of entries) {
            if (e.line !== "item" && e.line !== "main") continue;
            if (!ruleMatches(candidate, e)) continue;
            const before = rules.slice(0, pos).findIndex((x) => x.id !== rule?.id && ruleMatches(x, e));
            out.push({ e, by: before >= 0 ? before + 1 : undefined });
        }
        return out;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, entries, pos, rules]);
    const shadowed = preview.length > 0 && preview.every((x) => x.by);
    // §3.25: a duplicate only when the conditions match AND the validity periods overlap
    const dup = rules.find((x) => x.id !== rule?.id && x.direction === r.direction && (x.partnerTaxId ?? "") === (r.partnerTaxId ?? "") && fold(x.keyword) === fold(r.keyword) && (x.match ?? "contains") === (r.match ?? "contains") && (x.lineKind ?? "") === (r.lineKind ?? "") && (x.vatRate ?? "") === (r.vatRate ?? "") && periodsOverlap(x, r));
    const invs = new Set(preview.map((x) => x.e.invId)).size;
    const save = (applyFrom?: string) =>
        void act(async () => {
            const partnerTaxId = r.partnerTaxId?.trim() || undefined;
            const clean: RuleDraft = { ...r, keyword: r.keyword?.trim() || undefined, partnerTaxId, partnerName: partnerTaxId ? r.partnerName || names.get(partnerTaxId) : undefined, vatAcc: r.vatAcc || undefined, validFrom: r.validFrom || undefined, validTo: r.validTo || undefined };
            await saveRule(period, clean, rule?.id, applyFrom);
            toast(t("jn.rule_saved"));
            onClose();
        });
    /** Conditions or accounts changed (not only dates / on-off) on a rule already used in a saved voucher → ask (§3.25). */
    const contentChanged = !!rule && (["direction", "partnerTaxId", "keyword", "match", "lineKind", "vatRate", "main", "counter", "vatAcc"] as const).some((k) => (k === "keyword" ? fold(rule.keyword) !== fold(r.keyword) : (rule[k] ?? "") !== (r[k] ?? "")));
    const startSave = () => (rule?.used && contentChanged ? setAsk(true) : save());
    const lbl = "flex flex-col gap-0.5 text-wb-12 text-wb-ntrl-6";
    const inp = "h-9 rounded-md bg-white px-2.5 text-wb-13 text-wb-ink shadow-wb-outline outline-none focus:shadow-wb-focus";
    const partners = [...names.entries()].filter(([k]) => k !== taxId).sort((a, b) => a[1].localeCompare(b[1]));
    return (
        <Modal
            open
            onClose={onClose}
            width={980}
            title={rule ? t("jn.r.edit_t", { n: pos + 1 }) : t("jn.rule_add")}
            footer={
                <>
                    <Button variant="neutral" onClick={onClose}>{t("common.cancel")}</Button>
                    <Button variant="primary" disabled={!valid} onClick={startSave} data-testid="rule-save">{t("common.save")}</Button>
                </>
            }
        >
            <div className="flex flex-col gap-4" data-testid="rule-modal">
                <section>
                    <p className="mb-2 text-wb-13 font-semibold">1. {t("jn.r.cond")}</p>
                    <div className="flex flex-wrap items-end gap-3">
                        <label className={lbl}>
                            {t("jn.r.dir")}
                            <Select value={r.direction} width={130} options={[{ value: "purchase", label: t("dir.purchase") }, { value: "sales", label: t("dir.sales") }]} onChange={(v) => set({ direction: v, main: v === "purchase" ? pd.service : pd.revenue, counter: v === "purchase" ? pd.payable : pd.receivable, vatAcc: undefined, partnerTaxId: undefined, partnerName: undefined })} />
                        </label>
                        {/* div, not label: a label would forward clicks inside the open list to the picker button (UI Spec v1.2 PartnerPicker) */}
                        <div className={lbl}>
                            {t("jn.r.partner")}
                            <PartnerPicker
                                value={r.partnerTaxId ?? ""}
                                onChange={(v) => set({ partnerTaxId: v || undefined, partnerName: v ? names.get(v) ?? r.partnerName : undefined })}
                                partners={r.partnerTaxId && !names.has(r.partnerTaxId) ? [[r.partnerTaxId, r.partnerName ?? ""], ...partners] : partners}
                                width={300}
                                testId="rule-partner"
                            />
                        </div>
                        <label className={lbl}>
                            {t("jn.r.item")}
                            <span className="flex gap-1">
                                <Select value={r.match ?? "contains"} width={130} options={(["contains", "starts", "equals"] as const).map((m) => ({ value: m, label: t(`jn.r.m.${m}`) }))} onChange={(v) => set({ match: v })} />
                                <input className={cn(inp, "w-[260px]")} value={r.keyword ?? ""} onChange={(e) => set({ keyword: e.target.value })} placeholder={t("jn.r.kw_ph2")} data-testid="rule-kw" />
                            </span>
                        </label>
                        <label className={lbl}>
                            {t("jn.r.kind")}
                            <Select value={r.lineKind ?? ""} width={140} options={[{ value: "", label: t("jn.r.any_kind") }, ...(["goods", "service", "discount"] as const).map((k) => ({ value: k, label: t(`jn.cls.${k}`) }))]} onChange={(v) => set({ lineKind: (v || undefined) as LineKindCond | undefined })} />
                        </label>
                        <label className={lbl}>
                            {t("jn.r.vat")}
                            <Select value={r.vatRate ?? ""} width={110} options={[{ value: "", label: t("jn.r.any_vat") }, ...RATE_KEYS.map((v) => ({ value: v, label: v }))]} onChange={(v) => set({ vatRate: v || undefined })} />
                        </label>
                    </div>
                    {!hasCond && <p className="mt-1 text-wb-12 text-wb-status-rejected-text">{t("jn.rule_err_match")}</p>}
                </section>
                <section>
                    <p className="mb-2 text-wb-13 font-semibold">2. {t("jn.r.posting")}</p>
                    <div className="flex flex-wrap items-end gap-3">
                        <label className={lbl}>
                            {buy ? t("jn.r.main_debit") : t("jn.r.main_credit")}
                            <AccountPicker value={r.main} onChange={(v) => set({ main: v })} accounts={accList} invalid={postable(taxId, r.main) !== "ok"} suggested={buy ? [pd.service, pd.goods, "152", "153", "6277", "6417", "6428", "2112", "24211"] : [pd.revenue, pd.revenueSvc, "5118", "711"]} />
                        </label>
                        <label className={lbl}>
                            {buy ? t("jn.r.counter_credit") : t("jn.r.counter_debit")}
                            <AccountPicker value={r.counter} onChange={(v) => set({ counter: v })} accounts={accList} invalid={postable(taxId, r.counter) !== "ok"} suggested={buy ? [pd.payable, "3312", "111", "1121", "1122", "141"] : [pd.receivable, "111", "1121", "1122", "3387"]} />
                        </label>
                        <label className={lbl}>
                            {t("jn.r.vat_acc_opt")}
                            <span className="flex items-center gap-1">
                                <AccountPicker value={r.vatAcc ?? ""} onChange={(v) => set({ vatAcc: v })} accounts={accList} align="right" invalid={!!r.vatAcc && postable(taxId, r.vatAcc) !== "ok"} suggested={buy ? [pd.vatIn, "1332"] : [pd.vatOut]} />
                                {r.vatAcc && <button type="button" onClick={() => set({ vatAcc: undefined })} className="cursor-pointer text-wb-12 text-brand hover:underline">{t("jn.r.use_default")}</button>}
                            </span>
                        </label>
                    </div>
                </section>
                <section>
                    <p className="mb-2 text-wb-13 font-semibold">3. {t("jr.valid")}</p>
                    <div className="flex flex-wrap items-end gap-3">
                        <label className={lbl}>
                            {t("jr.from")}
                            <input type="date" className={cn(inp, "w-[170px]")} value={r.validFrom ?? ""} onChange={(e) => set({ validFrom: e.target.value || undefined })} data-testid="rule-valid-from" />
                        </label>
                        <label className={lbl}>
                            {t("jr.to")}
                            <input type="date" className={cn(inp, "w-[170px]")} value={r.validTo ?? ""} onChange={(e) => set({ validTo: e.target.value || undefined })} data-testid="rule-valid-to" />
                        </label>
                        <p className="pb-2 text-wb-12 text-wb-ntrl-6">{t("jr.open_hint")}</p>
                    </div>
                    {datesBad && <p className="mt-1 text-wb-12 text-wb-status-rejected-text" data-testid="rule-dates-bad">{t("jr.err_range")}</p>}
                </section>
                <section>
                    <p className="mb-1 text-wb-13 font-semibold">4. {t("jn.r.preview")}</p>
                    <p className="text-wb-13" data-testid="rule-preview">{t("jn.r.preview_n", { n: preview.length, i: invs })} <span className="text-wb-12 text-wb-ntrl-6">· {t("jn.r.preview_pos", { n: pos + 1 })}</span></p>
                    {dup && <p className="mt-1 text-wb-12 font-semibold text-wb-warn-text">⚠ {t("jn.r.warn_dup", { n: rules.indexOf(dup) + 1 })}</p>}
                    {shadowed && <p className="mt-1 text-wb-12 font-semibold text-wb-status-rejected-text">⚠ {t("jn.r.warn_shadow")}</p>}
                    {preview.length > 0 && (
                        <div className="custom-scrollbar mt-2 max-h-[220px] overflow-auto rounded-md ring-1 ring-wb-table-border">
                            <table className="w-full text-wb-12">
                                <thead className="sticky top-0 bg-wb-bg-sidebar">
                                    <tr className="text-left text-wb-ntrl-7">
                                        <th className="px-2 py-1.5">{t("jn.c.ref")}</th>
                                        <th className="px-2 py-1.5">{t("jn.c.partner")}</th>
                                        <th className="px-2 py-1.5">{t("jn.r.item")}</th>
                                        <th className="px-2 py-1.5">{t("jn.r.now")}</th>
                                        <th className="px-2 py-1.5">{t("jn.r.after")}</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {preview.slice(0, 50).map(({ e, by }) => {
                                        const cur = buy ? e.debit : e.credit;
                                        return (
                                            <tr key={e.id} className="border-t border-wb-table-border">
                                                <td className="px-2 py-1 font-mono">{e.vno}</td>
                                                <td className="max-w-[200px] truncate px-2 py-1">{e.partnerName}</td>
                                                <td className="max-w-[260px] truncate px-2 py-1">{e.itemName ?? t("jn.whole_invoice")}</td>
                                                <td className="px-2 py-1 font-mono">{cur}</td>
                                                <td className="px-2 py-1 font-mono">{by ? <span className="text-wb-status-rejected-text">{t("jn.r.by_rule", { n: by })}</span> : <b className={cur === r.main ? "" : "text-brand"}>{r.main}</b>}</td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                    <p className="mt-1 text-wb-12 text-wb-ntrl-6">{t("jn.r.preview_note")}</p>
                </section>
            </div>
            {ask && rule && (
                <ApplyFromModal
                    title={t("jr.ask_t")}
                    min={rule.validFrom ? addDays(rule.validFrom, 1) : undefined}
                    max={rule.validTo}
                    initial={period.from}
                    allLabel={t("jr.ask_all")}
                    allHint={t("jr.ask_all_d")}
                    onClose={() => setAsk(false)}
                    onApply={(d) => save(d)}
                    onAll={() => save()}
                />
            )}
        </Modal>
    );
}

function AccInput({ id, side, value, edits, onEdit, taxId, accList, pd, disabled, direction }: { id: string; side: "debit" | "credit"; value: string; edits: EditMap; onEdit: (t: Line["targets"], v: string) => void; taxId: string; accList: AccList; pd: PostingDefaults; disabled?: boolean; direction?: Direction }) {
    const suggested =
        direction === "sales"
            ? side === "debit" ? [pd.receivable, "111", "1121", "1122"] : [pd.revenue, pd.vatOut, "5113", "5118", "3387"]
            : side === "debit" ? [pd.service, pd.goods, pd.vatIn, "152", "153", "6277", "6417", "6428", "2112", "24211"] : [pd.payable, "3312", "111", "1121", "1122", "141"];
    return (
        <AccountPicker
            compact
            width={96}
            value={value}
            onChange={(v) => onEdit([{ id, side }], v)}
            accounts={accList}
            suggested={suggested}
            invalid={postable(taxId, value) !== "ok"}
            highlight={!!edits[id]?.[side]}
            disabled={disabled}
            testId={`jn-${side}`}
        />
    );
}

/** Highlights the part matching the search (accents / case ignored). */
function Hl({ text, q }: { text: string; q: string }) {
    const kw = fold(q.trim());
    if (!kw || !text) return <>{text}</>;
    const src = text.normalize("NFC");
    const f = fold(src);
    if (f.length !== src.length) return <>{text}</>;
    const out: ReactNode[] = [];
    let from = 0;
    for (let at = f.indexOf(kw); at >= 0; at = f.indexOf(kw, at + kw.length)) {
        if (at > from) out.push(src.slice(from, at));
        out.push(<mark key={at} className="rounded-sm bg-yellow-200 px-0.5 text-inherit">{src.slice(at, at + kw.length)}</mark>);
        from = at + kw.length;
    }
    out.push(src.slice(from));
    return <>{out}</>;
}

const LINE_LIMIT = 5;
/** Ledger view by item line: one row per item / VAT line, invoice cells merged; > 5 item lines collapsed. */
function LedgerRows({ g, q, approved, onToggle, onEdit, edits, taxId, accList, pd, onDetail, ...rs }: RowState & { g: Group; q: string; approved: boolean; onToggle: () => void; onEdit: (t: Line["targets"], v: string) => void; edits: EditMap; taxId: string; accList: AccList; pd: PostingDefaults; onDetail: () => void }) {
    const { t } = useTranslation();
    const lock = lockedOf(rs.meta);
    const items = g.pairs.filter((p) => p.line !== "vat");
    const vats = g.pairs.filter((p) => p.line === "vat");
    const hidden = rs.expanded ? 0 : Math.max(0, items.length - LINE_LIMIT);
    const shownPairs = [...items.slice(0, items.length - hidden), ...vats];
    const n = shownPairs.length + (items.length > LINE_LIMIT ? 1 : 0);
    const hasItems = items.some((p) => p.line === "item");
    return (
        <>
            {shownPairs.map((p, i) => (
                <tr key={p.id} className={cn("align-middle", !approved && "bg-wb-bg-sidebar/50", p.line === "vat" && "text-wb-ntrl-7", i === n - 1 && "border-b border-wb-table-border")} data-testid="jn-line">
                    {i === 0 && (
                        <>
                            <td rowSpan={n} className="border-r border-wb-table-border/60 px-2 py-1.5 text-center align-top"><div className="pt-1.5" title={approved ? t("jn.approved") : t("jn.not_approved")}><Checkbox checked={approved} onChange={onToggle} disabled={lock} /></div></td>
                            <td rowSpan={n} className="px-2 py-1.5 align-top"><div className="pt-1.5 tabular-nums">{fmtDate(g.date)}</div></td>
                            <td rowSpan={n} className="px-2 py-1.5 align-top"><div className="pt-1"><DirTag d={g.direction} /></div></td>
                            <td rowSpan={n} className="px-2 py-1.5 align-top"><button type="button" onClick={onDetail} className="cursor-pointer pt-1.5 font-mono text-wb-12 font-semibold whitespace-nowrap hover:text-brand hover:underline"><Hl text={g.vno} q={q} /></button></td>
                            <td rowSpan={n} className="px-2 py-1.5 align-top"><div className="pt-1"><PartnerCell g={g} q={q} /></div></td>
                            <td rowSpan={n} className="px-2 py-1.5 align-top"><div className="pt-1"><InvStateCell m={rs.meta} /></div></td>
                            <td rowSpan={n} className="px-2 py-1.5 align-top">
                                <div className="pt-1"><StateCell g={g} rs={rs} full /></div>
                                <div className="mt-1.5 flex flex-col items-start gap-1 text-wb-11">
                                    {hasItems && <button type="button" onClick={onDetail} className="cursor-pointer font-medium text-brand hover:underline" data-testid="jn-items-btn">{t("jn.items_detail", { n: items.length })}</button>}
                                    {!lock && <button type="button" onClick={rs.onBulk} className="cursor-pointer font-medium text-brand hover:underline" data-testid="jn-bulk-inv">{t("jn.bulk_inv")}</button>}
                                </div>
                            </td>
                        </>
                    )}
                    <td className="px-2 py-1"><LineCell p={p} q={q} lock={lock} rs={rs} onDetail={onDetail} /></td>
                    <td className="px-2 py-1"><AccInput id={p.id} side="debit" value={p.debit} edits={edits} onEdit={onEdit} taxId={taxId} accList={accList} pd={pd} disabled={lock} direction={g.direction} /></td>
                    <td className="px-2 py-1"><AccInput id={p.id} side="credit" value={p.credit} edits={edits} onEdit={onEdit} taxId={taxId} accList={accList} pd={pd} disabled={lock} direction={g.direction} /></td>
                    {i === 0 && <td rowSpan={n} className="px-2 py-1.5 align-top"><div className="pt-1"><CurBadge cur={g.cur} /></div></td>}
                    {i === 0 && <td rowSpan={n} className="px-2 py-1.5 text-right align-top"><RateInput g={g} lock={lock} rateEdited={rs.meta.rateEdited} onRate={rs.onRate} /></td>}
                    <td className="px-2 py-1 text-right tabular-nums text-wb-ntrl-8">{fmtFcy(p.fcy, g.cur)}</td>
                    <td className="px-2 py-1 text-right font-semibold tabular-nums">{g.rate == null ? <span className="text-wb-12 text-wb-status-rejected-text">{t("jn.fx_missing_short")}</span> : fmtMoney(p.amount)}</td>
                </tr>
            ))}
            {items.length > LINE_LIMIT && (
                <tr className={cn("border-b border-wb-table-border", !approved && "bg-wb-bg-sidebar/50")}>
                    <td colSpan={3} className="px-2 py-1">
                        <button type="button" onClick={rs.onExpand} className="cursor-pointer text-wb-12 font-medium text-brand hover:underline" data-testid="jn-more">
                            {rs.expanded ? t("jn.less_lines") : t("jn.more_lines", { n: hidden })}
                        </button>
                    </td>
                    <td colSpan={2} />
                </tr>
            )}
        </>
    );
}

const whyOf = (t: T, p: Pair, ruleNo: Record<string, number>) =>
    p.edited ? t("jn.why_manual") : p.fromOrig ? t("jn.rel.why_orig") : p.ruleId ? t("jn.why_rule", { n: ruleNo[p.ruleId] ?? "?" }) : t("jn.why_default", { k: t(`jn.cls.${p.itemKind === "discount" ? "discount" : p.cls ?? "goods"}`) });

/** "Goods / services" cell of one line: item name, goods / service class (click to switch), why this account. */
function LineCell({ p, q, lock, rs, onDetail }: { p: Pair; q: string; lock: boolean; rs: RowState; onDetail: () => void }) {
    const { t } = useTranslation();
    if (p.line === "vat") return <span className="text-wb-12 text-wb-ntrl-7">{p.desc}</span>;
    if (p.line === "main") return <span className="text-wb-12 text-wb-ntrl-6" title={p.desc}>{t("jn.whole_invoice")}</span>;
    if (p.line === "fee") return <span className="text-wb-12 text-wb-ntrl-7" title={t("jn.fee.tip")}><span className="mr-1 rounded bg-wb-warn-bg px-1 text-wb-11 font-semibold text-wb-warn-text ring-1 ring-wb-warn-border">{t("jn.fee.short")}</span>{p.desc}</span>;
    const why = whyOf(t, p, rs.ruleNo);
    return (
        <div className="min-w-0">
            <button type="button" onClick={onDetail} className="line-clamp-1 cursor-pointer text-left text-wb-13 text-wb-ink hover:text-brand hover:underline" title={`${p.itemSeq}. ${p.desc}`} data-testid="jn-item-name">
                <span className="mr-1 text-wb-11 text-wb-ntrl-5">{p.itemSeq}.</span>
                <Hl text={p.desc} q={q} />
            </button>
            <div className="flex items-center gap-1.5 text-wb-11">
                {p.itemKind === "discount" ? (
                    <span className="rounded bg-wb-status-rejected-bg px-1 font-semibold text-wb-status-rejected-text">{t("jn.cls_short.discount")}</span>
                ) : (
                    <ClsButton p={p} lock={lock} onCls={rs.onCls} short />
                )}
                {p.edited ? <span className="font-medium text-wb-warn-text">{why}</span> : p.ruleId ? <span className="inline-flex items-center gap-0.5 text-wb-status-approved-text"><Zap className="size-3" />{why}</span> : <span className="text-wb-ntrl-5">{why}</span>}
            </div>
        </div>
    );
}

function ClsButton({ p, lock, onCls, short }: { p: Pair; lock: boolean; onCls: RowState["onCls"]; short?: boolean }) {
    const { t } = useTranslation();
    return (
        <button
            type="button"
            disabled={lock}
            onClick={() => onCls(p.id, p.cls === "service" ? "goods" : "service")}
            data-testid="jn-cls"
            className={cn("cursor-pointer rounded px-1 font-semibold ring-1 disabled:cursor-default", short ? "" : "px-1.5 text-wb-11", p.cls === "service" ? "bg-brand-softer text-brand ring-brand/20" : "bg-wb-bg-sidebar text-wb-ntrl-8 ring-wb-border-sidebar")}
            title={lock ? "" : t("jn.cls_toggle")}
        >
            {t(short ? `jn.cls_short.${p.cls ?? "goods"}` : `jn.cls.${p.cls ?? "goods"}`)}
        </button>
    );
}

const PILL = "inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-wb-11 font-semibold leading-4 whitespace-nowrap";
const exportedInfo = (t: T, at?: string, fmt?: string) => [at ? fmtDate(at.slice(0, 10)) : "", fmt ? t(`jn.fmt.${fmt}`) : ""].filter(Boolean).join(" · ");

/** Saved voucher status: Nháp / Đã duyệt / Đã xuất + "new rules" flag. */
function StatusBadge({ meta }: { meta: VoucherMeta }) {
    const { t } = useTranslation();
    return (
        <>
            {meta.status === "draft" && <span className={cn(PILL, "text-wb-ntrl-7 ring-1 ring-inset ring-wb-border-sidebar")} data-testid="jn-st">{t("jn.st.draft")}</span>}
            {meta.status === "approved" && <span className={cn(PILL, "bg-wb-status-approved-bg text-wb-status-approved-text")} data-testid="jn-st">{t("jn.st.approved")}</span>}
            {meta.status === "exported" && (
                <span className={cn(PILL, "bg-wb-bg-sidebar text-wb-ntrl-8 ring-1 ring-inset ring-wb-border-sidebar")} data-testid="jn-st" title={exportedInfo(t, meta.exportedAt, meta.exportFmt)}><Lock className="size-3" />{t("jn.st.exported_short")}</span>
            )}
            {meta.outdated && <span className={cn(PILL, "bg-brand-softer text-brand")} title={t("jn.outdated_tip")}>{t("jn.st.outdated")}</span>}
        </>
    );
}

function RowActions({ meta, onUnlock, onRemove, onRepropose, className, noRepropose }: RowState & { className?: string; noRepropose?: boolean }) {
    const { t } = useTranslation();
    const btn = "inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-wb-11 font-medium text-brand hover:bg-brand-softer";
    return (
        <span className={cn("inline-flex items-center gap-1", className)}>
            {meta.status === "exported" && <button type="button" className={btn} onClick={onUnlock} title={t("jn.unlock_tip")} data-testid="jn-unlock"><Unlock className="size-3" />{t("jn.unlock")}</button>}
            {meta.srcChanged && <button type="button" className={cn(btn, "text-wb-status-rejected-text hover:bg-wb-status-rejected-bg")} onClick={onRemove} data-testid="jn-remove"><Trash2 className="size-3" />{t("jn.remove_vchr")}</button>}
            {meta.status !== "exported" && !meta.srcChanged && !noRepropose && <button type="button" className={btn} onClick={onRepropose} title={t("jn.repropose_tip")}><RotateCcw className="size-3" />{t("jn.repropose")}</button>}
        </span>
    );
}

function CurBadge({ cur }: { cur: string }) {
    return cur === "VND" ? <span className="text-wb-12 text-wb-ntrl-6">VND</span> : <span className="rounded bg-wb-warn-bg px-1.5 py-0.5 text-wb-11 font-bold text-wb-warn-text">{cur}</span>;
}

/** Totals per currency (original currency + VND). */
function curTotals(gs: Group[]) {
    const m = new Map<string, { cur: string; count: number; fcy: number; vnd: number; noRate: number }>();
    for (const g of gs) {
        const c = m.get(g.cur) ?? { cur: g.cur, count: 0, fcy: 0, vnd: 0, noRate: 0 };
        c.count++;
        if (g.rate == null) c.noRate++;
        for (const p of g.pairs) {
            c.fcy = Math.round((c.fcy + p.fcy) * 100) / 100;
            c.vnd += p.amount;
        }
        m.set(g.cur, c);
    }
    return [...m.values()].sort((a, b) => (a.cur === "VND" ? -1 : b.cur === "VND" ? 1 : a.cur.localeCompare(b.cur)));
}

/** "24.400" · "24400" · "24.400,5" · "25,5" → number (Vietnamese format); anything else → null. */
export function parseVnNumber(s: string): number | null {
    const v = s.replace(/\s/g, "");
    let x: string;
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(v)) x = v.replace(/\./g, "").replace(",", ".");
    else if (/^\d+(,\d+)?$/.test(v)) x = v.replace(",", ".");
    else if (/^\d+(\.\d+)?$/.test(v)) x = v;
    else return null;
    const n = Number(x);
    return Number.isFinite(n) && n > 0 ? n : null;
}

/** Booking exchange rate: VND = 1 (fixed); foreign currency defaults to the invoice's rate and can be changed. */
function RateInput({ g, lock, rateEdited, onRate }: { g: Group; lock: boolean; rateEdited: boolean; onRate: (r: number | null) => void }) {
    const { t } = useTranslation();
    const [txt, setTxt] = useState<string | null>(null);
    if (g.cur === "VND") return <span className="text-wb-12 tabular-nums text-wb-ntrl-5">1</span>;
    const commit = () => {
        if (txt == null) return;
        const v = txt.trim() === "" ? null : parseVnNumber(txt);
        if (txt.trim() !== "" && v == null) {
            setTxt(null);
            return;
        }
        if (v !== g.rate) onRate(v);
        setTxt(null);
    };
    return (
        <div className="flex flex-col items-end gap-0.5">
            <input
                value={txt ?? (g.rate == null ? "" : fmtRate(g.rate))}
                onChange={(e) => setTxt(e.target.value)}
                onBlur={commit}
                onKeyDown={(e) => {
                    if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                    if (e.key === "Escape") setTxt(null);
                }}
                readOnly={lock}
                placeholder={t("jn.fx_rate_ph")}
                title={t("jn.fx_rate_tip")}
                data-testid="jn-rate"
                className={cn("h-8 w-[96px] rounded-md px-2 text-right font-mono text-wb-12 tabular-nums shadow-wb-outline outline-none focus:shadow-wb-focus", rateEdited && "bg-wb-warn-bg", g.rate == null && "ring-2 ring-wb-status-rejected-text/60", lock && "cursor-not-allowed bg-wb-bg-sidebar shadow-none")}
            />
            {g.rate == null && <span className="text-wb-11 font-semibold text-wb-status-rejected-text">{t("jn.fx_missing")}</span>}
        </div>
    );
}

/** Lines of one invoice grouped by debit / credit account pair (items and VAT kept apart). */
function summarize(g: Group) {
    const m = new Map<string, { key: string; vat: boolean; fee: boolean; debit: string; credit: string; pairs: Pair[] }>();
    for (const p of g.pairs) {
        const vat = p.line === "vat";
        const fee = p.line === "fee";
        const key = `${vat ? "v" : fee ? "f" : "i"}|${p.debit}|${p.credit}`;
        const x = m.get(key) ?? { key, vat, fee, debit: p.debit, credit: p.credit, pairs: [] };
        x.pairs.push(p);
        m.set(key, x);
    }
    const rank = (x: { vat: boolean; fee: boolean }) => (x.vat ? 2 : x.fee ? 1 : 0);
    return [...m.values()].sort((a, b) => rank(a) - rank(b));
}

/** Main table (grouped by account): one row per invoice / account pair — read only; edits happen in the detail. */
function SummaryRows({ g, q, approved, onToggle, taxId, onDetail, ...rs }: RowState & { g: Group; q: string; approved: boolean; onToggle: () => void; taxId: string; onDetail: () => void }) {
    const { t } = useTranslation();
    const lock = lockedOf(rs.meta);
    const groups = summarize(g);
    const n = groups.length;
    const kw = fold(q.trim());
    return (
        <>
            {groups.map((x, i) => {
                const items = x.pairs.filter((p) => p.line === "item");
                const hit = kw ? items.filter((p) => fold(p.desc).includes(kw)).length : 0;
                const names = items.map((p) => p.desc);
                const content = x.fee
                    ? `${t("jn.fee.label")}: ${x.pairs.map((p) => p.desc).join(" · ")}`
                    : x.vat
                      ? `Thuế GTGT ${[...new Set(x.pairs.map((p) => rateText(p.vatRate)))].filter(Boolean).join(", ")}`
                      : items.length
                        ? null
                        : t("jn.whole_invoice");
                const fcy = x.pairs.reduce((a, p) => a + p.fcy, 0);
                const amt = x.pairs.reduce((a, p) => a + p.amount, 0);
                const ruled = x.pairs.some((p) => p.ruleId);
                const edited = x.pairs.some((p) => p.edited);
                return (
                    <tr key={x.key} className={cn("align-top hover:bg-brand-softer/30", !approved && "bg-wb-bg-sidebar/50", i === n - 1 && "border-b border-wb-table-border")} data-testid="jn-sum">
                        {i === 0 && (
                            <>
                                <td rowSpan={n} className="border-r border-wb-table-border/60 px-2 py-2 text-center"><div title={approved ? t("jn.approved") : t("jn.not_approved")}><Checkbox checked={approved} onChange={onToggle} disabled={lock} /></div></td>
                                <td rowSpan={n} className="px-2 py-2 tabular-nums">{fmtDate(g.date)}</td>
                                <td rowSpan={n} className="px-2 py-2"><DirTag d={g.direction} /></td>
                                <td rowSpan={n} className="px-2 py-2">
                                    <button type="button" onClick={onDetail} className="cursor-pointer text-left font-mono text-wb-12 font-semibold whitespace-nowrap hover:text-brand hover:underline"><Hl text={g.vno} q={q} /></button>
                                    {g.relVno && <div className="mt-0.5 text-wb-11 whitespace-nowrap text-brand" title={t(g.relKind === "adjust" ? "jn.rel.adjusts" : "jn.rel.replaces", { v: g.relVno })}>{g.relKind === "adjust" ? "ĐC" : "TT"} → <span className="font-mono">{g.relVno}</span></div>}
                                </td>
                                <td rowSpan={n} className="px-2 py-2"><PartnerCell g={g} q={q} /></td>
                                <td rowSpan={n} className="px-2 py-2"><InvStateCell m={rs.meta} /></td>
                                <td rowSpan={n} className="px-2 py-2"><StateCell g={g} rs={rs} /></td>
                            </>
                        )}
                        <td className="px-2 py-2">
                            <button type="button" onClick={onDetail} className="block w-full cursor-pointer text-left" title={names.length ? names.map((nm, k) => `${k + 1}. ${nm}`).join("\n") : undefined} data-testid="jn-sum-content">
                                {content ? (
                                    <span className={cn("text-wb-13", x.vat ? "text-wb-ntrl-7" : "text-wb-ntrl-6")}>{content}</span>
                                ) : (
                                    <>
                                        <span className="text-wb-12 font-semibold text-wb-ntrl-8">{t("jn.sum_lines", { n: items.length })}</span>
                                        {hit > 0 && <span className="ml-1.5 rounded bg-yellow-200 px-1 text-wb-11">{t("jn.sum_hit", { n: hit })}</span>}
                                        <span className="line-clamp-1 text-wb-12 text-wb-ntrl-6">{names.slice(0, 3).join(" · ")}{names.length > 3 ? " …" : ""}</span>
                                    </>
                                )}
                            </button>
                        </td>
                        <td className="px-2 py-2"><AccView a={x.debit} taxId={taxId} tone="debit" /></td>
                        <td className="px-2 py-2">
                            <AccView a={x.credit} taxId={taxId} tone="credit" />
                            <span className="ml-1 inline-flex gap-0.5 align-middle">{ruled && <Zap className="size-3 text-wb-status-approved-text" aria-label="rule" />}{edited && <span className="text-wb-11 text-wb-warn-text" title={t("jn.edited")}>✎</span>}</span>
                        </td>
                        {i === 0 && <td rowSpan={n} className="px-2 py-2"><CurBadge cur={g.cur} /></td>}
                        {i === 0 && <td rowSpan={n} className="px-2 py-2 text-right text-wb-12 tabular-nums">{g.cur === "VND" ? <span className="text-wb-ntrl-5">1</span> : g.rate == null ? <span className="font-semibold text-wb-status-rejected-text">{t("jn.fx_missing")}</span> : fmtRate(g.rate)}</td>}
                        <td className="px-2 py-2 text-right tabular-nums text-wb-ntrl-8">{fmtFcy(fcy, g.cur)}</td>
                        <td className="px-2 py-2 text-right font-semibold tabular-nums">{g.rate == null ? <span className="text-wb-12 text-wb-status-rejected-text">{t("jn.fx_missing_short")}</span> : fmtMoney(amt)}</td>
                        {i === 0 && <td rowSpan={n} className="px-2 py-2 text-right"><Button variant="brand" size="wb-sm" onClick={onDetail} data-testid="jn-detail">{t("jn.detail")}</Button></td>}
                    </tr>
                );
            })}
        </>
    );
}

function DirTag({ d }: { d: Direction }) {
    const { t } = useTranslation();
    return <span className={cn("inline-block rounded px-1.5 py-0.5 text-wb-11 font-semibold whitespace-nowrap", d === "purchase" ? "bg-brand-softer text-brand" : "bg-wb-status-approved-bg text-wb-status-approved-text")} data-testid="jn-dir">{t(`dir.${d}`)}</span>;
}

/** Partner: name · MST. */
function PartnerCell({ g, q }: { g: Group; q: string }) {
    const { t } = useTranslation();
    return (
        <div className="min-w-[210px]" data-testid="jn-partner">
            <div className="line-clamp-2 leading-tight font-semibold" title={g.partnerName}><Hl text={g.partnerName} q={q} /></div>
            <div className="mt-0.5 font-mono text-wb-12 text-wb-ntrl-7">{t("jn.mst.label")}: <Hl text={g.partnerTaxId} q={q} /></div>
        </div>
    );
}

/** Invoice status (as on the invoice screens) + the related invoice. */
function InvStateCell({ m }: { m: VoucherMeta }) {
    const { t } = useTranslation();
    return (
        <div className="flex flex-col items-start gap-1" data-testid="jn-inv-state" data-st={m.invStatus}>
            <StatusPill label={t(`status.${m.invStatus}`)} variant={INV_ST_VARIANT[m.invStatus]} size="sm" />
            {m.related && <span className="font-mono text-wb-11 text-wb-ntrl-6" title={t("jn.c.inv_rel")}>↔ {m.related.symbol}-{num(m.related.number)}</span>}
        </div>
    );
}

/** Processing status: approval / exported · VAT reconciliation · automatic or to check · hand-edited · actions. */
/** Exported for component tests (voucher header state cell). */
export function StateCell({ g, rs, full }: { g: Group; rs: RowState; full?: boolean }) {
    const { t } = useTranslation();
    const m = rs.meta;
    return (
        <div className="flex min-w-[158px] flex-wrap items-center gap-1" data-testid="jn-state">
            <StatusBadge meta={m} />
            <VatChip st={m.vat.status} />
            {m.origExported && <span className={cn(PILL, "bg-wb-status-rejected-bg text-wb-status-rejected-text")} title={t("jn.rel.orig_exported_tip")} data-testid="jn-orig-exported">⚠ {t("jn.rel.orig_exported")}</span>}
            {m.totalBad && <span className={cn(PILL, "bg-wb-status-rejected-bg text-wb-status-rejected-text")} title={t("jn.total_bad_tip")} data-testid="jn-total-bad">⚠ {t("jn.total_bad")}</span>}
            {m.invalidAccounts.length > 0 && <span className={cn(PILL, "bg-wb-status-rejected-bg text-wb-status-rejected-text")} title={m.invalidAccounts.join(", ")} data-testid="jn-invalid">⚠ {t("jn.f.st.invalid")}</span>}
            {g.ruleId ? (
                <span className={cn(PILL, "bg-wb-status-approved-bg text-wb-status-approved-text")}><Zap className="size-3" />{t("jn.tag_auto")}</span>
            ) : g.ruleSome ? (
                <span className={cn(PILL, "bg-wb-status-approved-bg/60 text-wb-status-approved-text")}><Zap className="size-3" />{t("jn.tag_auto_part")}</span>
            ) : (
                <span className={cn(PILL, "font-medium text-wb-ntrl-6 ring-1 ring-inset ring-wb-border-sidebar")}>{t("jn.tag_check")}</span>
            )}
            <span className="rounded bg-white px-1.5 py-0.5 text-wb-11 text-wb-ntrl-6 ring-1 ring-wb-border-sidebar" data-testid="jn-kind">{t(`jn.kind.${g.caseKey}`)}</span>
            {g.edited && <span className={cn(PILL, "bg-wb-warn-bg text-wb-warn-text")}>{t("jn.edited")}</span>}
            {m.status === "exported" && (m.exportedAt || m.exportFmt) && <span className="w-full text-wb-11 leading-4 text-wb-ntrl-6" data-testid="jn-exported-info">{exportedInfo(t, m.exportedAt, m.exportFmt)}</span>}
            {full ? <RowActions {...rs} /> : (m.status === "exported" || m.srcChanged) && <RowActions {...rs} noRepropose />}
        </div>
    );
}

/** VAT reconciliation: match / rounding difference / ⚠ abnormal difference. */
function VatChip({ st }: { st?: VatStatus }) {
    const { t } = useTranslation();
    if (!st) return null;
    const cls = st === "match" ? "bg-wb-status-approved-bg/60 text-wb-status-approved-text" : st === "round" ? "bg-wb-warn-bg text-wb-warn-text" : "bg-wb-status-rejected-bg text-wb-status-rejected-text";
    return <span className={cn(PILL, cls)} title={t(`jn.vat.st_tip.${st}`)} data-testid="jn-vat-chip" data-st={st}>{t(`jn.vat.st.${st}`)}</span>;
}

/** "Reconcile totals": per rate (XML LTSuat ↔ Σ lines) + invoice totals; choose the source when abnormal. */
export function VatRecon({ chk, cur, lock, onSrc }: { chk: VatCheck; cur: string; lock: boolean; onSrc: (s: VatSrc) => void }) {
    const { t } = useTranslation();
    const m = (v: number | null) => (v == null ? "—" : fmtFcy(v, cur));
    const ok = (b: boolean | null) => (b == null ? <span className="text-wb-ntrl-5">—</span> : b ? <span className="font-semibold text-wb-status-approved-text">✓</span> : <span className="font-semibold text-wb-status-rejected-text">✗</span>);
    const diff = (a: number | null, b: number) => (a == null ? null : Math.round((a - b) / chk.unit) * chk.unit);
    const th = "px-2 py-1.5 text-left text-wb-12 font-semibold whitespace-nowrap text-wb-ntrl-7";
    const td = "px-2 py-1 tabular-nums";
    const T = chk.totals;
    return (
        <div className={cn("rounded-md p-3 ring-1", chk.status === "abnormal" ? "bg-wb-status-rejected-bg/30 ring-wb-status-rejected-text/30" : "bg-wb-bg-sidebar/50 ring-wb-table-border")} data-testid="jd-recon">
            <div className="mb-2 text-wb-12 text-wb-ntrl-6">{t(`jn.vat.basis.${chk.basis}`)}</div>
            <div className="flex flex-wrap items-start gap-6">
                <table className="text-wb-13" data-testid="jd-recon-rates">
                    <thead>
                        <tr className="border-b border-wb-table-border">
                            <th className={th}>{t("jn.vat.r.rate")}</th>
                            <th className={cn(th, "text-right")}>{t("jn.vat.r.base_xml")}</th>
                            <th className={cn(th, "text-right")}>{t("jn.vat.r.base_lines")}</th>
                            <th className={cn(th, "text-right")}>{t("jn.vat.r.tax_xml")}</th>
                            <th className={cn(th, "text-right")}>{t("jn.vat.r.tax_calc")}</th>
                            <th className={cn(th, "text-right")}>{t("jn.vat.r.diff")}</th>
                            <th className={cn(th, "text-right")}>{t("jn.vat.r.used")}</th>
                            <th className={th} />
                        </tr>
                    </thead>
                    <tbody>
                        {chk.rates.map((r) => {
                            const d = diff(r.taxXml, r.taxCalc);
                            return (
                                <tr key={r.rate} className="border-b border-wb-table-border/50" data-testid="jd-recon-rate">
                                    <td className={td}>{r.rate || "—"} <span className="text-wb-11 text-wb-ntrl-5">({t("jn.vat.r.n", { n: r.lines })})</span></td>
                                    <td className={cn(td, "text-right")}>{m(r.baseXml)}</td>
                                    <td className={cn(td, "text-right", r.baseXml != null && Math.abs(r.baseXml - r.baseLines) > chk.unit / 2 && "font-semibold text-wb-status-rejected-text")}>{m(r.baseLines)}</td>
                                    <td className={cn(td, "text-right")}>
                                        {m(r.taxXml)}
                                        {r.taxXml != null && r.taxPct != null && Math.abs(r.taxXml - r.taxPct) > chk.unit && (
                                            <span className="ml-1 cursor-help text-wb-status-rejected-text" title={t("jn.vat.xml_self", { v: m(r.taxPct) })} data-testid="jd-recon-xml-self">⚠</span>
                                        )}
                                    </td>
                                    <td className={cn(td, "text-right")}>{m(r.taxCalc)}</td>
                                    <td className={cn(td, "text-right", d ? (r.status === "abnormal" ? "font-semibold text-wb-status-rejected-text" : "text-wb-warn-text") : "text-wb-ntrl-5")}>{d == null ? "—" : d === 0 ? "0" : `${d > 0 ? "+" : "−"}${fmtFcy(Math.abs(d), cur)}`}</td>
                                    <td className={cn(td, "text-right font-semibold")}>{m(r.used)}</td>
                                    <td className="px-2 py-1"><VatChip st={r.status} /></td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
                <table className="text-wb-13" data-testid="jd-recon-totals">
                    <thead>
                        <tr className="border-b border-wb-table-border">
                            <th className={th}>{t("jn.vat.t.item")}</th>
                            <th className={cn(th, "text-right")}>{t("jn.vat.t.xml")}</th>
                            <th className={cn(th, "text-right")}>{t("jn.vat.t.lines")}</th>
                            <th className={th} />
                        </tr>
                    </thead>
                    <tbody>
                        <tr className="border-b border-wb-table-border/50"><td className={td}>{t("jn.vat.t.base")} <span className="font-mono text-wb-11 text-wb-ntrl-5">TgTCThue</span></td><td className={cn(td, "text-right")}>{m(T.baseXml)}</td><td className={cn(td, "text-right")}>{m(T.baseLines)}</td><td className="px-2">{ok(T.okBase)}</td></tr>
                        <tr className="border-b border-wb-table-border/50"><td className={td}>{t("jn.vat.t.tax")} <span className="font-mono text-wb-11 text-wb-ntrl-5">TgTThue</span></td><td className={cn(td, "text-right")}>{m(T.taxXml)}</td><td className={cn(td, "text-right")}>{m(T.taxUsed)}</td><td className="px-2">{ok(T.okTax)}</td></tr>
                        {T.fees !== 0 && <tr className="border-b border-wb-table-border/50"><td className={td}>{t("jn.fee.label")} <span className="font-mono text-wb-11 text-wb-ntrl-5">DSLPhi</span></td><td className={cn(td, "text-right")}>{m(T.fees)}</td><td className={cn(td, "text-right")}>{m(T.fees)}</td><td className="px-2">{ok(true)}</td></tr>}
                        <tr className="border-b border-wb-table-border/50"><td className={td}>{t("jn.vat.t.total")} <span className="font-mono text-wb-11 text-wb-ntrl-5">TgTTTBSo</span></td><td className={cn(td, "text-right")}>{m(T.totalXml)}</td><td className={cn(td, "text-right")}>{m(T.baseXml + T.taxXml + T.fees)}</td><td className="px-2">{ok(T.okTotal)}</td></tr>
                        <tr data-testid="jd-recon-sum"><td className={td}>{t("jn.vat.t.sum")} <span className="font-mono text-wb-11 text-wb-ntrl-5">LTSuat</span></td><td className={td} /><td className={td} /><td className="px-2">{ok(T.okSum)}</td></tr>
                    </tbody>
                </table>
            </div>
            {chk.status === "round" && <div className="mt-2 text-wb-12 text-wb-ntrl-7">{t("jn.vat.round_note")}</div>}
            {chk.status === "abnormal" && (
                <div className="mt-2 flex flex-wrap items-center gap-3 text-wb-12" data-testid="jd-vat-src">
                    <AlertTriangle className="size-4 text-wb-status-rejected-text" />
                    <span className="font-medium text-wb-status-rejected-text">{t("jn.vat.abn_note")}</span>
                    <span className="font-semibold">{t("jn.vat.src")}:</span>
                    {(["xml", "calc"] as const).map((s) => (
                        <label key={s} className={cn("inline-flex items-center gap-1", lock ? "cursor-default opacity-60" : "cursor-pointer")}>
                            <input type="radio" name="vatsrc" checked={chk.src === s} disabled={lock} onChange={() => onSrc(s)} data-testid={`jd-vat-src-${s}`} />
                            {t(`jn.vat.src_${s}`)}
                        </label>
                    ))}
                </div>
            )}
        </div>
    );
}

/** VAT summary strip — always visible above the item lines. */
function VatStrip({ chk, cur, open, onToggle }: { chk: VatCheck; cur: string; open: boolean; onToggle: () => void }) {
    const { t } = useTranslation();
    const m = (v: number | null) => (v == null ? "—" : fmtFcy(v, cur));
    const T = chk.totals;
    const ok = (b: boolean) => (b ? <span className="font-semibold text-wb-status-approved-text">✓</span> : <span className="font-semibold text-wb-status-rejected-text">✗</span>);
    const tone = chk.status === "abnormal" ? "bg-wb-status-rejected-bg/40 ring-wb-status-rejected-text/30" : chk.status === "round" ? "bg-wb-warn-bg/50 ring-wb-warn-text/20" : "bg-wb-status-approved-bg/40 ring-wb-status-approved-text/20";
    return (
        <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md px-3 py-2 text-wb-12 ring-1", tone)} data-testid="jd-vat-strip">
            <span className="flex items-center gap-1.5 text-wb-13 font-semibold">{t("jn.vat.recon")} <VatChip st={chk.status} /></span>
            {chk.rates.filter((r) => r.lines > 0 || r.taxXml != null).map((r) => {
                const d = r.taxXml == null ? null : Math.round((r.taxXml - r.taxCalc) / chk.unit) * chk.unit;
                return (
                    <span key={r.rate} className="tabular-nums" data-testid="jd-strip-rate">
                        <b>{r.rate || "—"}</b>: {t("jn.vat.s.xml")} {m(r.taxXml)} · {t("jn.vat.s.calc")} {m(r.taxCalc)}
                        {d ? <b className={cn("ml-1", r.status === "abnormal" ? "text-wb-status-rejected-text" : "text-wb-warn-text")}>({d > 0 ? "+" : "−"}{fmtFcy(Math.abs(d), cur)})</b> : null}
                    </span>
                );
            })}
            <span className="tabular-nums">{t("jn.vat.s.tax")} {m(T.taxXml)} / {m(T.taxUsed)} {ok(T.okTax)}</span>
            <span className="tabular-nums">{t("jn.vat.s.base")} {ok(T.okBase)}</span>
            {T.fees !== 0 && <span className="tabular-nums" data-testid="jd-strip-fee">{t("jn.fee.label")} {m(T.fees)}</span>}
            <span className="tabular-nums" title={t("jn.vat.t.total")}>{t("jn.vat.s.total")} {ok(T.okTotal)}</span>
            <button type="button" onClick={onToggle} className="ml-auto inline-flex cursor-pointer items-center gap-1 font-medium text-brand hover:underline" data-testid="jd-recon-toggle">
                {open ? t("jn.vat.s.hide") : t("jn.vat.s.show")}
                <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
            </button>
        </div>
    );
}

/** Read-only account (number + name on hover; red ring when not postable). */
function AccView({ a, taxId, tone }: { a: string; taxId: string; tone: "debit" | "credit" }) {
    const { t } = useTranslation();
    const st = postable(taxId, a);
    return (
        <span className={cn("inline-block rounded px-1.5 py-0.5 font-mono text-wb-13 font-semibold", tone === "debit" ? "bg-brand-softer text-brand" : "bg-wb-status-approved-bg text-wb-status-approved-text", st !== "ok" && "ring-2 ring-wb-status-rejected-text/60")} title={st === "ok" ? `${a} · ${accName(taxId, a)}` : t(`jn.acc_${st}`)} data-testid="jn-acc-view">
            {a || "—"}
        </span>
    );
}

/**
 * Voucher detail (centre dialog): account per item line, goods / service class, exchange rate, approve; select lines →
 * one account; previous / next, "Approve & open next".
 */
function VoucherDetail({ g, idx, total, q, taxId, accList, pd, edits, onEdit, approved, rs, busy, learn, onLearnSave, onLearnSkip, onToggle, onClose, onPrev, onNext, onApproveNext, onBulkLines }: {
    g: Group; idx: number; total: number; q: string; taxId: string; accList: AccList; pd: PostingDefaults; edits: EditMap; onEdit: (t: Line["targets"], v: string) => void; approved: boolean; rs: RowState; busy: boolean;
    learn: { e: JournalEntry; acc: string } | null; onLearnSave: () => void; onLearnSkip: () => void;
    onToggle: () => void; onClose: () => void; onPrev?: () => void; onNext?: () => void; onApproveNext: () => void; onBulkLines: (ids: string[]) => void;
}) {
    const { t } = useTranslation();
    const meta = rs.meta;
    const lock = lockedOf(meta);
    const [lf, setLf] = useState("");
    const [sel, setSel] = useState<Set<string>>(new Set());
    const chk = meta.vat;
    const [reconOpen, setReconOpen] = useState(chk.status === "abnormal");
    const [stamp, setStamp] = useState(g.invId);
    if (stamp !== g.invId) {
        setStamp(g.invId);
        setSel(new Set());
        setLf("");
        setReconOpen(chk.status === "abnormal");
    }
    useEffect(() => {
        const h = (e: KeyboardEvent) => {
            const tag = (e.target as HTMLElement)?.tagName;
            if (tag === "INPUT" || tag === "TEXTAREA") return;
            if (e.altKey && e.key === "ArrowLeft" && onPrev) onPrev();
            if (e.altKey && e.key === "ArrowRight" && onNext) onNext();
        };
        window.addEventListener("keydown", h);
        return () => window.removeEventListener("keydown", h);
    }, [onPrev, onNext]);
    const fc = g.cur !== "VND";
    const byId = new Map(g.pairs.map((p) => [p.id, p]));
    const main = g.pairs.filter((p) => p.line === "main");
    const vats = g.pairs.filter((p) => p.line === "vat");
    const feeRows = g.pairs.filter((p) => p.line === "fee");
    const fl = fold(lf.trim());
    const rows = meta.items.map((it) => ({ it, p: it.entryId ? byId.get(it.entryId) : undefined })).filter((r) => !fl || fold(r.it.name).includes(fl));
    const selectable = rows.filter((r) => r.p && !lock).map((r) => r.p!.id);
    const allSel = selectable.length > 0 && selectable.every((id) => sel.has(id));
    const posted = meta.items.filter((it) => it.entryId).length;
    const th = "sticky top-0 z-10 bg-wb-bg-sidebar px-2 py-2 text-left text-wb-12 font-semibold whitespace-nowrap text-wb-ntrl-8";
    const td = "px-2 py-1 align-middle";
    const m = (v: number) => fmtFcy(v, g.cur);
    const sum = g.pairs.reduce((a, p) => a + p.amount, 0);
    const vl = new Map(chk.lines.map((l) => [l.seq, l]));
    const hasVat = chk.lines.some((l) => ratePct(l.rate) > 0) || chk.rates.some((r) => r.taxXml);
    const accCell = (p: Pair, side: "debit" | "credit") => <AccInput id={p.id} side={side} value={p[side]} edits={edits} onEdit={onEdit} taxId={taxId} accList={accList} pd={pd} disabled={lock} direction={g.direction} />;
    return (
        <Modal
            open
            onClose={onClose}
            width="min(1440px, 96vw)"
            bodyClassName="p-0"
            title={
                <span className="flex flex-wrap items-center gap-2 text-wb-15">
                    <span className="font-mono">{g.vno}</span>
                    <DirTag d={g.direction} />
                    <span className="font-semibold">{g.partnerName}</span>
                    <span className="font-mono text-wb-12 font-normal text-wb-ntrl-6">{g.partnerTaxId}</span>
                    {idx >= 0 && <span className="text-wb-12 font-normal text-wb-ntrl-5">· {t("jn.d.pos", { i: idx + 1, n: total })}</span>}
                </span>
            }
            footer={
                <div className="flex w-full flex-wrap items-center gap-2">
                    <Button variant="neutral" disabled={!onPrev} onClick={onPrev} data-testid="jd-prev">← {t("jn.d.prev")}</Button>
                    <Button variant="neutral" disabled={!onNext} onClick={onNext} data-testid="jd-next">{t("jn.d.next")} →</Button>
                    <span className="text-wb-11 text-wb-ntrl-5">{t("jn.d.keys")}</span>
                    <span className="ml-auto" />
                    <Button variant="neutral" onClick={onClose}>{t("common.close")}</Button>
                    <Button variant="primary" disabled={lock || busy} onClick={onApproveNext} data-testid="jd-approve-next">{approved ? t("jn.d.next_only") : t("jn.d.approve_next")}</Button>
                </div>
            }
        >
            <div className="flex flex-col gap-3 p-5" data-testid="jn-detail-modal">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-md bg-wb-bg-sidebar px-3 py-2 text-wb-13">
                    <span>{t("jn.l.doc_date")}: <b>{fmtDate(g.date)}</b></span>
                    <span>HĐ <b>{g.number}</b> · <span className="font-mono text-wb-12">{meta.templateNo}{meta.symbol}</span></span>
                    {g.relVno && <span className="rounded bg-brand-softer px-1.5 py-0.5 text-wb-12 text-brand ring-1 ring-brand/20" data-testid="jd-rel">{t(g.relKind === "adjust" ? "jn.rel.adjusts" : "jn.rel.replaces", { v: g.relVno })}</span>}
                    <span className="flex items-center gap-1.5">{t("jn.c.cur")}: <CurBadge cur={g.cur} /></span>
                    {fc && <span className="flex items-center gap-1.5">{t("jn.c.rate")}: <RateInput g={g} lock={lock} rateEdited={meta.rateEdited} onRate={rs.onRate} /></span>}
                    <span className="flex items-center gap-2"><Checkbox checked={approved} onChange={onToggle} disabled={lock} /><StatusBadge meta={meta} /><VatChip st={chk.status} /></span>
                    <span className="ml-auto flex flex-wrap items-center gap-3 text-wb-12">
                        {!lock && <button type="button" className="cursor-pointer font-medium text-brand hover:underline" onClick={rs.onBulk} data-testid="jd-bulk-inv">{t("jn.bulk_inv")}</button>}
                        {!lock && <button type="button" className="inline-flex cursor-pointer items-center gap-1 font-medium text-brand hover:underline" onClick={rs.onRepropose}><RotateCcw className="size-3" />{t("jn.repropose")}</button>}
                        <RowActions {...rs} noRepropose />
                    </span>
                </div>
                {meta.ext.listNo && <div className="flex items-center gap-2 rounded-md bg-wb-warn-bg px-3 py-2 text-wb-13 text-wb-warn-text" data-testid="jd-ext-list"><AlertTriangle className="size-4 shrink-0" />{t("jn.ext.list", { no: meta.ext.listNo, d: "—" })}</div>}
                {(meta.ext.nonTaxable !== 0 || meta.ext.other !== 0) && <div className="flex items-center gap-2 rounded-md bg-wb-warn-bg px-3 py-2 text-wb-13 text-wb-warn-text" data-testid="jd-ext-other"><AlertTriangle className="size-4 shrink-0" />{t("jn.ext.other", { a: m(meta.ext.nonTaxable), b: m(meta.ext.other) })}</div>}
                {hasVat && <VatStrip chk={chk} cur={g.cur} open={reconOpen} onToggle={() => setReconOpen((o) => !o)} />}
                {hasVat && reconOpen && <VatRecon chk={chk} cur={g.cur} lock={lock} onSrc={rs.onVatSrc} />}
                {learn && <LearnBar learn={learn} onSkip={onLearnSkip} onSave={onLearnSave} testId="jd-learn" />}
                {meta.items.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                        <SearchInput value={lf} onChange={setLf} placeholder={t("jn.d.filter_ph")} className="md:w-[300px]" />
                        <span className="text-wb-12 text-wb-ntrl-6">{t("jn.d.n_items", { n: meta.items.length, p: posted })}</span>
                        {sel.size > 0 && <Button variant="brand" size="wb-sm" onClick={() => onBulkLines([...sel])} data-testid="jd-bulk-sel">{t("jn.d.bulk_sel", { n: sel.size })}</Button>}
                    </div>
                )}
                <div className={cn("custom-scrollbar overflow-auto rounded-md ring-1 ring-wb-table-border", reconOpen ? "max-h-[34vh]" : "max-h-[52vh]")}>
                    <table className="w-full min-w-[1200px] border-collapse text-wb-13" data-testid="jd-table">
                        <thead>
                            <tr>
                                <th className={cn(th, "w-[36px]")}>{selectable.length > 0 && <Checkbox checked={allSel} onChange={() => setSel(allSel ? new Set() : new Set(selectable))} />}</th>
                                <th className={cn(th, "w-[40px]")}>#</th>
                                <th className={cn(th, "min-w-[260px]")}>{t("it.c.name")}</th>
                                <th className={th}>{t("jn.d.cls")}</th>
                                <th className={th}>{t("it.c.unit")}</th>
                                <th className={cn(th, "text-right")}>{t("it.c.qty")}</th>
                                <th className={cn(th, "text-right")}>{t("it.c.price")}</th>
                                <th className={cn(th, "text-right")}>{t("it.c.amount")}{fc && ` (${g.cur})`}</th>
                                <th className={cn(th, "text-right")}>{t("it.c.vat_rate")}</th>
                                <th className={cn(th, "text-right")} title={t("jn.vat.calc_tip")}>{t("jn.vat.calc")}</th>
                                <th className={cn(th, "text-right")} title={t("jn.vat.used_tip")}>{t("jn.vat.used")}</th>
                                {fc && <th className={cn(th, "text-right")}>{t("jn.c.amount_vnd")}</th>}
                                <th className={th}>{t("jn.c.debit")}</th>
                                <th className={th}>{t("jn.c.credit")}</th>
                                <th className={th}>{t("jn.d.why")}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {main.map((p) => (
                                <tr key={p.id} className="border-t border-wb-table-border">
                                    <td className={td} />
                                    <td className={td} />
                                    <td className={td} colSpan={5}><span className="text-wb-ntrl-7">{t("jn.whole_invoice")}</span></td>
                                    <td className={cn(td, "text-right tabular-nums")}>{m(p.fcy)}</td>
                                    <td className={td} />
                                    <td className={td} />
                                    <td className={td} />
                                    {fc && <td className={cn(td, "text-right tabular-nums")}>{fmtMoney(p.amount)}</td>}
                                    <td className={td}>{accCell(p, "debit")}</td>
                                    <td className={td}>{accCell(p, "credit")}</td>
                                    <td className={cn(td, "text-wb-11 text-wb-ntrl-6")}>{whyOf(t, p, rs.ruleNo)}</td>
                                </tr>
                            ))}
                            {rows.map(({ it, p }) => {
                                const v = vl.get(it.seq);
                                return (
                                    <tr key={it.seq} className={cn("border-t border-wb-table-border", !p && "text-wb-ntrl-5", p && sel.has(p.id) && "bg-brand-softer/50")} data-testid="jd-row">
                                        <td className={td}>
                                            {p && !lock && (
                                                <Checkbox
                                                    checked={sel.has(p.id)}
                                                    onChange={() => setSel((c) => {
                                                        const s = new Set(c);
                                                        if (s.has(p.id)) s.delete(p.id);
                                                        else s.add(p.id);
                                                        return s;
                                                    })}
                                                />
                                            )}
                                        </td>
                                        <td className={cn(td, "text-wb-12 text-wb-ntrl-5")}>{it.seq}</td>
                                        <td className={td}>
                                            <span className="line-clamp-2" title={it.name}><Hl text={it.name} q={lf || q} /></span>
                                            {it.code && <span className="font-mono text-wb-11 text-wb-ntrl-5" title={t("jn.ext.code")}>{it.code}</span>}
                                        </td>
                                        <td className={td}>
                                            {!p ? (
                                                <span className="rounded bg-wb-bg-sidebar px-1 text-wb-11">{it.kind === "promo" ? t("it.kind.promo") : it.kind === "note" ? t("it.kind.note") : t("jn.d.zero")}</span>
                                            ) : p.itemKind === "discount" ? (
                                                <span className="rounded bg-wb-status-rejected-bg px-1 text-wb-11 font-semibold text-wb-status-rejected-text">{t("jn.cls_short.discount")}</span>
                                            ) : (
                                                <ClsButton p={p} lock={lock} onCls={rs.onCls} />
                                            )}
                                        </td>
                                        <td className={td}>{it.unit}</td>
                                        <td className={cn(td, "text-right tabular-nums")}>{it.kind === "note" ? "" : fmtQty(it.qty || 0)}</td>
                                        <td className={cn(td, "text-right tabular-nums")}>{it.kind === "note" ? "" : fmtPrice(it.price, g.cur)}</td>
                                        <td className={cn(td, "text-right tabular-nums")}>
                                            {v?.qtyWarn && <span className="mr-1 cursor-help text-wb-warn-text" title={t("jn.vat.qty_warn", { v: m(it.qty * it.price) })} data-testid="jd-qty-warn">⚠</span>}
                                            {p ? m(p.fcy) : m(it.amount)}
                                        </td>
                                        <td className={cn(td, "text-right")}>{it.kind === "note" ? "" : rateText(it.rate)}</td>
                                        <td className={cn(td, "text-right tabular-nums text-wb-ntrl-6")} data-testid="jd-vat-calc">{v && ratePct(v.rate) > 0 ? m(v.calc) : ""}</td>
                                        <td className={cn(td, "text-right tabular-nums")} data-testid="jd-vat-used">
                                            {v && ratePct(v.rate) > 0 && (
                                                <>
                                                    {v.adj !== 0 && (
                                                        <span className={cn("mr-1 rounded px-1 text-wb-11 font-semibold", chk.status === "abnormal" ? "bg-wb-status-rejected-bg text-wb-status-rejected-text" : "bg-wb-warn-bg text-wb-warn-text")} title={v.xml != null && v.alloc === v.xml ? t("jn.vat.adj_xml_line") : chk.status === "abnormal" ? t("jn.vat.adj_dump") : t("jn.vat.adj_round")} data-testid="jd-vat-adj">
                                                            {v.adj > 0 ? "+" : "−"}{m(Math.abs(v.adj))}
                                                        </span>
                                                    )}
                                                    <span className="font-medium">{m(v.alloc)}</span>
                                                </>
                                            )}
                                        </td>
                                        {fc && <td className={cn(td, "text-right tabular-nums")}>{p ? (g.rate == null ? "—" : fmtMoney(p.amount)) : ""}</td>}
                                        <td className={td}>{p ? accCell(p, "debit") : <span className="text-wb-11">{t("jn.not_posted")}</span>}</td>
                                        <td className={td}>{p && accCell(p, "credit")}</td>
                                        <td className={cn(td, "text-wb-11")}>{p && <span className={p.edited ? "font-medium text-wb-warn-text" : p.ruleId ? "text-wb-status-approved-text" : "text-wb-ntrl-6"}>{p.ruleId && !p.edited && <Zap className="mr-0.5 inline size-3" />}{whyOf(t, p, rs.ruleNo)}</span>}</td>
                                    </tr>
                                );
                            })}
                            {feeRows.map((p) => (
                                <tr key={p.id} className="border-t border-wb-table-border bg-wb-warn-bg/30" data-testid="jd-fee">
                                    <td className={td} />
                                    <td className={td}><span className="rounded bg-wb-warn-bg px-1 text-wb-11 font-semibold text-wb-warn-text ring-1 ring-wb-warn-border">{t("jn.fee.short")}</span></td>
                                    <td className={cn(td, "font-medium text-wb-ntrl-8")} colSpan={5}>{p.desc}</td>
                                    <td className={cn(td, "text-right tabular-nums")}>{m(p.fcy)}</td>
                                    <td className={cn(td, "text-right text-wb-11 text-wb-ntrl-6")}>{t("jn.fee.no_vat")}</td>
                                    <td className={td} />
                                    <td className={cn(td, "text-right tabular-nums text-wb-ntrl-6")}>0</td>
                                    {fc && <td className={cn(td, "text-right tabular-nums")}>{g.rate == null ? "—" : fmtMoney(p.amount)}</td>}
                                    <td className={td}>{accCell(p, "debit")}</td>
                                    <td className={td}>{accCell(p, "credit")}</td>
                                    <td className={cn(td, "text-wb-11 text-wb-ntrl-6")}>{p.edited ? t("jn.why_manual") : t(g.direction === "purchase" ? "jn.fee.why_buy" : "jn.fee.why_sell")}</td>
                                </tr>
                            ))}
                            {vats.map((p) => (
                                <tr key={p.id} className="border-t-2 border-wb-table-border bg-wb-bg-sidebar/40">
                                    <td className={td} />
                                    <td className={td} />
                                    <td className={cn(td, "font-medium text-wb-ntrl-8")} colSpan={5}>{p.desc}</td>
                                    <td className={cn(td, "text-right tabular-nums")}>{m(p.fcy)}</td>
                                    <td className={td} />
                                    <td className={td} />
                                    <td className={cn(td, "text-right font-medium tabular-nums")}>{m(p.fcy)}</td>
                                    {fc && <td className={cn(td, "text-right tabular-nums")}>{g.rate == null ? "—" : fmtMoney(p.amount)}</td>}
                                    <td className={td}>{accCell(p, "debit")}</td>
                                    <td className={td}>{accCell(p, "credit")}</td>
                                    <td className={cn(td, "text-wb-11 text-wb-ntrl-6")}>{p.edited ? t("jn.why_manual") : t("jn.d.vat_why")}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                <div className="flex flex-wrap items-start gap-4">
                    <div className="flex-1 text-wb-12 text-wb-ntrl-6">{t("jn.d.note")}</div>
                    <table className="text-wb-13" data-testid="jd-sum">
                        <tbody>
                            {summarize(g).map((x) => (
                                <tr key={x.key}>
                                    <td className="py-0.5 pr-3 text-wb-12 text-wb-ntrl-6">{x.vat ? t("jn.d.sum_vat") : x.fee ? t("jn.fee.label") : t("jn.d.sum_items", { n: x.pairs.length })}</td>
                                    <td className="py-0.5 pr-2 font-mono font-semibold text-brand">{x.debit}</td>
                                    <td className="py-0.5 pr-3 font-mono font-semibold text-wb-status-approved-text">{x.credit}</td>
                                    <td className="py-0.5 text-right tabular-nums">{fmtMoney(x.pairs.reduce((a, p) => a + p.amount, 0))}</td>
                                </tr>
                            ))}
                            <tr className="border-t border-wb-table-border font-semibold"><td className="py-1 pr-3" colSpan={3}>{t("jn.total")}</td><td className="py-1 text-right tabular-nums">{fmtMoney(sum)}</td></tr>
                        </tbody>
                    </table>
                </div>
            </div>
        </Modal>
    );
}

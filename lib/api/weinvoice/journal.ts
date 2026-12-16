"use client";
/*
 * Tự động hạch toán (UI Spec v1.2 §3.9, §3.13–3.15) — record docs/features/weinvoice/weinvoice-auto-journal-v1-2-2026-12-02.md.
 *
 * API only (backend record `weinvoice-auto-journal-v1-2-2026-12-02`, we-scraping-api), base `/companies/{mst}/journal`:
 *   POST /open {from, to, includeCashRegister}            → JournalView (period vouchers; missing ones saved as Nháp)
 *   POST /reprocess {from, to, includeCashRegister, mode, invIds} → {count}
 *   PUT  /vouchers/{invId}/entries/{entryId} {side, account}   → VoucherView   (blank account = back to the proposal)
 *   PUT  /vouchers/{invId}/entries/{entryId}/class {cls}       → VoucherView
 *   PUT  /vouchers/{invId}/rate {rate} · PUT …/vat-source {src} · POST …/unlock → VoucherView · DELETE /vouchers/{invId}
 *   POST /vouchers/status {invIds, status} · POST /vouchers/bulk-account {targets, side, account} → {count}
 *   GET|POST /rules · PUT /rules/{id}/enabled · POST /rules/{id}/move {delta} · POST /rules/{id}/duplicate · DELETE /rules/{id}
 *   POST /export {from, to, format: listing|general|fast|misa, invIds} → file (xlsx / zip), header X-Voucher-Count
 *
 * The server proposes, stores and exports; this module keeps the open period in a cache the screen reads
 * synchronously (`useJournal`) and turns the saved vouchers into the flat entry rows the screen groups.
 */
import { useEffect, useSyncExternalStore } from "react";

import { WeInvoiceApiError, wiDelete, wiDownload, wiGet, wiPost, wiPut } from "@/lib/api/weinvoice/http";
import { DATA_SOURCE } from "@/lib/api/weinvoice/source";
import { downloadBlob } from "@/lib/utils";
import type { Direction, InvoiceStatus } from "@/lib/weinvoice/types";

/* ================================================================== UI types */

export type CaseKey = "service" | "goods" | "sales";
export type LineCls = "goods" | "service";
export type LineKindCond = "goods" | "service" | "discount";
export type RuleMatch = "contains" | "starts" | "equals";
export type VoucherStatus = "draft" | "approved" | "exported";
export type ReprocessMode = "new" | "unedited" | "selected";
export type BulkSide = "main" | "counter" | "vat";
export type VatSrc = "xml" | "calc";
export type VatStatus = "match" | "round" | "abnormal";
/** Import file kinds the screen offers; `generic` is the server's `general`. */
export type ImportFmt = "generic" | "misa" | "fast";
/** `TChat` of an item line: goods/service · promotion · discount · note. */
export type ItemKind = "goods" | "promo" | "discount" | "note";

/** VAT rate keys as the server writes them: "10%", "8%", "0%", "KCT", "KKKNT" ("" = none / any). */
export const RATE_KEYS = ["0%", "5%", "8%", "10%", "KCT", "KKKNT"] as const;
/** Percent of a rate key (KCT / KKKNT / blank → 0). */
export const ratePct = (k?: string | null): number => (k && k.endsWith("%") ? Number(k.slice(0, -1)) || 0 : 0);

export type JournalRule = {
    id: string;
    direction: Direction;
    partnerTaxId?: string;
    partnerName?: string;
    /** keywords separated by ";" — any one matches; accents / case ignored; also matched against the item code */
    keyword?: string;
    match?: RuleMatch;
    lineKind?: LineKindCond;
    /** rate key; undefined = any rate */
    vatRate?: string;
    /** purchase: cost / asset debit account · sales: revenue credit account */
    main: string;
    /** purchase: payable / cash credit side · sales: receivable / cash debit side */
    counter: string;
    vatAcc?: string;
    enabled?: boolean;
    src?: "manual" | "learned";
    /** item lines of the open period this rule posted */
    hits: number;
    createdAt: string;
    /** validity, judged on the invoice issue date (UI Spec v1.4 §3.25); ISO yyyy-mm-dd, undefined = unbounded */
    validFrom?: string;
    validTo?: string;
    /** some saved voucher was posted by this rule → editing it asks "apply from …" (§3.25) */
    used?: boolean;
};
export type RuleDraft = Omit<JournalRule, "id" | "createdAt" | "hits" | "used">;

/** One posted double-entry line of a voucher, flattened with its invoice head (what the screen groups and filters). */
export type JournalEntry = {
    /** unique on the screen: `${invId}|${entryId}` */
    id: string;
    /** id inside the voucher (i1, m, v:10%:1, f0) — what the server edits */
    entryId: string;
    invId: string;
    direction: Direction;
    date: string;
    /** symbol-number of the invoice */
    ref: string;
    vno: string;
    partnerTaxId: string;
    partnerName: string;
    desc: string;
    debit: string;
    credit: string;
    /** VND booked = round(fcy × rate); 0 without a rate */
    amount: number;
    cur: string;
    rate: number | null;
    fcy: number;
    caseKey: CaseKey;
    ruleId?: string;
    line: "main" | "vat" | "item" | "fee";
    vatCalc?: number;
    vatAlloc?: number;
    relVno?: string;
    relKind?: "replace" | "adjust";
    fromOrig?: boolean;
    itemSeq?: number;
    itemName?: string;
    itemKind?: ItemKind;
    itemCode?: string;
    cls?: LineCls;
    qty?: number;
    price?: number;
    unit?: string;
    vatRate?: string;
    vatGroup?: string;
};

/** One item line of the invoice, posted or not (promotion / note / zero lines are shown, never posted). */
export type ItemLine = { seq: number; name: string; code?: string; kind: ItemKind; unit?: string; qty: number; price: number; amount: number; rate?: string; entryId?: string };

export type VatLine = { seq: number; rate: string; base: number; calc: number; alloc: number; xml: number | null; qtyWarn: boolean; adj: number };
/** `taxPct`: XML base of the rate × the rate (null for KCT / KKKNT / no per-rate base) — ⚠ when ≠ `taxXml` (J5). */
export type VatRate = { rate: string; lines: number; baseLines: number; baseXml: number | null; taxCalc: number; taxXml: number | null; status: VatStatus; used: number; fromLines: boolean; taxPct: number | null };
export type VatCheck = {
    status: VatStatus;
    src: VatSrc;
    unit: number;
    basis: "ltsuat" | "total" | "none";
    lines: VatLine[];
    rates: VatRate[];
    /** `okSum`: Σ LTSuat = invoice totals (J4 row "LTSuat"); null when the XML has no per-rate totals. */
    totals: { baseXml: number; taxXml: number; totalXml: number; baseLines: number; taxUsed: number; fees: number; okBase: boolean; okTax: boolean; okTotal: boolean; okSum: boolean | null };
};

export type VoucherMeta = {
    invId: string;
    vno: string;
    status: VoucherStatus;
    cur: string;
    rate: number | null;
    xmlRate: number | null;
    rateEdited: boolean;
    vatSrc: VatSrc;
    exportedAt?: string;
    exportFmt?: string;
    invStatus: InvoiceStatus;
    templateNo: string;
    symbol: string;
    number: string;
    cashRegister: boolean;
    hasXml: boolean;
    outdated: boolean;
    srcChanged: boolean;
    noRate: boolean;
    totalBad: boolean;
    origExported: boolean;
    invalidAccounts: string[];
    vat: VatCheck;
    related?: { kind: "replace" | "adjust"; symbol: string; number: string; invId?: string; vno?: string; status?: string };
    items: ItemLine[];
    ext: { listNo?: string; nonTaxable: number; other: number };
    /** hand-edited sides, keyed by screen entry id */
    edited: Record<string, { debit?: boolean; credit?: boolean }>;
};

export type JournalView = {
    from: string;
    to: string;
    invoices: number;
    skipped: { cancelled: number; replaced: number; cashRegister: number };
    created: number;
    byRule: number;
    editedSides: number;
    entries: JournalEntry[];
    meta: Record<string, VoucherMeta>;
    rules: JournalRule[];
};

/* ================================================================== wire */

type Num = number | string | null | undefined;
type WireEntry = {
    id: string; line: JournalEntry["line"]; seq: number | null; name: string | null; cls: string | null; kind: number | null; code: string | null;
    unit: string | null; qty: Num; price: Num; rate: string | null; debit: string | null; credit: string | null; mainSide: string | null;
    fcy: Num; amount: Num; vatCalc: Num; vatAlloc: Num; vatGroup: string | null; ruleId: number | null; fromOrig: boolean; posted: boolean; desc: string | null;
};
type WireVat = {
    status: VatStatus; src: VatSrc; unit: Num; basis: VatCheck["basis"];
    lines: { seq: number; rate: string; base: Num; exact: Num; calc: Num; alloc: Num; xml: Num; qtyWarn: boolean }[];
    rates: { rate: string; lines: number; baseLines: Num; baseXml: Num; taxCalc: Num; taxXml: Num; status: VatStatus; used: Num; fromLines: boolean; taxPct?: Num }[];
    totals: Record<keyof VatCheck["totals"], Num | boolean>;
};
type WireVoucher = {
    invId: number; direction: Direction; date: string; templateNo: string | null; symbol: string | null; number: string | null;
    partnerMst: string | null; partnerName: string | null; tthai: number; cashRegister: boolean; hasXml: boolean; vno: string;
    status: VoucherStatus; currency: string | null; rate: Num; xmlRate: Num; rateEdited: boolean; vatSrc: VatSrc | null;
    entries: WireEntry[]; edited: Record<string, string[]>; cls: Record<string, string>; byRule: number; vat: WireVat;
    flags: { outdated: boolean; srcChanged: boolean; noRate: boolean; totalBad: boolean; origExported: boolean; invalidAccounts: string[] };
    related: { kind: "replace" | "adjust"; symbol: string | null; number: string | null; invId: number | null; vno: string | null; status: string | null } | null;
    exportedAt: string | null; exportFmt: string | null; updatedAt: string | null; listNo: string | null; nonTaxable: Num; other: Num;
};
type WireRule = {
    id: number; direction: Direction; partnerMst: string | null; partnerName: string | null; keyword: string | null; match: RuleMatch | null;
    lineKind: LineKindCond | null; vatRate: string | null; main: string; counter: string; vatAcc: string | null; enabled: boolean;
    src: "manual" | "learned" | null; hits: number; specificity: number; createdAt: string | null;
    validFrom?: string | null; validTo?: string | null; used?: boolean;
};
type WireView = {
    from: string; to: string; invoices: number; skipped: JournalView["skipped"]; created: number; byRule: number; editedSides: number;
    vouchers: WireVoucher[]; rules: WireRule[];
};

const num = (v: Num): number => (v == null || v === "" ? 0 : Number(v));
const numOrNull = (v: Num): number | null => (v == null || v === "" ? null : Number(v));
const opt = (s: string | null | undefined): string | undefined => (s == null || s === "" ? undefined : s);
const TTHAI: Record<number, InvoiceStatus> = { 1: "original", 2: "replacement", 3: "adjustment", 4: "replaced", 5: "adjusted", 6: "cancelled" };
const itemKind = (k: number | null): ItemKind => (k === 2 ? "promo" : k === 3 ? "discount" : k === 4 ? "note" : "goods");
const fmtIn = (f: string | null | undefined): string | undefined => (f === "general" ? "generic" : opt(f));

function toRule(w: WireRule): JournalRule {
    return {
        id: String(w.id), direction: w.direction, partnerTaxId: opt(w.partnerMst), partnerName: opt(w.partnerName), keyword: opt(w.keyword),
        match: w.match ?? "contains", lineKind: w.lineKind ?? undefined, vatRate: opt(w.vatRate), main: w.main, counter: w.counter,
        vatAcc: opt(w.vatAcc), enabled: w.enabled, src: w.src ?? "manual", hits: w.hits ?? 0, createdAt: w.createdAt ?? "",
        validFrom: opt(w.validFrom), validTo: opt(w.validTo), used: !!w.used,
    };
}

function toVat(w: WireVat): VatCheck {
    const unit = num(w.unit) || 1;
    return {
        status: w.status, src: w.src ?? "xml", unit, basis: w.basis,
        lines: (w.lines ?? []).map((l) => ({ seq: l.seq, rate: l.rate, base: num(l.base), calc: num(l.calc), alloc: num(l.alloc), xml: numOrNull(l.xml), qtyWarn: !!l.qtyWarn, adj: Math.round((num(l.alloc) - num(l.calc)) / unit) * unit })),
        rates: (w.rates ?? []).map((r) => ({ rate: r.rate, lines: r.lines, baseLines: num(r.baseLines), baseXml: numOrNull(r.baseXml), taxCalc: num(r.taxCalc), taxXml: numOrNull(r.taxXml), status: r.status, used: num(r.used), fromLines: !!r.fromLines, taxPct: numOrNull(r.taxPct) })),
        totals: {
            baseXml: num(w.totals?.baseXml as Num), taxXml: num(w.totals?.taxXml as Num), totalXml: num(w.totals?.totalXml as Num), baseLines: num(w.totals?.baseLines as Num),
            taxUsed: num(w.totals?.taxUsed as Num), fees: num(w.totals?.fees as Num), okBase: !!w.totals?.okBase, okTax: !!w.totals?.okTax, okTotal: !!w.totals?.okTotal,
            okSum: w.totals?.okSum == null ? null : !!w.totals.okSum,
        },
    };
}

/** Saved voucher → screen rows (posted lines) + per-voucher meta. */
export function toVoucher(w: WireVoucher): { meta: VoucherMeta; entries: JournalEntry[] } {
    const invId = String(w.invId);
    const cur = (w.currency || "VND").toUpperCase();
    const rate = cur === "VND" ? 1 : numOrNull(w.rate);
    const posted = w.entries.filter((e) => e.posted);
    const items = posted.filter((e) => e.line === "item" && e.kind !== 3);
    const svc = items.filter((e) => e.cls === "service").reduce((a, e) => a + Math.abs(num(e.fcy)), 0);
    const gds = items.filter((e) => e.cls !== "service").reduce((a, e) => a + Math.abs(num(e.fcy)), 0);
    const mainCls = posted.find((e) => e.line === "main")?.cls;
    const caseKey: CaseKey = w.direction === "sales" ? "sales" : items.length ? (svc >= gds ? "service" : "goods") : mainCls === "goods" ? "goods" : "service";
    const rel = w.related ? { kind: w.related.kind, symbol: w.related.symbol ?? "", number: w.related.number ?? "", invId: w.related.invId == null ? undefined : String(w.related.invId), vno: opt(w.related.vno), status: opt(w.related.status) } : undefined;
    const ref = `${w.symbol ?? ""}-${w.number ?? ""}`;
    const sid = (id: string) => `${invId}|${id}`;
    const entries: JournalEntry[] = posted.map((e) => ({
        id: sid(e.id), entryId: e.id, invId, direction: w.direction, date: w.date, ref, vno: w.vno,
        partnerTaxId: w.partnerMst ?? "", partnerName: w.partnerName ?? "", desc: e.desc ?? e.name ?? "",
        debit: e.debit ?? "", credit: e.credit ?? "", amount: rate == null ? 0 : num(e.amount), cur, rate, fcy: num(e.fcy), caseKey,
        ruleId: e.ruleId == null ? undefined : String(e.ruleId), line: e.line,
        vatCalc: e.vatCalc == null ? undefined : num(e.vatCalc), vatAlloc: e.vatAlloc == null ? undefined : num(e.vatAlloc),
        relVno: rel?.vno, relKind: rel?.kind, fromOrig: e.fromOrig,
        itemSeq: e.seq ?? undefined, itemName: e.line === "item" || e.line === "fee" ? e.name ?? undefined : undefined,
        itemKind: e.line === "item" ? itemKind(e.kind) : undefined, itemCode: opt(e.code),
        cls: e.cls === "service" || e.cls === "goods" ? e.cls : undefined,
        qty: e.qty == null ? undefined : num(e.qty), price: e.price == null ? undefined : num(e.price), unit: opt(e.unit),
        vatRate: opt(e.rate), vatGroup: opt(e.vatGroup),
    }));
    const edited: VoucherMeta["edited"] = {};
    for (const [k, sides] of Object.entries(w.edited ?? {})) edited[sid(k)] = { debit: sides.includes("debit") || undefined, credit: sides.includes("credit") || undefined };
    const meta: VoucherMeta = {
        invId, vno: w.vno, status: w.status, cur, rate, xmlRate: numOrNull(w.xmlRate), rateEdited: !!w.rateEdited, vatSrc: w.vatSrc ?? "xml",
        exportedAt: opt(w.exportedAt), exportFmt: fmtIn(w.exportFmt), invStatus: TTHAI[w.tthai] ?? "original",
        templateNo: w.templateNo ?? "", symbol: w.symbol ?? "", number: w.number ?? "", cashRegister: !!w.cashRegister, hasXml: !!w.hasXml,
        ...w.flags, invalidAccounts: w.flags?.invalidAccounts ?? [], vat: toVat(w.vat), related: rel,
        items: w.entries.filter((e) => e.line === "item").map((e) => ({ seq: e.seq ?? 0, name: e.name ?? "", code: opt(e.code), kind: itemKind(e.kind), unit: opt(e.unit), qty: num(e.qty), price: num(e.price), amount: num(e.fcy), rate: opt(e.rate), entryId: e.posted ? sid(e.id) : undefined })).sort((a, b) => a.seq - b.seq),
        ext: { listNo: opt(w.listNo), nonTaxable: num(w.nonTaxable), other: num(w.other) },
        edited,
    };
    return { meta, entries };
}

export function toView(w: WireView): JournalView {
    const meta: Record<string, VoucherMeta> = {};
    const entries: JournalEntry[] = [];
    for (const v of w.vouchers ?? []) {
        const x = toVoucher(v);
        meta[x.meta.invId] = x.meta;
        entries.push(...x.entries);
    }
    return { from: w.from, to: w.to, invoices: w.invoices, skipped: w.skipped, created: w.created, byRule: w.byRule, editedSides: w.editedSides, entries, meta, rules: (w.rules ?? []).map(toRule) };
}

/* ================================================================== cache */

export type Period = { taxId: string; from: string; to: string; includeCashRegister: boolean };
type Slot = { view?: JournalView; loading?: boolean; error?: string };
const keyOf = (p: Period) => `${p.taxId}|${p.from}|${p.to}|${p.includeCashRegister ? 1 : 0}`;
let cache: Record<string, Slot> = {};
let version = 0;
const listeners = new Set<() => void>();
const emit = () => {
    version++;
    listeners.forEach((l) => l());
};
const slot = (p: Period): Slot => cache[keyOf(p)] ?? {};
const patch = (p: Period, s: Partial<Slot>) => {
    cache = { ...cache, [keyOf(p)]: { ...slot(p), ...s } };
    emit();
};
const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
};
const base = (taxId: string) => `/companies/${encodeURIComponent(taxId)}/journal`;
const vbase = (taxId: string, invId: string) => `${base(taxId)}/vouchers/${encodeURIComponent(invId)}`;

function requireApi() {
    if (DATA_SOURCE !== "api") throw new WeInvoiceApiError("WBE3000", "Tự động hạch toán cần máy chủ WeInvoice.");
}

/** Test hook. */
export function _resetJournalCache() {
    cache = {};
    emit();
}

/** Opens the period (vouchers missing for invoices are proposed and saved as Nháp) and caches the result. */
export async function openJournal(p: Period): Promise<JournalView> {
    requireApi();
    const v = toView(await wiPost<WireView>(`${base(p.taxId)}/open`, { from: p.from, to: p.to, includeCashRegister: p.includeCashRegister }));
    patch(p, { view: v, loading: false, error: undefined });
    return v;
}

/**
 * Loads the period once and re-renders on every change. `created` is the number of Nháp vouchers the first
 * load saved (for the "n new vouchers" toast).
 */
export function useJournal(p: Period): { view?: JournalView; error?: string; loading: boolean; version: number } {
    const v = useSyncExternalStore(subscribe, () => version, () => version);
    const s = slot(p);
    const need = !!p.taxId && !s.view && !s.loading && !s.error;
    useEffect(() => {
        if (!need) return;
        patch(p, { loading: true, error: undefined });
        openJournal(p).catch((err: unknown) => patch(p, { loading: false, error: err instanceof WeInvoiceApiError ? err.code : "WBE9999" }));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [need, p.taxId, p.from, p.to, p.includeCashRegister]);
    return { view: s.view, error: s.error, loading: !s.view && !s.error, version: v };
}

export function retryJournal(p: Period) {
    patch(p, { error: undefined, loading: false });
}

/** Replaces one voucher of the cached period with the server's answer. */
function applyVoucher(p: Period, w: WireVoucher) {
    const view = slot(p).view;
    if (!view) return;
    const x = toVoucher(w);
    const entries = view.entries.filter((e) => e.invId !== x.meta.invId);
    const at = view.entries.findIndex((e) => e.invId === x.meta.invId);
    entries.splice(at < 0 ? entries.length : at, 0, ...x.entries);
    const meta = { ...view.meta, [x.meta.invId]: x.meta };
    const editedSides = Object.values(meta).reduce((a, m) => a + Object.values(m.edited).reduce((b, s) => b + (s.debit ? 1 : 0) + (s.credit ? 1 : 0), 0), 0);
    patch(p, { view: { ...view, entries, meta, editedSides } });
}

/* ================================================================== voucher actions */

/** Types / clears (blank) the account of one side of one entry. */
export async function editVoucher(p: Period, e: Pick<JournalEntry, "invId" | "entryId">, side: "debit" | "credit", account: string): Promise<void> {
    requireApi();
    applyVoucher(p, await wiPut<WireVoucher>(`${vbase(p.taxId, e.invId)}/entries/${encodeURIComponent(e.entryId)}`, { side, account: account.trim() }));
}
export async function setLineClass(p: Period, e: Pick<JournalEntry, "invId" | "entryId">, cls: LineCls): Promise<void> {
    requireApi();
    applyVoucher(p, await wiPut<WireVoucher>(`${vbase(p.taxId, e.invId)}/entries/${encodeURIComponent(e.entryId)}/class`, { cls }));
}
/** `rate` null = back to the invoice's exchange rate. */
export async function setVoucherRate(p: Period, invId: string, rate: number | null): Promise<void> {
    requireApi();
    applyVoucher(p, await wiPut<WireVoucher>(`${vbase(p.taxId, invId)}/rate`, { rate }));
}
export async function setVatSrc(p: Period, invId: string, src: VatSrc): Promise<void> {
    requireApi();
    applyVoucher(p, await wiPut<WireVoucher>(`${vbase(p.taxId, invId)}/vat-source`, { src }));
}
/** Đã xuất → Đã duyệt (the old voucher must be removed from the accounting software by hand). */
export async function unlockVoucher(p: Period, invId: string): Promise<void> {
    requireApi();
    applyVoucher(p, await wiPost<WireVoucher>(`${vbase(p.taxId, invId)}/unlock`));
}
/** Deletes the voucher of a cancelled / replaced invoice. */
export async function removeVoucher(p: Period, invId: string): Promise<void> {
    requireApi();
    await wiDelete(`${vbase(p.taxId, invId)}`);
    await openJournal(p);
}
export async function setVoucherStatus(p: Period, invIds: string[], status: "draft" | "approved"): Promise<number> {
    requireApi();
    if (!invIds.length) return 0;
    const r = await wiPost<{ count: number }>(`${base(p.taxId)}/vouchers/status`, { invIds: invIds.map(Number), status });
    await openJournal(p);
    return r.count;
}
/** Sets one account on many entries (whole invoice when `entryIds` is empty). Returns the number of cells changed. */
export async function bulkSetAccount(p: Period, targets: { invId: string; entryIds?: string[] }[], side: BulkSide, account: string): Promise<number> {
    requireApi();
    const r = await wiPost<{ count: number }>(`${base(p.taxId)}/vouchers/bulk-account`, { targets: targets.map((x) => ({ invId: Number(x.invId), entryIds: x.entryIds ?? [] })), side, account });
    await openJournal(p);
    return r.count;
}
/** new = vouchers for invoices without one · unedited = current rules on unedited cells · selected = start over (Nháp). */
export async function reprocess(p: Period, mode: ReprocessMode, invIds?: string[]): Promise<number> {
    requireApi();
    const r = await wiPost<{ count: number }>(`${base(p.taxId)}/reprocess`, { from: p.from, to: p.to, includeCashRegister: p.includeCashRegister, mode, invIds: (invIds ?? []).map(Number) });
    await openJournal(p);
    return r.count;
}

/* ================================================================== rules */

const toWireRule = (r: RuleDraft & { id?: string }) => ({
    id: r.id ? Number(r.id) : null, direction: r.direction, partnerMst: r.partnerTaxId ?? "", partnerName: r.partnerName ?? "", keyword: r.keyword ?? "",
    match: r.match ?? "contains", lineKind: r.lineKind ?? "", vatRate: r.vatRate ?? "", main: r.main, counter: r.counter, vatAcc: r.vatAcc ?? "",
    enabled: r.enabled !== false, src: r.src ?? "manual", validFrom: r.validFrom ?? "", validTo: r.validTo ?? "",
});
async function afterRules(p: Period) {
    await openJournal(p);
}
export async function listRules(taxId: string): Promise<JournalRule[]> {
    requireApi();
    return (await wiGet<WireRule[]>(`${base(taxId)}/rules`)).map(toRule);
}
/**
 * New rule (placed by specificity) or update of `id`. `applyFrom` (UI Spec v1.4 §3.25 "Áp dụng từ ngày X", only with an
 * id): the stored rule ends X − 1 and the edit becomes a new rule from X right under it; omitted = edit in place.
 */
export async function saveRule(p: Period, r: RuleDraft, id?: string, applyFrom?: string): Promise<void> {
    requireApi();
    await wiPost<WireRule[]>(`${base(p.taxId)}/rules`, { ...toWireRule({ ...r, id }), applyFrom: applyFrom ?? "" });
    await afterRules(p);
}
export async function setRuleEnabled(p: Period, id: string, enabled: boolean): Promise<void> {
    requireApi();
    await wiPut<WireRule[]>(`${base(p.taxId)}/rules/${encodeURIComponent(id)}/enabled`, { enabled });
    await afterRules(p);
}
export async function moveRule(p: Period, id: string, delta: -1 | 1): Promise<void> {
    requireApi();
    await wiPost<WireRule[]>(`${base(p.taxId)}/rules/${encodeURIComponent(id)}/move`, { delta });
    await afterRules(p);
}
export async function duplicateRule(p: Period, id: string): Promise<void> {
    requireApi();
    await wiPost<WireRule[]>(`${base(p.taxId)}/rules/${encodeURIComponent(id)}/duplicate`);
    await afterRules(p);
}
export async function removeRule(p: Period, id: string): Promise<void> {
    requireApi();
    await wiDelete<WireRule[]>(`${base(p.taxId)}/rules/${encodeURIComponent(id)}`);
    await afterRules(p);
}

/* ================================================================== rule matching (same as the server's JournalEngine) */

/** Lower case, no diacritics, đ → d, single spaces. */
export const fold = (s?: string | null): string =>
    (s ?? "")
        .replace(/đ/g, "d")
        .replace(/Đ/g, "D")
        .normalize("NFD")
        .replace(/\p{M}+/gu, "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();
export const keywordsOf = (r: Pick<JournalRule, "keyword">): string[] => (r.keyword ?? "").split(";").map(fold).filter(Boolean);
/** Partner + keyword 4 · keyword 3 · partner 2 · else 1 — more specific rules are placed first. */
export const ruleScore = (r: Pick<JournalRule, "partnerTaxId" | "keyword">): number => {
    const p = !!r.partnerTaxId?.trim();
    const k = keywordsOf(r).length > 0;
    return p && k ? 4 : k ? 3 : p ? 2 : 1;
};
/** Where the server puts a new rule: before the first less specific one. */
export const ruleInsertAt = (rules: Pick<JournalRule, "partnerTaxId" | "keyword">[], r: Pick<JournalRule, "partnerTaxId" | "keyword">): number => {
    const s = ruleScore(r);
    const at = rules.findIndex((x) => ruleScore(x) < s);
    return at < 0 ? rules.length : at;
};
/* ================================================================== validity (UI Spec v1.4 §3.25) */

export type ValidityFilter = "active" | "upcoming" | "expired" | "all";
/** Rule validity relative to a period: starts after it → upcoming · ends before it → expired · else active. */
export function validityOf(r: Pick<JournalRule, "validFrom" | "validTo">, period: { from: string; to: string }): Exclude<ValidityFilter, "all"> {
    if (r.validFrom && r.validFrom > period.to) return "upcoming";
    if (r.validTo && r.validTo < period.from) return "expired";
    return "active";
}
/** Whether the rule is valid on an ISO date (blank = unbounded). */
export const validOn = (r: Pick<JournalRule, "validFrom" | "validTo">, date: string): boolean =>
    (!r.validFrom || date >= r.validFrom) && (!r.validTo || date <= r.validTo);
/** Whether two validity periods share at least one day (the duplicate warning only counts then). */
export const periodsOverlap = (a: Pick<JournalRule, "validFrom" | "validTo">, b: Pick<JournalRule, "validFrom" | "validTo">): boolean =>
    (!a.validFrom || !b.validTo || a.validFrom <= b.validTo) && (!b.validFrom || !a.validTo || b.validFrom <= a.validTo);
/** ISO date + days (negative allowed). */
export function addDays(iso: string, days: number): string {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
}

/** Whether a rule posts an entry (item line, or `main` = invoice without lines). VAT / fee lines never match. */
export function ruleMatches(r: Omit<JournalRule, "id" | "createdAt" | "hits">, e: JournalEntry): boolean {
    if (r.enabled === false || e.line === "vat" || e.line === "fee") return false;
    if (e.date && !validOn(r, e.date)) return false;
    if (r.direction !== e.direction) return false;
    if (r.partnerTaxId?.trim() && r.partnerTaxId.trim() !== e.partnerTaxId.trim()) return false;
    const kws = keywordsOf(r);
    if (e.line === "main") return !kws.length && !r.lineKind && !r.vatRate;
    const discount = e.itemKind === "discount";
    if (!r.lineKind) {
        if (discount) return false;
    } else if (r.lineKind === "discount") {
        if (!discount) return false;
    } else if (discount || r.lineKind !== (e.cls ?? "goods")) return false;
    if (r.vatRate && r.vatRate !== (e.vatRate ?? "")) return false;
    if (kws.length) {
        const name = fold(e.itemName);
        const code = fold(e.itemCode);
        const test = (t: string, k: string) => (r.match === "starts" ? t.startsWith(k) : r.match === "equals" ? t === k : t.includes(k));
        if (!kws.some((k) => test(name, k) || (!!code && test(code, k)))) return false;
    }
    return true;
}

/* ================================================================== files (built by the server) */

/**
 * Bảng kê định khoản (`listing`, nothing marked) or an import file (`generic` / `fast` xlsx, `misa` zip of the 4 MISA
 * templates). Import files mark the vouchers Đã xuất. Returns the number of vouchers in the file.
 */
export async function exportJournal(p: Period, format: "listing" | ImportFmt, invIds: string[]): Promise<number> {
    requireApi();
    const fmt = format === "generic" ? "general" : format;
    const { blob, fileName, headers } = await wiDownload("post", `${base(p.taxId)}/export`, {
        body: { from: p.from, to: p.to, format: fmt, invIds: invIds.map(Number) },
        fallbackName: fmt === "misa" ? `Nhap_MISA_${p.taxId}_${p.from}_${p.to}.zip` : `Bang_ke_dinh_khoan_${p.taxId}_${p.from}_${p.to}.xlsx`,
    });
    downloadBlob(blob, fileName);
    const n = Number(headers?.["x-voucher-count"] ?? invIds.length);
    if (format !== "listing") await openJournal(p);
    return Number.isFinite(n) ? n : invIds.length;
}

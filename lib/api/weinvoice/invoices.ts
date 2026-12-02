/*
 * Invoice data access (screens 04 "Hoá đơn mua vào / bán ra" and 05 "Chi tiết hoá đơn").
 *
 *  - mock (default): works over the in-memory store seeded from mockData.ts.
 *  - api (DATA_SOURCE === "api"): the store is a client cache. `loadInvoices` fills it from
 *    `GET /invoices`; `loadInvoiceDetail` merges `GET /invoices/{id}`; every mutation calls its
 *    endpoint FIRST and updates the store from the response (errors throw WeInvoiceApiError).
 *    Contract: backend interface specification § "Invoices (screens 04, 05)" + DTOs `InvoiceRow`,
 *    `InvoiceDetail`, `InvoiceFileItem`, `IncompletePeriod`, `FileUploadResult`, `FetchXmlResult`,
 *    `LookupCodeRequest`, `UploadResponse` (we-scraping-api `domain/weinvoice/dto`, published 2026-11-05).
 *
 * Signatures are the UI Spec v1.0 "join points" — screens do not change between the two modes.
 *
 * Business rules implemented here (02_Yeu_cau_nghiep_vu.md):
 *  §3.1 direction & working MST · §3.2 de-dup key (seller MST + template +
 *  symbol + number without leading zeros) · §3.3 K / M invoice kinds ·
 *  §3.4 provider from <MSTTCGP> + lookup link.
 */

import {
    invoiceKey,
    isCashRegister,
    isNoCode,
    type Direction,
    type Invoice,
    type InvoiceFile,
    type InvoiceItem,
    type InvoiceRef,
    type InvoiceRelations,
    type InvoiceSource,
    type InvoiceStatus,
    type ItemKind,
} from "@/lib/weinvoice/types";
import { findProvider, originalInvoiceUrl } from "@/lib/weinvoice/providers";
import { buildInvoiceXml, type ParsedXml } from "@/lib/weinvoice/xml";
import { invoiceCurrency, vatRateText } from "@/lib/weinvoice/format";
import { useSyncExternalStore } from "react";

import { getState, setState } from "@/lib/api/weinvoice/store";
import { DATA_SOURCE } from "@/lib/api/weinvoice/source";
import { WeInvoiceApiError, waitForRequest, wiDelete, wiDownload, wiGet, wiPost, wiPut, wiUpload, type EngineRequest } from "@/lib/api/weinvoice/http";
import { downloadBlob, sleep } from "@/lib/utils";

export type FileFilter = "all" | "has" | "missing";
export type MissingXmlFilter = "off" | "all" | "coded";

export type InvoiceQuery = {
    taxId: string;
    direction: Direction;
    from: string; // yyyy-mm-dd
    to: string;
    keyword?: string;
    /** "all" = every invoice without XML (list card, ?missing=xml); "coded" = coded ones only (dashboard, ?missing=xml_coded). */
    missingXml?: MissingXmlFilter;
    xml?: FileFilter;
    pdf?: FileFilter;
    statuses?: InvoiceStatus[]; // empty = all
    kind?: "all" | "normal" | "cash_register" | "no_code";
    tagIds?: string[];

    provider?: string;
    excludeTaxIds?: string[];
    sort?: { field: SortField; dir: "asc" | "desc" };
    page: number; // 1-based (UI) — API will be 0-based like WeCMS
    size: number;
};

export type SortField = "issueDate" | "number" | "partner" | "preTax" | "tax" | "total";

export type InvoiceKpis = {
    count: number;
    preTax: number;
    tax: number;
    total: number;
    missingXml: number;
    missingPdf: number;
    salesCount: number;
    purchaseCount: number;
    salesTotal: number;
    purchaseTotal: number;
    /** Σ fees in VND (UI Spec v1.2 §3.14). */
    fee: number;
    /** Totals bar (UI Spec v1.2 §3.13): one row per invoice currency, VND first. */
    byCurrency: CurrencyTotal[];
};

/**
 * One currency of the totals bar: `count` = invoices in that currency; amounts in that currency (cancelled /
 * replaced left out, as for the KPIs); `totalVnd` converted with each invoice's exchange rate.
 */
/** `missingRate`: invoices of a foreign currency with no exchange rate — left out of `totalVnd` (UI Spec v1.2 B12). */
export type CurrencyTotal = { currency: string; count: number; preTax: number; tax: number; fee: number; total: number; totalVnd: number; missingRate: number };

export type InvoicePage = {
    rows: Invoice[];
    totalCount: number;
    kpis: InvoiceKpis;

    allIds: string[];
};

export function partnerOf(inv: Invoice) {
    return inv.direction === "purchase"
        ? { taxId: inv.sellerTaxId, name: inv.sellerName }
        : { taxId: inv.buyerTaxId, name: inv.buyerName };
}

function companyInvoices(taxId: string): Invoice[] {
    return getState().invoices.filter((i) => (i.direction === "purchase" ? i.buyerTaxId : i.sellerTaxId) === taxId);
}

/** Catalogue key of the issuing provider (its tax ID), "" when unknown. */
export function providerKeyOf(inv: Invoice): string {
    const x = inv as ApiInvoice;
    // api mode: the backend says whether it knows the provider (`provider_known`), keyed by its MST.
    if (x.providerKnown !== undefined) return x.providerKnown ? (inv.providerTaxId ?? "") : "";
    if (inv.providerTaxId && findProvider(inv.providerTaxId)) return inv.providerTaxId;
    return findProvider(inv.provider)?.taxId ?? "";
}

/**
 * Providers whose original is found without a lookup code — same list as the backend `ProviderLookup.WITHOUT_CODE`:
 * BKAV, Vĩnh Hy, Minh Khang (DLHDon/@Id), My Software, VININVOICE (MCCQT), Mắt Bão (number).
 */
const LOOKUP_WITHOUT_CODE = new Set(["0101360697", "0314743623", "0314209362", "0108971656", "0109282176", "0302712571"]);

/**
 * Provider requires a lookup code the XML did not carry → "!" pill, manual entry (§3.4). Not once the original PDF is
 * there, nor for a provider that looks up without a code (docs/issues/weinvoice-needs-lookup-code-by-provider-2026-11-18.md).
 */
export function needsLookupCode(inv: Invoice): boolean {
    // api mode: list rows carry no lookup code — the backend flag (`needs_lookup_code` / `lookup.needs_code`) decides.
    const flag = (inv as ApiInvoice).needsLookupCode;
    if (typeof flag === "boolean") return flag;
    const key = providerKeyOf(inv);
    return !!key && !inv.lookupCode && !inv.files.some((f) => f.kind === "pdf") && !LOOKUP_WITHOUT_CODE.has(key.split("-")[0]);
}

/** Whether the file record may offer "delete" (§3.5): api mode → backend `deletable`; mock → user uploads / email files. */
export function isDeletableFile(f: InvoiceFile): boolean {
    const flag = (f as ApiFile).deletable;
    if (typeof flag === "boolean") return flag;
    return f.origin === "upload" || f.origin === "email";
}

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();
const hasKind = (inv: Invoice, kind: InvoiceFile["kind"]) => inv.files.some((f) => f.kind === kind);

/** Cancelled / replaced invoices do not count toward amounts or the data-status counts. */
const counts = (i: Invoice) => i.status !== "cancelled" && i.status !== "replaced";

/**
 * "Thiếu XML" of the list card and the "HĐ thiếu XML" chip: every invoice without XML, coded or not, replaced /
 * cancelled left out (docs/issues/weinvoice-list-missing-xml-card-all-invoices-2026-11-17.md).
 */
export const isMissingXml = (i: Invoice) => counts(i) && !hasKind(i, "xml");

/**
 * "HĐ có mã thiếu XML" — the dashboard's coded rows (backend `DashboardRepository.dataStatus`): coded by the symbol
 * (not `K…`), not by the CQT code — an invoice from the GDT Excel list has none until its XML arrives
 * (docs/bugs/weinvoice-list-missing-xml-count-fix-2026-11-17.md).
 */
export const isCodedMissingXml = (i: Invoice) => isMissingXml(i) && !isNoCode(i);

/** "HĐ chưa có PDF gốc" — dashboard rule: no PDF, not replaced / cancelled. Used by the KPI card and the "PDF: missing" filter. */
export const isMissingPdf = (i: Invoice) => counts(i) && !hasKind(i, "pdf");

export function filterInvoices(q: Omit<InvoiceQuery, "page" | "size">): Invoice[] {
    const kw = q.keyword ? fold(q.keyword.trim()) : "";
    const rows = companyInvoices(q.taxId).filter((i) => {
        if (i.direction !== q.direction) return false;
        if (i.issueDate < q.from || i.issueDate > q.to) return false;
        if (q.missingXml === "all" && !isMissingXml(i)) return false;
        if (q.missingXml === "coded" && !isCodedMissingXml(i)) return false;
        if (q.xml === "has" && !hasKind(i, "xml")) return false;
        if (q.xml === "missing" && hasKind(i, "xml")) return false;
        if (q.pdf === "has" && !hasKind(i, "pdf")) return false;
        if (q.pdf === "missing" && !isMissingPdf(i)) return false;
        if (q.statuses?.length && !q.statuses.includes(i.status)) return false;
        if (q.kind === "cash_register" && !isCashRegister(i)) return false;
        if (q.kind === "no_code" && !isNoCode(i)) return false;
        if (q.kind === "normal" && (isCashRegister(i) || isNoCode(i))) return false;
        if (q.tagIds?.length && !q.tagIds.some((t) => i.tags.includes(t))) return false;
        if (q.provider && q.provider !== "all") {
            const k = providerKeyOf(i);
            if (q.provider === "__none" ? !!k : q.provider === "__needcode" ? !needsLookupCode(i) : k !== q.provider) return false;
        }
        if (q.excludeTaxIds?.length && q.excludeTaxIds.includes(partnerOf(i).taxId)) return false;
        if (kw) {
            const p = partnerOf(i);
            // §3.6 (v1.2): number, symbol, partner name / MST (accent-insensitive), item names, PO number
            const hay = fold([i.number, String(Number(i.number)), i.symbol, `${i.templateNo}${i.symbol}`, p.taxId, p.name, i.cqtCode, i.lookupCode, i.poNumber ?? "", ...i.items.map((x) => x.name)].join(" "));
            if (!hay.includes(kw)) return false;
        }
        return true;
    });
    const sort = q.sort ?? { field: "issueDate" as SortField, dir: "desc" as const };
    const val = (i: Invoice): string | number =>
        sort.field === "issueDate" ? i.issueDate + i.number : sort.field === "number" ? Number(i.number) : sort.field === "partner" ? partnerOf(i).name : i[sort.field];
    const dir = sort.dir === "asc" ? 1 : -1;
    return rows.sort((a, b) => {
        const x = val(a);
        const y = val(b);
        return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * dir;
    });
}

/**
 * Amount in VND for KPIs (backend rule: foreign-currency invoices × their exchange rate). API rows carry
 * `total_vnd` / `exchange_rate`; mock invoices are all VND (rate 1). A foreign-currency invoice without a rate counts
 * 0 — it is left out of the VND totals and shown as "thiếu tỷ giá" (UI Spec v1.2 B12), never converted 1:1.
 */
function toVnd(i: Invoice, field: "preTax" | "tax" | "total" | "fee"): number {
    const x = i as ApiInvoice;
    if (field === "total" && x.totalVnd != null) return x.totalVnd;
    const rate = exchangeRateOf(i);
    return rate == null ? 0 : (i[field] ?? 0) * rate;
}

/**
 * Exchange rate of an invoice (UI Spec v1.2 §3.13): VND → 1; a foreign currency → its rate, or null ("Thiếu tỷ giá").
 */
export function exchangeRateOf(inv: Invoice): number | null {
    if (invoiceCurrency(inv.currency) === "VND") return 1;
    const r = (inv as ApiInvoice).exchangeRate;
    return r && r > 0 ? r : null;
}

/** An amount of the invoice converted to VND (rounded); null when a foreign currency has no rate. */
export function vndOf(inv: Invoice, amount: number): number | null {
    const rate = exchangeRateOf(inv);
    return rate == null ? null : Math.round(amount * rate);
}

/** Total in VND: the backend's `total_vnd` when present, else total × rate. */
export function totalVndOf(inv: Invoice): number | null {
    const x = (inv as ApiInvoice).totalVnd;
    return x != null ? x : vndOf(inv, inv.total);
}

/** Totals bar rows (§3.13) over the given invoices — mock mode; the server sends `kpis.by_currency`. */
export function totalsByCurrency(rows: Invoice[]): CurrencyTotal[] {
    const m = new Map<string, CurrencyTotal>();
    const r2 = (n: number) => Math.round(n * 100) / 100;
    for (const inv of rows) {
        const cur = invoiceCurrency(inv.currency);
        const t = m.get(cur) ?? { currency: cur, count: 0, preTax: 0, tax: 0, fee: 0, total: 0, totalVnd: 0, missingRate: 0 };
        t.count++;
        if (counts(inv)) {
            t.preTax = r2(t.preTax + inv.preTax);
            t.tax = r2(t.tax + inv.tax);
            t.fee = r2(t.fee + (inv.fee ?? 0));
            t.total = r2(t.total + inv.total);
            const vnd = totalVndOf(inv);
            if (vnd == null) t.missingRate++;
            else t.totalVnd += vnd;
        }
        m.set(cur, t);
    }
    return [...m.values()].sort((a, b) => (a.currency === "VND" ? -1 : b.currency === "VND" ? 1 : a.currency.localeCompare(b.currency)));
}

/**
 * Related invoices (§3.15): the backend's `related` when present (api); mock data only has `relatedId`, so the link
 * is derived from the store — a replacement / adjustment points at its original, the original lists them.
 */
export function relationsOf(inv: Invoice): InvoiceRelations | null {
    if (inv.related) return inv.related.original || inv.related.referencedBy.length ? inv.related : null;
    const ref = (o: Invoice): InvoiceRef => ({
        id: o.id,
        relation: o.status === "adjustment" ? "adjusts" : o.status === "replacement" ? "replaces" : null,
        templateNo: o.templateNo,
        symbol: o.symbol,
        number: o.number,
        issueDate: o.issueDate,
        total: o.total,
    });
    if ((inv.status === "replacement" || inv.status === "adjustment") && inv.relatedId) {
        const o = getInvoice(inv.relatedId);
        return {
            relation: inv.status === "adjustment" ? "adjusts" : "replaces",
            original: o ? ref(o) : { id: null, relation: null, templateNo: "", symbol: "", number: "", issueDate: "", total: null },
            referencedBy: [],
        };
    }
    const kids = getState().invoices.filter((k) => k.id !== inv.id && (k.status === "replacement" || k.status === "adjustment") && k.relatedId === inv.id);
    return kids.length ? { relation: null, original: null, referencedBy: kids.map(ref) } : null;
}

/**
 * "Giá trị còn hiệu lực" of an original (§3.15) = its total + Σ adjustment totals: the backend's `effective_total`;
 * mock: computed from the adjustments in the store. Null when nothing adjusts the invoice.
 */
export function effectiveTotalOf(inv: Invoice): number | null {
    if (inv.effectiveTotal != null) return inv.effectiveTotal;
    if (inv.related) return null; // api: the server says when there are adjustments
    const adj = relationsOf(inv)?.referencedBy.filter((r) => r.relation === "adjusts" && r.total != null) ?? [];
    return adj.length ? inv.total + adj.reduce((s, r) => s + (r.total ?? 0), 0) : null;
}

/**
 * VAT of one line (§3.14): the backend's reconciled `tax_amount` when present; otherwise amount × rate rounded to the
 * currency's unit — a display fallback for mock data / older backends, not the reconciliation itself. Notes and
 * non-positive rates (KCT / KKKNT) carry no tax.
 */
export function lineTaxOf(inv: Invoice, it: InvoiceItem): number {
    if (it.taxAmount != null) return it.taxAmount;
    if (it.kind === "note" || it.vatRate <= 0) return 0;
    const unit = invoiceCurrency(inv.currency) === "VND" ? 1 : 100;
    return Math.round((it.amount * it.vatRate) / 100 * unit) / unit;
}

/** Fee total of an invoice: `fee` from the backend, else Σ fee lines (0 when none). */
export const feeOf = (inv: Invoice) => inv.fee ?? (inv.fees ?? []).reduce((s, f) => s + f.amount, 0);

/** Item names shown in the list cell (v1.2 B7): the row preview (api) or the lines' names (mock / detail loaded). */
export function itemNamesOf(inv: Invoice): { names: string[]; count: number } {
    if (inv.itemNames) return { names: inv.itemNames, count: Math.max(inv.itemCount ?? 0, inv.itemNames.length) };
    const names = inv.items.filter((i) => i.kind !== "note").map((i) => i.name);
    return { names, count: names.length };
}

/** VAT rate labels of an invoice (column "Thuế suất"): the row's labels (api) or the lines' rates (mock). */
export function vatRatesOf(inv: Invoice): string[] {
    if (inv.vatRates) return inv.vatRates;
    const lines = inv.items.filter((i) => i.kind !== "note");
    return Array.from(new Set(lines.map((i) => i.vatLabel || vatRateText(i.vatRate))));
}

export function kpisFor(taxId: string, from: string, to: string, rows: Invoice[]): InvoiceKpis {
    const live = rows.filter(counts);
    const all = companyInvoices(taxId).filter((i) => i.issueDate >= from && i.issueDate <= to && counts(i));
    const sales = all.filter((i) => i.direction === "sales");
    const purchase = all.filter((i) => i.direction === "purchase");
    const sum = (xs: Invoice[], f: (i: Invoice) => number) => xs.reduce((s, i) => s + f(i), 0);
    return {
        fee: sum(live, (i) => toVnd(i, "fee")),
        byCurrency: totalsByCurrency(rows),
        count: rows.length,
        preTax: sum(live, (i) => toVnd(i, "preTax")),
        tax: sum(live, (i) => toVnd(i, "tax")),
        total: sum(live, (i) => toVnd(i, "total")),
        missingXml: rows.filter(isMissingXml).length,
        missingPdf: rows.filter(isMissingPdf).length,
        salesCount: sales.length,
        purchaseCount: purchase.length,
        salesTotal: sum(sales, (i) => toVnd(i, "total")),
        purchaseTotal: sum(purchase, (i) => toVnd(i, "total")),
    };
}

/*
 * List screen data (docs/issues/weinvoice-invoice-list-server-paging-2026-11-18.md).
 *  - api mode: ONE page per call — `GET /invoices` with every filter, sort and page (newest first by default);
 *    KPIs, incomplete periods, "select all" ids and filter options come from the server. The returned rows are
 *    merged into the store so the detail modal, tags and file actions keep working on them.
 *  - mock mode: filtered / counted / paged over the in-memory store, as before.
 */

/** Bumped whenever the server-side list may have changed (sync, upload, fetched XML) → the list asks again. */
let listVersion = 0;
const listVersionListeners = new Set<() => void>();

export function bumpInvoiceList(): void {
    listVersion++;
    listVersionListeners.forEach((l) => l());
}

export function useInvoiceListVersion(): number {
    return useSyncExternalStore(
        (l) => {
            listVersionListeners.add(l);
            return () => listVersionListeners.delete(l);
        },
        () => listVersion,
        () => listVersion,
    );
}

/** Server KPI block (`InvoiceKpis`, VND), camelCased by the transport. */
type InvoiceKpisWire = {
    count?: number;
    preTax?: number;
    tax?: number;
    total?: number;
    missingXml?: number;
    noCodeMissingXml?: number;
    missingXmlAll?: number;
    missingPdf?: number;
    salesCount?: number;
    purchaseCount?: number;
    periodSalesCount?: number;
    periodPurchaseCount?: number;
    salesTotal?: number;
    purchaseTotal?: number;
    /** UI Spec v1.2: Σ fees (VND) and the totals bar rows. */
    fee?: number;
    byCurrency?: { currency?: string | null; count?: number; preTax?: number; tax?: number; fee?: number; total?: number; totalVnd?: number; missingRate?: number | null }[] | null;
};

/** Query string of `GET /invoices` / `/invoices/ids` (sent snake_case; lists comma-joined for Spring). */
function listParams(q: Omit<InvoiceQuery, "page" | "size">): Record<string, unknown> {
    const join = (xs?: string[]) => (xs && xs.length ? xs.join(",") : undefined);
    // The "HĐ thiếu XML" chip narrows the XML select: it wins when both are set.
    const xml = q.missingXml === "all" ? "missing_all" : q.missingXml === "coded" ? "missing_coded" : q.xml && q.xml !== "all" ? q.xml : undefined;
    const provider = !q.provider || q.provider === "all" ? undefined : q.provider === "__none" ? "no_code" : q.provider === "__needcode" ? "needs_code" : q.provider;
    return {
        companyMst: q.taxId,
        direction: q.direction,
        from: q.from,
        to: q.to,
        keyword: q.keyword?.trim() || undefined,
        xml,
        pdf: q.pdf && q.pdf !== "all" ? q.pdf : undefined,
        statuses: join(q.statuses),
        kind: q.kind && q.kind !== "all" ? q.kind : undefined,
        tagIds: join(q.tagIds),
        provider,
        excludeTaxIds: join(q.excludeTaxIds),
        sortField: q.sort?.field,
        sortDirection: q.sort?.dir,
    };
}

/**
 * The list filter as a JSON body (`InvoiceFilter` of the export endpoints) — same fields as {@link listParams} but list
 * values as arrays (a JSON body does not split comma-joined strings). `ids` = the ticked rows (UI Spec v1.1 §3.6).
 */
export function listFilterBody(q: Omit<InvoiceQuery, "page" | "size">, ids?: string[]): Record<string, unknown> {
    const p = listParams(q);
    const arr = (xs?: string[]) => (xs && xs.length ? xs : undefined);
    return { ...p, statuses: arr(q.statuses), tagIds: arr(q.tagIds), excludeTaxIds: arr(q.excludeTaxIds), ids: arr(ids) };
}

export type InvoiceListResult = InvoicePage & {
    /** Coded invoices without XML (the Excel pre-check, "Lấy XML còn thiếu"). */
    missingXmlCoded: number;
    incomplete: { month: string; fetched: number; total: number }[];
};

/** Merge server rows into the store (keeps the detail / files already loaded for an invoice). */
function cacheRows(rows: InvoiceRowWire[]): Invoice[] {
    let fresh: Invoice[] = [];
    setState((s) => {
        const byId = new Map(s.invoices.map((i, at) => [i.id, at]));
        fresh = rows.map((r) => {
            const at = byId.get(String(r.id));
            const inv = fromRow(r, at === undefined ? undefined : s.invoices[at]);
            if (at === undefined) s.invoices.push(inv);
            else s.invoices[at] = inv;
            return inv;
        });
    });
    return fresh;
}

export async function listInvoices(q: InvoiceQuery): Promise<InvoiceListResult> {
    if (DATA_SOURCE === "api") {
        const res = await wiGet<InvoiceListWire>("/invoices", { ...listParams(q), page: Math.max(0, q.page - 1), size: q.size });
        const rows = cacheRows(res?.rows ?? []);
        const k = (res?.kpis ?? {}) as InvoiceKpisWire;
        const coded = num(k.missingXml);
        return {
            rows,
            totalCount: num(res?.totalCount),
            kpis: {
                count: num(k.count),
                preTax: num(k.preTax),
                tax: num(k.tax),
                total: num(k.total),
                // an older backend without `missing_xml_all`: coded + no-code
                missingXml: k.missingXmlAll != null ? num(k.missingXmlAll) : coded + num(k.noCodeMissingXml),
                missingPdf: num(k.missingPdf),
                salesCount: num(k.periodSalesCount ?? k.salesCount),
                purchaseCount: num(k.periodPurchaseCount ?? k.purchaseCount),
                salesTotal: num(k.salesTotal),
                purchaseTotal: num(k.purchaseTotal),
                fee: num(k.fee),
                // an older backend without `by_currency`: its amounts are VND already → one VND row
                byCurrency: k.byCurrency
                    ? k.byCurrency.map((c) => ({ currency: invoiceCurrency(c.currency), count: num(c.count), preTax: num(c.preTax), tax: num(c.tax), fee: num(c.fee), total: num(c.total), totalVnd: num(c.totalVnd), missingRate: num(c.missingRate) }))
                    : num(k.count)
                      ? [{ currency: "VND", count: num(k.count), preTax: num(k.preTax), tax: num(k.tax), fee: num(k.fee), total: num(k.total), totalVnd: num(k.total), missingRate: 0 }]
                      : [],
            },
            allIds: [],
            missingXmlCoded: coded,
            incomplete: (res?.incompletePeriods ?? []).map((p) => ({ month: p.month, fetched: num(p.got), total: num(p.total) })),
        };
    }
    const rows = filterInvoices(q);
    return {
        rows: rows.slice((q.page - 1) * q.size, q.page * q.size),
        totalCount: rows.length,
        kpis: kpisFor(q.taxId, q.from, q.to, rows),
        allIds: rows.map((r) => r.id),
        missingXmlCoded: rows.filter(isCodedMissingXml).length,
        incomplete: getState()
            .incomplete.filter((x) => x.taxId === q.taxId && x.month >= q.from.slice(0, 7) && x.month <= q.to.slice(0, 7))
            .map((x) => ({ month: x.month, fetched: x.fetched, total: x.total })),
    };
}

/** Every id of the filtered list ("select all", actions without a selection). Server: `GET /invoices/ids` (≤ 20,000). */
export async function listInvoiceIds(q: Omit<InvoiceQuery, "page" | "size">): Promise<string[]> {
    if (DATA_SOURCE === "api") return ((await wiGet<string[] | null>("/invoices/ids", listParams(q))) ?? []).map(String);
    return filterInvoices(q).map((i) => i.id);
}

export type ListFacets = {
    /** "Phát hành qua" options: provider MST → label + count, most frequent first. */
    providers: { key: string; label: string; n: number }[];
    /** Invoices without a known provider / still needing a lookup code. */
    none: number;
    needsCode: number;
    /** "Loại trừ MST" options, by name. */
    partners: { taxId: string; name: string }[];
};

type FacetsWire = {
    providers?: { key: string; name: string | null; known: boolean; count: number }[] | null;
    needsCode?: number;
    partners?: { taxId: string; name: string | null; count: number }[] | null;
};

/** Filter options of one MST, direction and period (other filters ignored). */
export async function invoiceFacets(taxId: string, direction: Direction, from: string, to: string): Promise<ListFacets> {
    if (DATA_SOURCE === "api") {
        const f = await wiGet<FacetsWire | null>("/invoices/facets", { companyMst: taxId, direction, from, to });
        const providers: ListFacets["providers"] = [];
        let none = 0;
        for (const p of f?.providers ?? []) {
            // not in the catalogue counts as "unknown provider", like providerKeyOf() on a row
            if (p.key === "no_code" || !p.known) none += num(p.count);
            else providers.push({ key: p.key, label: findProvider(p.key)?.name ?? p.name ?? p.key, n: num(p.count) });
        }
        return {
            providers,
            none,
            needsCode: num(f?.needsCode),
            partners: (f?.partners ?? []).map((p) => ({ taxId: p.taxId, name: p.name ?? p.taxId })),
        };
    }
    const scope = filterInvoices({ taxId, direction, from, to });
    const m = new Map<string, { label: string; n: number }>();
    const partners = new Map<string, string>();
    let none = 0;
    let needsCode = 0;
    scope.forEach((i) => {
        const k = providerKeyOf(i);
        if (!k) none++;
        else m.set(k, { label: findProvider(k)?.name ?? i.provider ?? k, n: (m.get(k)?.n ?? 0) + 1 });
        if (needsLookupCode(i)) needsCode++;
        const p = partnerOf(i);
        partners.set(p.taxId, p.name);
    });
    return {
        providers: Array.from(m.entries())
            .map(([key, v]) => ({ key, label: v.label, n: v.n }))
            .sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)),
        none,
        needsCode,
        partners: Array.from(partners.entries())
            .map(([taxId, name]) => ({ taxId, name }))
            .sort((a, b) => a.name.localeCompare(b.name)),
    };
}

export function getInvoice(id: string): Invoice | undefined {
    return getState().invoices.find((i) => i.id === id);
}

export function getInvoices(ids: string[]): Invoice[] {
    const set = new Set(ids);
    return getState().invoices.filter((i) => set.has(i.id));
}

function patchInvoice(id: string, fn: (inv: Invoice) => void) {
    setState((s) => {
        const inv = s.invoices.find((i) => i.id === id);
        if (inv) fn(inv);
    });
}

export async function setTags(ids: string[], tagId: string, on: boolean): Promise<void> {
    if (DATA_SOURCE === "api") await wiPut("/invoices/tags", { ids, tagId, on });
    const set = new Set(ids);
    setState((s) => {
        for (const inv of s.invoices) {
            if (!set.has(inv.id)) continue;
            const has = inv.tags.includes(tagId);
            if (on && !has) inv.tags.push(tagId);
            if (!on && has) inv.tags = inv.tags.filter((t) => t !== tagId);
        }
    });
}

/** `confirm` values of POST /invoices/{id}/files — repeatable: every answer given so far is resent. */
export type AddFileConfirm = "attach_anyway" | "replace";
/**
 * `needsConfirm` carries the backend `reasons[]` (spec § "Upload rules"): `pdf_not_matched` (answer
 * `attach_anyway`), `pdf_exists` (`replace`), `xml_key_mismatch` (`attach_anyway`). `duplicate` = the
 * record already has an XML. Mock mode always answers `{ ok: true }`.
 */
export type AddFileResult = { ok: true } | { ok: false; needsConfirm: string[] } | { ok: false; duplicate: true };

const mergeFile = (inv: Invoice, file: InvoiceFile) => {
    inv.files = [...inv.files.filter((f) => f.kind === "attachment" || f.kind !== file.kind), file];
};

/**
 * Adds a file to the record; a new PDF / XML replaces the previous one of the same kind (§3.5).
 * api mode: `POST /invoices/{id}/files` (multipart `kind`, `file`, `confirm` repeated) with `opts.blob`
 * (or the XML `content`). `ok` stores the returned `file`; a matching XML also returns a `request_id`
 * (engine import) — the record is reloaded when that request finishes.
 */
export async function addFile(id: string, file: InvoiceFile, opts: { blob?: Blob; confirm?: AddFileConfirm[] } = {}): Promise<AddFileResult> {
    if (DATA_SOURCE === "api") {
        const blob = opts.blob ?? (file.content !== undefined ? new Blob([file.content], { type: "application/xml" }) : undefined);
        if (!blob) throw new WeInvoiceApiError("WBE_CLIENT_NO_FILE", "No file content to upload.");
        const form = new FormData();
        form.append("kind", file.kind);
        form.append("file", blob instanceof File ? blob : new File([blob], file.name, { type: blob.type }));
        for (const c of new Set(opts.confirm ?? [])) form.append("confirm", c);
        const res = await wiUpload<FileUploadResultWire | null>(`/invoices/${encodeURIComponent(id)}/files`, form);
        if (res?.status === "needs_confirm") return { ok: false, needsConfirm: res.reasons ?? [] };
        if (res?.status === "duplicate") return { ok: false, duplicate: true };
        if (res?.file) {
            const stored = normalizeFile(res.file);
            patchInvoice(id, (inv) => mergeFile(inv, stored));
            // The server decides the final file list (an uploaded PDF replaces the provider PDF, the GDT copy
            // drops out): reload it now so the record and the viewer follow without reopening the modal. An XML
            // handed to the engine (request_id) is reloaded when that request ends instead.
            if (!res.requestId) void loadInvoiceDetail(id).catch(() => undefined);
        } else await loadInvoiceDetail(id);
        if (res?.requestId) followRequest(id, res.requestId);
        return { ok: true };
    }
    patchInvoice(id, (inv) => mergeFile(inv, file));
    return { ok: true };
}

/**
 * Lookup code typed by the user (code or whole link). api mode: `PUT /invoices/{id}/lookup-code`
 * `{code, company_code?}` → `{request_id, subject}` — the backend saves the code and queues a PDF fetch
 * with it. The record is reloaded at once (the code is saved) and again when the engine request ends;
 * the caller is not held for the PDF fetch (it stays `queued` until the engine worker picks it up).
 */
export async function setLookupCode(id: string, code: string, companyCode?: string): Promise<void> {
    if (DATA_SOURCE === "api") {
        const res = await wiPut<RequestAcceptedWire | null>(`/invoices/${encodeURIComponent(id)}/lookup-code`, { code: code.trim(), companyCode: companyCode || undefined });
        patchInvoice(id, (inv) => {
            inv.lookupCode = code.trim();
        });
        // Best effort: the PUT succeeded; a failed re-read must not report the save as failed.
        await loadInvoiceDetail(id).catch(() => undefined);
        if (res?.requestId) followRequest(id, res.requestId);
        return;
    }
    patchInvoice(id, (inv) => {
        inv.lookupCode = code.trim();
    });
}

/** Only files the user uploaded / received by email may be removed (§3.5); api mode: the backend decides (`WBE3007`). */
export async function removeFile(id: string, fileId: string): Promise<void> {
    const inv = getInvoice(id);
    const f = inv?.files.find((x) => x.id === fileId);
    if (!f) return;
    if (DATA_SOURCE === "api") await wiDelete(`/invoices/${encodeURIComponent(id)}/files/${encodeURIComponent(fileId)}`);
    else if (!isDeletableFile(f)) throw new Error("protected_file");
    patchInvoice(id, (x) => {
        x.files = x.files.filter((y) => y.id !== fileId);
    });
}

/** XML of the record: the uploaded original when we have it, otherwise a rendering of the record. */
export function xmlContent(inv: Invoice): string | null {
    const f = inv.files.find((x) => x.kind === "xml");
    if (!f) return null;
    return f.content ?? buildInvoiceXml(inv);
}

/**
 * Save one file of the record. api mode: `GET /invoices/{id}/files/{file_id}` (any kind). mock: the XML
 * text (`xmlContent`) — PDFs are opened through their object URL instead.
 */
export async function downloadInvoiceFile(inv: Invoice, file: InvoiceFile): Promise<void> {
    if (DATA_SOURCE === "api") {
        const { blob, fileName } = await wiDownload("get", `/invoices/${encodeURIComponent(inv.id)}/files/${encodeURIComponent(file.id)}`, { fallbackName: file.name });
        downloadBlob(blob, fileName);
        return;
    }
    const x = file.kind === "xml" ? (file.content ?? xmlContent(inv)) : null;
    if (x) downloadBlob(new Blob([x], { type: "application/xml" }), file.name);
}

/**
 * api mode: the file as a session object URL (for the PDF viewer). The backend `url` is an API path
 * that needs the Bearer token, so it cannot be used as an `<iframe src>`; the caller revokes the URL.
 */
export async function invoiceFileObjectUrl(invoiceId: string, file: Pick<InvoiceFile, "id" | "name" | "kind">): Promise<string> {
    const { blob } = await wiDownload("get", `/invoices/${encodeURIComponent(invoiceId)}/files/${encodeURIComponent(file.id)}`, { fallbackName: file.name });
    return URL.createObjectURL(file.kind === "pdf" ? new Blob([blob], { type: "application/pdf" }) : blob);
}

/** PDFs the viewer tries, in order: uploaded → provider original → GDT copy; files the server lacks are left out. */
export function pdfCandidates(inv: Pick<Invoice, "files" | "gdtPdf">): InvoiceFile[] {
    const pdfs = inv.files.filter((f) => f.kind === "pdf" && !f.missing);
    const ordered = [...pdfs.filter((f) => f.origin === "upload"), ...pdfs.filter((f) => f.origin !== "upload")];
    return inv.gdtPdf && !inv.gdtPdf.missing ? [...ordered, inv.gdtPdf] : ordered;
}

/** "0106111222_1C26THH_00000123" — base name shared by every file of the record. */
export function fileBaseName(inv: Invoice): string {
    return `${inv.sellerTaxId}_${inv.templateNo}${inv.symbol}_${inv.number}`;
}

/** Fetch the GDT XML for invoices that have a GDT code but no XML yet (mock: ~0.3 s each). */
export async function fetchMissingXml(ids: string[], onProgress?: (done: number) => void): Promise<{ fetched: number; skippedNoCode: number }> {
    if (DATA_SOURCE === "api") {
        // `{company_mst, ids}` → `{queued, skipped_no_code, skipped_other, request_id}`; no request when nothing is fetchable.
        const companyMst = getState().activeTaxId || workingMstOf(ids);
        const res = await wiPost<FetchXmlResultWire | null>("/invoices/fetch-missing-xml", { companyMst, ids });
        const queued = res?.queued ?? 0;
        if (res?.requestId) {
            // OPEN: the spec does not name the `progress{}` keys of a fetch_xml request — `done` is read when present.
            const r = await waitForRequest(res.requestId, (p) => {
                const done = Number(p.progress?.done);
                if (Number.isFinite(done)) onProgress?.(Math.min(done, ids.length));
            });
            if (!FINISHED.has(r.status)) throw requestFailure(r);
            await reloadInvoicesOf(companyMst, ids);
        }
        onProgress?.(ids.length);
        return { fetched: queued, skippedNoCode: res?.skippedNoCode ?? 0 };
    }
    let fetched = 0;
    let skippedNoCode = 0;
    let done = 0;
    for (const id of ids) {
        const inv = getInvoice(id);
        if (inv && !inv.cqtCode) skippedNoCode++;
        else if (inv && !hasKind(inv, "xml")) {
            await sleep(250);
            const now = new Date().toISOString();
            await addFile(id, { id: `${id}-xml-${Date.now()}`, kind: "xml", name: `${fileBaseName(inv)}.xml`, size: 9_000, origin: "gdt", addedAt: now });
            fetched++;
        }
        onProgress?.(++done);
    }
    return { fetched, skippedNoCode };
}

export type ImportOutcome = "new" | "merged" | "duplicate";

/** De-dup import used by upload / email / XML viewer (§3.2). */
export async function importParsed(
    parsed: ParsedXml,
    raw: string,
    fileName: string,
    activeTaxId: string,
    source: "upload" | "email",
): Promise<{ outcome: ImportOutcome; invoice: Invoice } | { outcome: "foreign" }> {
    if (DATA_SOURCE === "api") return importViaUpload(raw, fileName, activeTaxId);
    const managed = new Set(getState().connections.map((c) => c.taxId));
    const direction: Direction | null =
        parsed.buyerTaxId === activeTaxId ? "purchase" : parsed.sellerTaxId === activeTaxId ? "sales" : managed.has(parsed.buyerTaxId) ? "purchase" : managed.has(parsed.sellerTaxId) ? "sales" : null;
    if (!direction) return { outcome: "foreign" };

    const now = new Date().toISOString();
    const xmlFile: InvoiceFile = { id: `xml-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, kind: "xml", name: fileName, size: raw.length, origin: source, addedAt: now, content: raw };
    const key = invoiceKey(parsed);
    const existing = getState().invoices.find((i) => invoiceKey(i) === key);
    if (existing) {
        if (hasKind(existing, "xml")) return { outcome: "duplicate", invoice: existing };
        await addFile(existing.id, xmlFile);
        return { outcome: "merged", invoice: getInvoice(existing.id)! };
    }
    const provider = findProvider(parsed.providerTaxId ?? parsed.provider);
    const invoice: Invoice = {
        ...parsed,
        id: `inv-u${Date.now()}${Math.random().toString(36).slice(2, 6)}`,
        direction,
        status: parsed.status ?? ("original" as InvoiceStatus),
        provider: provider?.name ?? parsed.provider ?? "",
        providerTaxId: provider?.taxId ?? parsed.providerTaxId,
        lookupCode: parsed.lookupCode ?? "",
        lookupUrl: provider?.lookupUrl ?? "",
        files: [xmlFile],
        tags: [],
        source,
        syncedAt: now,
    };
    setState((s) => {
        s.invoices.unshift(invoice);
    });
    return { outcome: "new", invoice };
}

/** Link behind the ↗ on the provider pill: the original invoice when possible, else the provider lookup page (§3.4). */
export function lookupHref(inv: Invoice): { url: string; direct: boolean } {
    // api mode (detail loaded): the backend resolved the link — `lookup{url, direct}`.
    const direct = (inv as ApiInvoice).lookupDirect;
    if (direct !== undefined && inv.lookupUrl) return { url: inv.lookupUrl, direct };
    const key = providerKeyOf(inv);
    const hit = originalInvoiceUrl(key, inv.lookupCode, { company: inv.lookupCompany ?? inv.sellerTaxId, sellerTaxId: inv.sellerTaxId, buyerTaxId: inv.buyerTaxId, number: inv.number });
    if (hit) return hit;
    return { url: inv.lookupUrl || findProvider(key)?.lookupUrl || "", direct: false };
}

/* ======================================================================================
 * API mode — wire shapes (camelCase after wire.ts camelize) and loaders.
 * Source: interface specification § "Invoices (screens 04, 05)" + the Java DTOs named below.
 * ==================================================================================== */

/** `InvoiceRow` — one list row. Amounts: `total` in the invoice currency, `total_vnd` = total × `exchange_rate`. */
type InvoiceRowWire = {
    id: string;
    direction: Direction;
    issueDate: string;
    templateNo: string | null;
    symbol: string | null;
    number: string | null;
    sellerTaxId: string | null;
    sellerName: string | null;
    buyerTaxId: string | null;
    buyerName: string | null;
    partnerTaxId?: string | null;
    partnerName?: string | null;
    currency: string | null;
    exchangeRate?: number | null;
    preTax: number | null;
    tax: number | null;
    total: number | null;
    totalVnd?: number | null;
    status: InvoiceStatus;
    kind?: "normal" | "cash_register" | "no_code" | null;
    cqtCode: string | null;
    provider: string | null;
    providerTaxId: string | null;
    providerKnown: boolean;
    hasXml: boolean;
    hasPdf: boolean;
    needsLookupCode: boolean;
    /** Lookup code / own link for the provider portal (hand-typed wins over the XML's); absent on older backends. */
    lookupCode?: string | null;
    lookupCodeCompany?: string | null;
    lookupUrl?: string | null;
    tagIds: string[] | null;
    source: InvoiceSource | null;
    syncedAt: string | null;
    /* UI Spec v1.2 (absent on older backends) */
    fee?: number | null;
    tradeDiscount?: number | null;
    poNumber?: string | null;
    dueDate?: string | null;
    dueText?: string | null;
    /** First item names (`InvoiceRow.ITEM_PREVIEW` = 3). */
    items?: string[] | null;
    itemCount?: number | null;
    vatRates?: string[] | null;
    related?: RelatedWire | null;
};

/** `InvoiceRow.Ref` — one related invoice; `id` null = original not stored. */
type RefWire = { id?: string | null; relation?: string | null; templateNo?: string | null; symbol?: string | null; number?: string | null; issueDate?: string | null; total?: number | null };
/** `InvoiceRow.Related` — `relation` = `replaces` / `adjusts` when this invoice names an original. */
type RelatedWire = { relation?: string | null; original?: RefWire | null; referencedBy?: RefWire[] | null };

/** `IncompletePeriod` — a month whose GDT list was only partly fetched. */
type IncompletePeriodWire = { month: string; got: number | null; total: number | null };

/** `InvoiceListResponse` — page `{rows, total_count, page, size}` + `kpis` (`InvoiceKpis`, VND) + `incomplete_periods`. */
type InvoiceListWire = {
    rows: InvoiceRowWire[] | null;
    totalCount: number;
    page: number;
    size: number;
    kpis?: unknown;
    incompletePeriods?: IncompletePeriodWire[] | null;
};

/** `InvoiceFileItem` — origin gdt · vendor · email · upload; `url` is an authenticated API path. */
type InvoiceFileWire = {
    id: string;
    /** `pdf_gdt` = the GDT copy of the PDF (printed from the GDT view page), listed only while there is no provider original. */
    kind: InvoiceFile["kind"] | "pdf_gdt";
    name: string | null;
    size: number | null;
    origin: InvoiceFile["origin"] | null;
    addedAt: string | null;
    deletable: boolean;
    url?: string | null;
};

type PartyWire = { taxId?: string | null; name?: string | null; address?: string | null };

/** `InvoiceDetail.Item` — `vat_rate`: 0 / 5 / 8 / 10, −1 = KCT, −2 = KKKNT, other percentages as their number. */
type InvoiceItemWire = {
    lineNo: number;
    lineKind?: number | null;
    code?: string | null;
    name: string | null;
    unit: string | null;
    qty: number | null;
    price: number | null;
    discount?: number | null;
    amount: number | null;
    vatRate: number | null;
    vatRateLabel?: string | null;
    /** §3.14 reconciled line VAT (0 for promotion / note / KCT / KKKNT lines). */
    taxAmount?: number | null;
    /** Line VAT as written in the XML. */
    taxXml?: number | null;
    /** `TLCKhau` — discount percent. */
    discountRate?: number | null;
};

/** `InvoiceDetail` — the row fields (party data under `seller` / `buyer`) plus the full record. */
type InvoiceDetailWire = {
    id: string;
    companyMst?: string;
    direction: Direction;
    issueDate: string;
    templateNo: string | null;
    symbol: string | null;
    number: string | null;
    seller?: PartyWire | null;
    buyer?: PartyWire | null;
    currency: string | null;
    exchangeRate?: number | null;
    preTax: number | null;
    tax: number | null;
    total: number | null;
    totalVnd?: number | null;
    paymentMethod?: string | null;
    status: InvoiceStatus;
    relatedId?: string | null;
    /** Related invoice named in the XML / GDT list: `replaces` / `adjusts` (it is the original) or `replaced_by` / `adjusted_by`. */
    related?: { relation?: string | null; id?: string | null; templateNo?: string | null; symbol?: string | null; number?: string | null; issueDate?: string | null; reason?: string | null } | null;
    /** Trade discount `TTCKTMai`. */
    discount?: number | null;
    fees?: { name?: string | null; amount?: number | null }[] | null;
    /* UI Spec v1.2 */
    fee?: number | null;
    poNumber?: string | null;
    dueDate?: string | null;
    dueText?: string | null;
    referencedBy?: RefWire[] | null;
    effectiveTotal?: number | null;
    cqtCode: string | null;
    provider: string | null;
    providerTaxId: string | null;
    providerKnown: boolean;
    lookup?: { code?: string | null; companyCode?: string | null; url?: string | null; direct?: boolean; manual?: boolean; needsCode?: boolean } | null;
    items?: InvoiceItemWire[] | null;
    /** §3.14 reconciliation (`VatReconciler.Result`); null without XML lines. Only status + totals are read here. */
    vat?: { status?: "match" | "round" | "abnormal" | null; totals?: { okTotal?: boolean | null } | null } | null;
    files?: InvoiceFileWire[] | null;
    tagIds?: string[] | null;
    source: InvoiceSource | null;
    syncedAt: string | null;
};

/** `FileUploadResult` of `POST /invoices/{id}/files`. */
type FileUploadResultWire = { status: "ok" | "needs_confirm" | "duplicate"; reasons: string[] | null; file: InvoiceFileWire | null; requestId: string | null };

/** `RequestAccepted` — engine work queued. */
type RequestAcceptedWire = { requestId: string; subject?: string | null };

/** `FetchXmlResult` of `POST /invoices/fetch-missing-xml`. */
type FetchXmlResultWire = { queued: number; skippedNoCode: number; skippedOther: number; requestId: string | null };

/** `UploadResponse` of `POST /uploads` and `GET /uploads/{upload_id}` (only the fields read here). */
type UploadResponseWire = {
    uploadId: string;
    status?: string | null;
    error?: string | null;
    files: { fileNo: number; name: string; outcome: "new" | "merged" | "duplicate" | "foreign" | "error" | "pdf_pending" | null; message?: string | null; invoiceId?: string | null }[] | null;
};

/**
 * Backend fields with no slot in the UI `Invoice` type (lib/weinvoice/types.ts is not edited here).
 * They ride along on the cached record (structuredClone keeps them) and are read through this type.
 */
export type ApiInvoice = Invoice & {
    providerKnown?: boolean;
    needsLookupCode?: boolean;
    lookupDirect?: boolean;
    exchangeRate?: number | null;
    totalVnd?: number | null;
};
type ApiFile = InvoiceFile & { deletable?: boolean };

/** `size` max 200 (spec § Conventions → Paging). */
const INVOICE_PAGE_SIZE = 200;
const UPLOAD_POLL_MS = 1000;
const UPLOAD_TIMEOUT_MS = 5 * 60_000;
/** Finished engine-request states (`partial` = finished with some failures). */
const FINISHED = new Set<EngineRequest["status"]>(["done", "partial"]);

const num = (v: number | string | null | undefined) => (v === null || v === undefined || v === "" ? 0 : Number(v));
const str = (v: string | null | undefined) => v ?? "";
/** The UI type knows −1 (KCT) only; KKKNT (−2) is shown as KCT, as lib/weinvoice/xml.ts already does for uploaded XML. */
const vatRateOf = (v: number | null | undefined) => (v === null || v === undefined ? 0 : v < 0 ? -1 : Number(v));

/** `line_kind` (QĐ 1233 `TChat`): 1 goods · 2 promotion · 3 discount · 4 note; 5 (special) and unknown → goods. */
const ITEM_KIND: Record<number, ItemKind> = { 1: "goods", 2: "promo", 3: "discount", 4: "note" };
const optNum = (v: number | string | null | undefined) => (v === null || v === undefined || v === "" ? undefined : Number(v));
const optStr = (v: string | null | undefined) => (v ? v : undefined);
/** Drop `undefined` values so optional v1.2 fields are absent (not `undefined`) on the cached record. */
const defined = <T extends object>(o: T): Partial<T> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
const linkOf = (v: string | null | undefined): "replaces" | "adjusts" | null => (v === "replaces" || v === "adjusts" ? v : null);

function toRef(r: RefWire): InvoiceRef {
    return {
        id: r.id != null && r.id !== "" ? String(r.id) : null,
        relation: linkOf(r.relation),
        templateNo: str(r.templateNo),
        symbol: str(r.symbol),
        number: str(r.number),
        issueDate: str(r.issueDate),
        total: r.total == null ? null : Number(r.total),
    };
}

/** `InvoiceRow.related` → UI relations; undefined when the row names no related invoice. */
function toRelations(r: RelatedWire | null | undefined, note?: string): InvoiceRelations | undefined {
    if (!r) return undefined;
    const relation = linkOf(r.relation);
    const original = relation && r.original ? toRef(r.original) : null;
    const referencedBy = (r.referencedBy ?? []).map(toRef);
    if (!original && !referencedBy.length) return undefined;
    return { relation: original ? relation : null, original, referencedBy, ...(original && note ? { note } : {}) };
}

/** `InvoiceDetail.Item` → UI line (v1.2: kind, code, discount, reconciled tax, rate label). */
function toItem(it: InvoiceItemWire): InvoiceItem {
    return {
        name: str(it.name),
        unit: str(it.unit),
        qty: num(it.qty),
        price: num(it.price),
        amount: num(it.amount),
        vatRate: vatRateOf(it.vatRate),
        ...defined({
            kind: it.lineKind != null ? (ITEM_KIND[it.lineKind] ?? "goods") : undefined,
            code: optStr(it.code),
            discount: optNum(it.discount),
            taxAmount: optNum(it.taxAmount),
            taxXml: optNum(it.taxXml),
            discountRate: optNum(it.discountRate),
            vatLabel: optStr(it.vatRateLabel),
        }),
    };
}

/** Detail `related` + `referenced_by` → UI relations (§3.15). */
function detailRelations(d: InvoiceDetailWire): InvoiceRelations | undefined {
    const rel = d.related;
    const relation = linkOf(rel?.relation);
    const original: InvoiceRef | null =
        relation && rel
            ? { id: rel.id ? String(rel.id) : null, relation: null, templateNo: str(rel.templateNo), symbol: str(rel.symbol), number: str(rel.number), issueDate: str(rel.issueDate), total: null }
            : null;
    let referencedBy = (d.referencedBy ?? []).map(toRef);
    // an older backend names the newer invoice only through `related` (`replaced_by` / `adjusted_by`)
    if (!referencedBy.length && rel && (rel.relation === "replaced_by" || rel.relation === "adjusted_by")) {
        referencedBy = [{ id: rel.id ? String(rel.id) : null, relation: rel.relation === "adjusted_by" ? "adjusts" : "replaces", templateNo: str(rel.templateNo), symbol: str(rel.symbol), number: str(rel.number), issueDate: str(rel.issueDate), total: null }];
    }
    if (!original && !referencedBy.length) return undefined;
    return { relation: original ? relation : null, original, referencedBy, ...(original && rel?.reason ? { note: rel.reason } : {}) };
}

/** Engine request that ended failed / cancelled → WeInvoiceApiError (`error` is the backend text). */
export function requestFailure(r: EngineRequest): WeInvoiceApiError {
    return new WeInvoiceApiError(`WBE_REQUEST_${String(r.status).toUpperCase()}`, r.error || r.status);
}

function normalizeFile(f: InvoiceFileWire): ApiFile {
    // `url` is dropped on purpose: it needs the Bearer token — files are fetched through wiDownload.
    return {
        id: String(f.id ?? ""),
        kind: f.kind === "pdf_gdt" ? "pdf" : (f.kind ?? "attachment"),
        name: str(f.name),
        size: num(f.size),
        origin: f.origin ?? "upload",
        addedAt: str(f.addedAt),
        deletable: !!f.deletable,
        // Engine file the DB points at but the server's disk does not have (e.g. fetched by another machine).
        ...(f.size === null || f.size === undefined ? { missing: true } : {}),
    };
}

/** The GDT copy of the PDF is kept apart from `files` so it never counts as "has PDF" (KPIs, filters, fetch button). */
function gdtPdfOf(files: InvoiceFileWire[] | null | undefined): { gdtPdf?: InvoiceFile } {
    const f = (files ?? []).find((x) => x.kind === "pdf_gdt");
    return f ? { gdtPdf: { ...normalizeFile(f), origin: "gdt" } } : {};
}

/**
 * `InvoiceRow` carries no file list: `has_xml` / `has_pdf` become marker files so `hasFile()` and the
 * XML / PDF columns keep working. Their ids are the backend ids of the engine copies (`xml` / `pdf`);
 * the real list (uploads included) arrives with the detail.
 */
const markerFiles = (r: InvoiceRowWire): ApiFile[] => [
    ...(r.hasXml ? [{ id: "xml", kind: "xml" as const, name: "", size: 0, origin: "gdt" as const, addedAt: "", deletable: false }] : []),
    ...(r.hasPdf ? [{ id: "pdf", kind: "pdf" as const, name: "", size: 0, origin: "vendor" as const, addedAt: "", deletable: false }] : []),
];

/**
 * Wire row → cached Invoice. Detail-only fields (items, addresses, lookup code, the real file list)
 * of a record already opened are kept while they still agree with the row (same XML / PDF presence).
 */
function fromRow(r: InvoiceRowWire, prev?: Invoice): ApiInvoice {
    const files = markerFiles(r);
    const sameFiles = !!prev && hasKind(prev, "xml") === r.hasXml && hasKind(prev, "pdf") === r.hasPdf;
    return {
        id: String(r.id),
        direction: r.direction,
        issueDate: r.issueDate,
        templateNo: str(r.templateNo),
        symbol: str(r.symbol),
        number: str(r.number),
        sellerTaxId: str(r.sellerTaxId),
        sellerName: str(r.sellerName),
        sellerAddress: prev?.sellerAddress ?? "",
        buyerTaxId: str(r.buyerTaxId),
        buyerName: str(r.buyerName),
        buyerAddress: prev?.buyerAddress ?? "",
        currency: invoiceCurrency(r.currency),
        preTax: num(r.preTax),
        tax: num(r.tax),
        total: num(r.total),
        status: r.status,
        ...(prev?.relatedId ? { relatedId: prev.relatedId } : {}),
        cqtCode: str(r.cqtCode),
        provider: str(r.provider),
        ...(r.providerTaxId ? { providerTaxId: r.providerTaxId } : {}),
        // The row carries the lookup code / own link, so "↗" opens the original without loading the detail first.
        lookupCode: r.lookupCode ?? prev?.lookupCode ?? "",
        ...((r.lookupCodeCompany ?? prev?.lookupCompany) ? { lookupCompany: (r.lookupCodeCompany ?? prev?.lookupCompany)! } : {}),
        lookupUrl: r.lookupUrl ?? prev?.lookupUrl ?? "",
        paymentMethod: prev?.paymentMethod ?? "",
        items: prev?.items ?? [],
        files: sameFiles ? prev!.files : files,
        // The GDT copy only stands in while there is no provider original.
        ...(prev?.gdtPdf && !r.hasPdf ? { gdtPdf: prev.gdtPdf } : {}),
        tags: r.tagIds ?? [],
        source: r.source ?? "gdt",
        syncedAt: str(r.syncedAt),
        providerKnown: !!r.providerKnown,
        needsLookupCode: !!r.needsLookupCode,
        ...(r.lookupUrl
            ? { lookupDirect: true }
            : (prev as ApiInvoice | undefined)?.lookupDirect !== undefined
              ? { lookupDirect: (prev as ApiInvoice).lookupDirect }
              : {}),
        exchangeRate: r.exchangeRate ?? null,
        totalVnd: r.totalVnd ?? null,
        // UI Spec v1.2 — row fields; detail-only ones (fee lines, effective value, link note) kept from an opened record
        ...defined({
            fee: optNum(r.fee) ?? prev?.fee,
            tradeDiscount: optNum(r.tradeDiscount) ?? prev?.tradeDiscount,
            poNumber: optStr(r.poNumber) ?? prev?.poNumber,
            dueDate: optStr(r.dueDate) ?? prev?.dueDate,
            dueText: optStr(r.dueText) ?? prev?.dueText,
            itemNames: r.items ?? prev?.itemNames,
            itemCount: r.itemCount ?? prev?.itemCount,
            vatRates: r.vatRates ?? prev?.vatRates,
            related: r.related !== undefined ? toRelations(r.related, prev?.related?.note) : prev?.related,
            fees: prev?.fees,
            effectiveTotal: prev?.effectiveTotal,
        }),
    };
}

/** `InvoiceDetail` → cached Invoice (replaces the list row; row-only previews are kept from `prev`). */
function fromDetail(d: InvoiceDetailWire, prev?: Invoice): ApiInvoice {
    const lookup = d.lookup ?? {};
    const items = (d.items ?? []).map(toItem);
    const named = items.filter((i) => i.kind !== "note");
    return {
        id: String(d.id),
        direction: d.direction,
        issueDate: d.issueDate,
        templateNo: str(d.templateNo),
        symbol: str(d.symbol),
        number: str(d.number),
        sellerTaxId: str(d.seller?.taxId),
        sellerName: str(d.seller?.name),
        sellerAddress: str(d.seller?.address),
        buyerTaxId: str(d.buyer?.taxId),
        buyerName: str(d.buyer?.name),
        buyerAddress: str(d.buyer?.address),
        currency: invoiceCurrency(d.currency),
        preTax: num(d.preTax),
        tax: num(d.tax),
        total: num(d.total),
        status: d.status,
        ...(d.relatedId ? { relatedId: String(d.relatedId) } : {}),
        cqtCode: str(d.cqtCode),
        provider: str(d.provider),
        ...(d.providerTaxId ? { providerTaxId: d.providerTaxId } : {}),
        lookupCode: str(lookup.code),
        ...(lookup.companyCode ? { lookupCompany: lookup.companyCode } : {}),
        lookupUrl: str(lookup.url),
        paymentMethod: str(d.paymentMethod),
        items,
        files: (d.files ?? []).filter((f) => f.kind !== "pdf_gdt").map(normalizeFile),
        ...gdtPdfOf(d.files),
        tags: d.tagIds ?? [],
        source: d.source ?? "gdt",
        syncedAt: str(d.syncedAt),
        providerKnown: !!d.providerKnown,
        needsLookupCode: !!lookup.needsCode,
        ...(lookup.url ? { lookupDirect: !!lookup.direct } : {}),
        exchangeRate: d.exchangeRate ?? null,
        totalVnd: d.totalVnd ?? null,
        // UI Spec v1.2
        ...defined({
            fee: optNum(d.fee) ?? (d.fees?.length ? d.fees.reduce((s, f) => s + num(f.amount), 0) : undefined),
            fees: d.fees ? d.fees.map((f) => ({ name: str(f.name), amount: num(f.amount) })) : undefined,
            tradeDiscount: optNum(d.discount),
            poNumber: optStr(d.poNumber),
            dueDate: optStr(d.dueDate),
            dueText: optStr(d.dueText),
            itemNames: d.items ? named.slice(0, 3).map((i) => i.name) : prev?.itemNames,
            itemCount: d.items ? named.length : prev?.itemCount,
            vatRates: d.items ? Array.from(new Set(items.filter((i) => i.kind !== "note").map((i) => i.vatLabel || vatRateText(i.vatRate)))) : prev?.vatRates,
            related: detailRelations(d) ?? (d.related === undefined && d.referencedBy === undefined ? prev?.related : undefined),
            effectiveTotal: optNum(d.effectiveTotal),
            vatCheck: d.vat?.status ? { status: d.vat.status, okTotal: d.vat.totals?.okTotal !== false } : undefined,
        }),
    };
}

const workingTaxIdOf = (i: Invoice) => (i.direction === "purchase" ? i.buyerTaxId : i.sellerTaxId);
const workingMstOf = (ids: string[]) => {
    const inv = ids.map(getInvoice).find(Boolean);
    return inv ? workingTaxIdOf(inv) : "";
};

/** Re-read the list of the years the given (cached) invoices fall in. */
/** The engine changed these invoices: re-read the cached ones, and let the list ask the server again. */
async function reloadInvoicesOf(taxId: string, ids: string[]) {
    await loadInvoicesByIds(taxId, ids.filter((id) => getInvoice(id)));
    bumpInvoiceList();
}

/**
 * Just these invoices from the server (`GET /invoices?ids=`), merged into the store — the upload screen and the
 * actions above need their rows without loading the whole year. api mode only.
 */
export async function loadInvoicesByIds(taxId: string, ids: string[]): Promise<void> {
    if (DATA_SOURCE !== "api" || !taxId) return;
    const unique = Array.from(new Set(ids));
    for (let at = 0; at < unique.length; at += INVOICE_PAGE_SIZE) {
        const chunk = unique.slice(at, at + INVOICE_PAGE_SIZE);
        const res = await wiGet<InvoiceListWire>("/invoices", { companyMst: taxId, ids: chunk.join(","), page: 0, size: chunk.length });
        cacheRows(res?.rows ?? []);
    }
}

const followUps = new Set<Promise<unknown>>();
/**
 * Follow an engine request in the background and reload the record when it finishes. Best effort: a
 * failure here only means the record is re-read the next time it is opened.
 */
function followRequest(id: string, requestId: string) {
    const p: Promise<unknown> = waitForRequest(requestId)
        .then(() => loadInvoiceDetail(id))
        .catch(() => undefined)
        .finally(() => followUps.delete(p));
    followUps.add(p);
}
/** Resolves once every background follow-up has settled (tests). */
export async function settleFollowUps(): Promise<void> {
    while (followUps.size) await Promise.all([...followUps]);
}

/**
 * Loader (remote.ts hydration): `GET /invoices` for both directions (`direction` blank) of the working
 * MST, the whole `year`, page by page (0-based `page`, `size` 200) until `total_count`; replaces that
 * MST's invoices in the store and its `incomplete_periods` (`got` → `fetched`). No-op in mock mode.
 */
export async function loadInvoices(taxId: string, year: number): Promise<void> {
    if (DATA_SOURCE !== "api" || !taxId) return;
    const rows: InvoiceRowWire[] = [];
    const periods = new Map<string, IncompletePeriodWire>();
    let sawPeriods = false;
    for (let page = 0; ; page++) {
        const res = await wiGet<InvoiceListWire>("/invoices", { companyMst: taxId, from: `${year}-01-01`, to: `${year}-12-31`, page, size: INVOICE_PAGE_SIZE });
        const batch = res?.rows ?? [];
        rows.push(...batch);
        if (res?.incompletePeriods) {
            sawPeriods = true;
            for (const p of res.incompletePeriods) periods.set(p.month, p);
        }
        if (!batch.length || rows.length >= (res?.totalCount ?? 0)) break;
    }
    setState((s) => {
        const prev = new Map(s.invoices.map((i) => [i.id, i]));
        const fresh = rows.map((r) => fromRow(r, prev.get(String(r.id))));
        const year4 = String(year);
        // Only this MST's invoices of this year are replaced — other years stay cached.
        s.invoices = [...s.invoices.filter((i) => workingTaxIdOf(i) !== taxId || i.issueDate.slice(0, 4) !== year4), ...fresh];
        if (sawPeriods) {
            s.incomplete = [
                ...s.incomplete.filter((x) => x.taxId !== taxId || x.month.slice(0, 4) !== year4),
                ...[...periods.values()].map((p) => ({ taxId, month: p.month, fetched: num(p.got), total: num(p.total) })),
            ];
        }
    });
}

/**
 * Detail (screen 05): `GET /invoices/{id}` (`InvoiceDetail`, files included) replaces the cached row.
 * Returns the stored invoice. Mock mode: returns the cached record.
 */
export async function loadInvoiceDetail(id: string): Promise<Invoice | undefined> {
    if (DATA_SOURCE !== "api") return getInvoice(id);
    const rec = await wiGet<InvoiceDetailWire>(`/invoices/${encodeURIComponent(id)}`);
    const inv = fromDetail({ ...rec, id: rec?.id ?? id }, getInvoice(String(rec?.id ?? id)));
    setState((s) => {
        const at = s.invoices.findIndex((i) => i.id === inv.id);
        if (at >= 0) s.invoices[at] = inv;
        else s.invoices.unshift(inv);
    });
    return getInvoice(inv.id);
}

/**
 * importParsed in api mode: `POST /uploads` (multipart `company_mst` + `files`) → `UploadResponse`;
 * `GET /uploads/{upload_id}` is polled until the file has an `outcome` (the engine de-dups per §3.2).
 */
async function importViaUpload(raw: string, fileName: string, activeTaxId: string): Promise<{ outcome: ImportOutcome; invoice: Invoice } | { outcome: "foreign" }> {
    const form = new FormData();
    form.append("company_mst", activeTaxId);
    form.append("files", new File([raw], fileName, { type: "application/xml" }));
    let res = await wiUpload<UploadResponseWire>("/uploads", form);
    if (!res?.uploadId) throw new WeInvoiceApiError("WBE_CLIENT_PARSE", "Response has no `upload_id`.");
    const uploadId = res.uploadId;

    const started = Date.now();
    const pick = (u: UploadResponseWire) => u.files?.find((f) => f.name === fileName) ?? u.files?.[0];
    let file = pick(res);
    while (!file?.outcome) {
        // OPEN: upload-level `status` values are not listed in the spec — `failed` / `error` with no file outcome ends the wait.
        if (res.status === "failed" || res.status === "error") throw new WeInvoiceApiError("WBE_UPLOAD_ERROR", res.error || res.status);
        if (Date.now() - started > UPLOAD_TIMEOUT_MS) throw new WeInvoiceApiError("WBE_TIMEOUT", "The engine did not finish in time.");
        await sleep(UPLOAD_POLL_MS);
        res = await wiGet<UploadResponseWire>(`/uploads/${encodeURIComponent(uploadId)}`);
        file = pick(res);
    }

    const outcome = file.outcome;
    if (outcome === "foreign") return { outcome: "foreign" };
    if (outcome === "error" || outcome === "pdf_pending") throw new WeInvoiceApiError("WBE_UPLOAD_ERROR", file.message || outcome);
    if (!file.invoiceId) throw new WeInvoiceApiError("WBE_CLIENT_PARSE", "Upload result has no `invoice_id`.");
    const invoice = await loadInvoiceDetail(file.invoiceId);
    if (!invoice) throw new WeInvoiceApiError("WBE_CLIENT_PARSE", "Imported invoice could not be loaded.");
    return { outcome, invoice };
}

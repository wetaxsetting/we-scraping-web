"use client";
/*
 * Hệ thống tài khoản · Tài khoản ngầm định · VTHH · Nhóm VTHH · Đơn vị tính (UI Spec v1.2 §3.16, §3.17) —
 * record docs/features/weinvoice/weinvoice-ledger-catalog-v1-2-2026-12-02.md.
 *
 * API only (backend record `weinvoice-ledger-catalog-v1-2-2026-12-02`, we-scraping-api), base
 * `/companies/{mst}`:
 *   GET  /ledger/accounts                       → { accounts[], customized, defaults, usage[{no,count}] }
 *   POST /ledger/accounts {account, original}   → Result      DELETE /ledger/accounts/{no} → Result
 *   PUT  /ledger/accounts/{no}/active {active}  → Result      POST /ledger/accounts/import {rows, mode} → summary
 *   POST /ledger/accounts/reset                 → chart       PUT /ledger/posting-defaults · POST …/reset → Result
 *   GET  /catalog                               → { groups[], units[], items[] }
 *   POST /catalog/groups {group, original} · PUT /catalog/groups/{code}/active · DELETE /catalog/groups/{code}
 *   POST /catalog/units · PUT /catalog/units/active {ids, active} · DELETE /catalog/units/{id} · GET /catalog/units/suggestions
 *   POST /catalog/items · POST /catalog/items/batch {items} · PUT /catalog/items/active · POST /catalog/items/delete
 *   POST /catalog/items/bulk {ids, patch} · GET /catalog/items/{id}/history
 *   Excel (built by the server — the browser never writes workbooks): GET /ledger/accounts/export[?template=true] ·
 *   POST /catalog/items/export[?template=true] {ids} · GET /catalog/units/export
 * `Result` = { ok, error, params, errors[{field,key,params}], id } — `error` / `key` are the i18n keys the screens show.
 *
 * The screens read synchronously (the prototype's shape): this module keeps the MST's chart and catalogue in a
 * cache that `useLedger(taxId)` loads, and every write re-reads the part it changed. Mock mode has no catalogue:
 * loading answers WBE3000 so the screen can say the feature needs the server.
 */
import { useEffect, useSyncExternalStore } from "react";
import { WeInvoiceApiError, wiDelete, wiDownload, wiGet, wiPost, wiPut } from "@/lib/api/weinvoice/http";
import { downloadBlob } from "@/lib/utils";
import { DATA_SOURCE } from "@/lib/api/weinvoice/source";

/* ================================================================== types (prototype lib/api/accounts.ts) */

export type Nature = "D" | "C" | "B" | "N";
export type TrackObject = "" | "customer" | "supplier" | "employee" | "any";
export type LedgerAccount = {
    no: string;
    name: string;
    parent?: string;
    nature: Nature;
    desc?: string;
    fx?: boolean;
    track?: TrackObject;
    trackBank?: boolean;
    nameEn?: string;
    nameKo?: string;
    active: boolean;
    std?: boolean;
};
export type PostingKey = "service" | "goods" | "vatIn" | "payable" | "receivable" | "revenue" | "revenueSvc" | "salesDisc" | "vatOut" | "feeOut";
export type PostingDefaults = Record<PostingKey, string>;
export const POSTING_KEYS: PostingKey[] = ["service", "goods", "vatIn", "payable", "receivable", "revenue", "revenueSvc", "salesDisc", "vatOut", "feeOut"];
export type SaveError = "no_required" | "name_required" | "no_format" | "duplicate" | "parent_missing" | "parent_prefix" | "parent_self" | "has_children";
export type DeleteError = "has_children" | "in_use";
export type ImportRow = { no: string; name: string; nature?: Nature; nameEn?: string; nameKo?: string; desc?: string; active?: boolean; parent?: string };
export type AccountImportSummary = { added: number; updated: number; skipped: number; errors: { no: string; err: string }[] };

/* ================================================================== types (prototype lib/api/catalog.ts) */

export type ItemType = "goods" | "service" | "material" | "product" | "tool";
export const ITEM_TYPES: ItemType[] = ["goods", "service", "material", "product", "tool"];
export type TaxRdc = "unknown" | "yes" | "no";
export const VAT_RATES = ["", "0", "5", "8", "10", "KCT", "KKKNT"] as const;
export type VatRateCd = (typeof VAT_RATES)[number];
export type AccKey = "invAcc" | "expAcc" | "revAcc" | "discAcc" | "allowAcc" | "rtnAcc";
export const ACC_KEYS: AccKey[] = ["invAcc", "expAcc", "revAcc", "discAcc", "allowAcc", "rtnAcc"];
export type ItemGroup = { code: string; name: string; prefix: string; active: boolean; std?: boolean; items?: number };
export type Unit = { id: string; name: string; desc: string; aliases: string; active: boolean; items?: number };
export type UnitConv = { unitId: string; rate: number; op: "mul" | "div"; desc: string };
export type Item = {
    id: string;
    code: string;
    name: string;
    type: ItemType;
    group: string;
    unitId: string;
    vatRate: VatRateCd;
    taxRdc: TaxRdc;
    invAcc: string;
    expAcc: string;
    revAcc: string;
    discAcc: string;
    allowAcc: string;
    rtnAcc: string;
    /** TK người dùng sửa tay — giữ khi đổi tính chất */
    accEdited: Partial<Record<AccKey, boolean>>;
    buyDesc: string;
    sellDesc: string;
    desc: string;
    sctGroup: string;
    convs: UnitConv[];
    active: boolean;
    createdAt: string;
    updatedAt: string;
    history?: { at: string; what: string }[];
};
export type ItemErr = { field: string; key: string; params?: Record<string, string> };
export type BulkPatch = Partial<Pick<Item, "group" | "vatRate" | "taxRdc" | "unitId" | AccKey>>;
export type ImportResult = { row: number; code: string; name: string; status: "new" | "update" | "skip" | "error"; msg?: string; item?: Item };

/** TK ngầm định theo tính chất (TT99, §3.17). Dịch vụ: không có TK kho; TK chi phí = chi phí khi mua. */
export const TYPE_DEFAULTS: Record<ItemType, Record<AccKey, string>> = {
    goods: { invAcc: "156", expAcc: "6321", revAcc: "5111", discAcc: "5211", allowAcc: "5213", rtnAcc: "5212" },
    product: { invAcc: "155", expAcc: "6322", revAcc: "5112", discAcc: "5211", allowAcc: "5213", rtnAcc: "5212" },
    material: { invAcc: "152", expAcc: "6321", revAcc: "5118", discAcc: "5211", allowAcc: "5213", rtnAcc: "5212" },
    tool: { invAcc: "153", expAcc: "6321", revAcc: "5118", discAcc: "5211", allowAcc: "5213", rtnAcc: "5212" },
    service: { invAcc: "", expAcc: "6427", revAcc: "5113", discAcc: "5211", allowAcc: "5213", rtnAcc: "5212" },
};
export const TYPE_GROUP: Record<ItemType, string> = { goods: "HH", service: "DV", material: "NVL", product: "TP", tool: "CCDC" };
export const TYPE_VI: Record<ItemType, string> = { goods: "Hàng hoá", service: "Dịch vụ", material: "Nguyên vật liệu", product: "Thành phẩm", tool: "Công cụ dụng cụ" };
export const EXCEL_HEAD = ["Mã (*)", "Tên (*)", "Tính chất", "Nhóm VTHH", "Đơn vị tính chính", "Thuế suất GTGT (%)", "Giảm thuế theo quy định", "Tài khoản kho", "TK chi phí", "TK doanh thu", "TK chiết khấu", "TK giảm giá", "TK trả lại", "Diễn giải khi mua", "Diễn giải khi bán", "Mô tả", "Trạng thái"];

/* ================================================================== wire */

type Result = { ok: boolean; error?: string | null; params?: Record<string, string>; errors?: ItemErr[]; id?: string | null };
type WireAccount = Omit<LedgerAccount, "parent"> & { parent?: string | null };
type ChartWire = { accounts: WireAccount[]; customized: boolean; defaults: PostingDefaults; usage: { no: string; count: number }[] };
type WireItem = Omit<Item, "accEdited" | "convs"> & { accEdited: AccKey[]; convs: { unitId: string; rate: number | string; op: "mul" | "div"; desc: string }[] };
type CatalogWire = { groups: ItemGroup[]; units: Unit[]; items: WireItem[] };

const base = (taxId: string) => `/companies/${encodeURIComponent(taxId)}`;

const toItem = (w: WireItem): Item => ({
    ...w,
    accEdited: Object.fromEntries((w.accEdited ?? []).map((k) => [k, true])),
    convs: (w.convs ?? []).map((c) => ({ ...c, rate: Number(c.rate) })),
});
const toWireItem = (it: Item) => ({
    ...it,
    accEdited: ACC_KEYS.filter((k) => it.accEdited?.[k]),
    history: undefined,
});

/* ================================================================== cache */

type Entry = {
    chart?: LedgerAccount[];
    customized?: boolean;
    defaults?: PostingDefaults;
    usage?: Record<string, number>;
    groups?: ItemGroup[];
    units?: Unit[];
    items?: Item[];
    loading?: boolean;
    error?: string;
};
let cache: Record<string, Entry> = {};
let version = 0;
const listeners = new Set<() => void>();
const emit = () => {
    version++;
    listeners.forEach((l) => l());
};
const entry = (taxId: string): Entry => cache[taxId] ?? {};
const patch = (taxId: string, p: Partial<Entry>) => {
    cache = { ...cache, [taxId]: { ...entry(taxId), ...p } };
    emit();
};

function requireApi() {
    if (DATA_SOURCE !== "api") throw new WeInvoiceApiError("WBE3000", "Hệ thống tài khoản và danh mục VTHH cần máy chủ WeInvoice.");
}

function applyChart(taxId: string, w: ChartWire) {
    patch(taxId, {
        chart: w.accounts.map((a) => ({ ...a, parent: a.parent || undefined })),
        customized: w.customized,
        defaults: w.defaults,
        usage: Object.fromEntries(w.usage.map((u) => [u.no, u.count])),
    });
}
function applyCatalog(taxId: string, w: CatalogWire) {
    patch(taxId, { groups: w.groups, units: w.units, items: w.items.map(toItem) });
}

export async function loadChart(taxId: string): Promise<void> {
    requireApi();
    applyChart(taxId, await wiGet<ChartWire>(`${base(taxId)}/ledger/accounts`));
}
export async function loadCatalog(taxId: string): Promise<void> {
    requireApi();
    applyCatalog(taxId, await wiGet<CatalogWire>(`${base(taxId)}/catalog`));
}

/** Test hook. */
export function _resetLedgerCache() {
    cache = {};
    emit();
}

const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
};

/**
 * Loads the MST's chart (and the item catalogue with `catalog: true`) once and re-renders the screen on every
 * change. Returns `{ ready, error }`; until ready the sync getters return empty lists.
 */
export function useLedger(taxId: string, opts: { catalog?: boolean } = {}): { ready: boolean; error?: string; version: number } {
    const v = useSyncExternalStore(subscribe, () => version, () => version);
    const e = entry(taxId);
    const need = !!taxId && !e.loading && !e.error && (!e.chart || (opts.catalog && !e.items));
    useEffect(() => {
        if (!need) return;
        patch(taxId, { loading: true, error: undefined });
        Promise.all([entry(taxId).chart ? null : loadChart(taxId), opts.catalog && !entry(taxId).items ? loadCatalog(taxId) : null])
            .then(() => patch(taxId, { loading: false }))
            .catch((err: unknown) => patch(taxId, { loading: false, error: err instanceof WeInvoiceApiError ? err.code : "WBE9999" }));
    }, [need, taxId, opts.catalog]);
    const ready = !!e.chart && (!opts.catalog || !!e.items);
    return { ready, error: e.error, version: v };
}

/** Lets the screen retry after an error. */
export function retryLedger(taxId: string) {
    patch(taxId, { error: undefined });
}

/* ================================================================== chart of accounts */

export function getChart(taxId: string): LedgerAccount[] {
    return entry(taxId).chart ?? [];
}
export function isCustomized(taxId: string): boolean {
    return !!entry(taxId).customized;
}
export async function resetChart(taxId: string): Promise<void> {
    requireApi();
    applyChart(taxId, await wiPost<ChartWire>(`${base(taxId)}/ledger/accounts/reset`));
}
export function hasChildren(list: LedgerAccount[], no: string): boolean {
    return list.some((a) => a.parent === no);
}
export function findAccount(taxId: string, no: string): LedgerAccount | undefined {
    return getChart(taxId).find((a) => a.no === no);
}
/** Can be used on a journal line / as a default: exists, active, no child accounts. */
export function postable(taxId: string, no: string): "ok" | "missing" | "inactive" | "parent" {
    const list = getChart(taxId);
    const a = list.find((x) => x.no === no);
    if (!a) return "missing";
    if (!a.active) return "inactive";
    if (hasChildren(list, no)) return "parent";
    return "ok";
}
/** Number of places the account is referenced (posting defaults, items; journal rules / vouchers). */
export function usageCount(taxId: string, no: string): number {
    return entry(taxId).usage?.[no] ?? 0;
}

/** Same rules as the server (`LedgerRules.validateAccount`) for instant feedback; the server re-checks. */
export function validate(list: LedgerAccount[], a: LedgerAccount, original?: string): SaveError | null {
    const no = a.no.trim();
    if (!no) return "no_required";
    if (!a.name.trim()) return "name_required";
    if (!/^[0-9]{3,10}$/.test(no)) return "no_format";
    if (no !== original && list.some((x) => x.no === no)) return "duplicate";
    if (a.parent) {
        if (a.parent === no || a.parent === original) return "parent_self";
        if (!list.some((x) => x.no === a.parent)) return "parent_missing";
        if (!no.startsWith(a.parent) || no.length <= a.parent.length) return "parent_prefix";
    }
    if (original && original !== no && hasChildren(list, original)) return "has_children";
    return null;
}

export async function saveAccount(taxId: string, a: LedgerAccount, original?: string): Promise<SaveError | null> {
    requireApi();
    const r = await wiPost<Result>(`${base(taxId)}/ledger/accounts`, { account: a, original: original ?? "" });
    if (!r.ok) return (r.error as SaveError) ?? "duplicate";
    await loadChart(taxId);
    return null;
}

export async function deleteAccount(taxId: string, no: string): Promise<{ err: DeleteError; u: number } | null> {
    requireApi();
    const r = await wiDelete<Result>(`${base(taxId)}/ledger/accounts/${encodeURIComponent(no)}`);
    if (!r.ok) return { err: r.error as DeleteError, u: Number(r.params?.u ?? 0) };
    await loadChart(taxId);
    return null;
}

/** Stop / resume using an account — cascades to its children. */
export async function setActive(taxId: string, no: string, active: boolean): Promise<void> {
    requireApi();
    await wiPut<Result>(`${base(taxId)}/ledger/accounts/${encodeURIComponent(no)}/active`, { active });
    await loadChart(taxId);
}

const NATURE_FROM_VI: Record<string, Nature> = { "dư nợ": "D", "dư có": "C", "lưỡng tính": "B", "không có số dư": "N" };

/**
 * Rows of the chart-of-accounts Excel (WeInvoice template or AMIS export, by column NAME); `aoa` = the first sheet
 * as arrays. `null` = no "Số tài khoản" header row. A column that is absent — or a blank / unrecognised cell — is
 * sent as `undefined`, so "Cập nhật" keeps the stored value (server: stored nature, or the parent's for a new
 * account) instead of resetting it (§3.16).
 */
export function parseAccountImport(aoa: unknown[][]): ImportRow[] | null {
    const hi = aoa.findIndex((r) => r.some((c) => String(c ?? "").trim().toLowerCase() === "số tài khoản"));
    if (hi < 0) return null;
    const h = aoa[hi].map((c) => String(c ?? "").trim().toLowerCase());
    const col = (...names: string[]) => h.findIndex((x) => names.includes(x));
    const c = { no: col("số tài khoản"), name: col("tên tài khoản"), nature: col("tính chất"), en: col("tên tiếng anh"), ko: col("tên tiếng hàn"), desc: col("diễn giải"), st: col("trạng thái"), parent: col("tài khoản tổng hợp", "tk tổng hợp") };
    const out: ImportRow[] = [];
    for (const r of aoa.slice(hi + 1)) {
        const no = String(r[c.no] ?? "").trim();
        if (!no) continue;
        const v = (i: number) => (i >= 0 ? String(r[i] ?? "").trim() : "");
        out.push({
            no,
            name: v(c.name),
            nature: NATURE_FROM_VI[v(c.nature).toLowerCase()],
            nameEn: v(c.en) || undefined,
            nameKo: v(c.ko) || undefined,
            desc: v(c.desc) || undefined,
            active: v(c.st) ? !/ngừng/i.test(v(c.st)) : undefined,
            parent: v(c.parent) || undefined,
        });
    }
    return out;
}

export async function importAccounts(taxId: string, rows: ImportRow[], mode: "add" | "update"): Promise<AccountImportSummary> {
    requireApi();
    const r = await wiPost<AccountImportSummary>(`${base(taxId)}/ledger/accounts/import`, { rows, mode });
    await loadChart(taxId);
    return r;
}

const EMPTY_DEFAULTS: PostingDefaults = { service: "", goods: "", vatIn: "", payable: "", receivable: "", revenue: "", revenueSvc: "", salesDisc: "", vatOut: "", feeOut: "" };
export function getDefaults(taxId: string): PostingDefaults {
    return entry(taxId).defaults ?? EMPTY_DEFAULTS;
}
/** `{ err: missing|inactive|parent, key }` when a default is not an active leaf account. */
export async function saveDefaults(taxId: string, d: PostingDefaults): Promise<{ err: string; key: string } | null> {
    requireApi();
    const r = await wiPut<Result>(`${base(taxId)}/ledger/posting-defaults`, d);
    if (!r.ok) return { err: r.error ?? "missing", key: r.params?.key ?? "" };
    await loadChart(taxId);
    return null;
}
export async function resetDefaults(taxId: string): Promise<void> {
    requireApi();
    await wiPost<Result>(`${base(taxId)}/ledger/posting-defaults/reset`);
    await loadChart(taxId);
}

/* ================================================================== posting-default versions (UI Spec v1.4 §3.25, F7) */

/** One version of the posting defaults: valid `from` – `to` (ISO, undefined = unbounded) on the invoice issue date. */
export type DefaultVersion = { from?: string; to?: string; defaults: PostingDefaults };
type WireVersion = { from: string | null; to: string | null; defaults: PostingDefaults };
const toVersion = (w: WireVersion): DefaultVersion => ({ from: w.from || undefined, to: w.to || undefined, defaults: w.defaults });

/** `GET /ledger/posting-default-versions` — oldest first; the server seeds the standard version on first use (D4). */
export async function listDefaultVersions(taxId: string): Promise<DefaultVersion[]> {
    requireApi();
    const r = await wiGet<{ versions: WireVersion[] }>(`${base(taxId)}/ledger/posting-default-versions`);
    return (r.versions ?? []).map(toVersion);
}

/**
 * Edits the version starting `versionFrom` (undefined = the first one): in place, or from `applyFrom` (the version ends the
 * day before, a new one starts there). Returns `{err, key, versions}` — `err` null on success; `apply_from` when the date is
 * not after the version start or outside it; `missing|inactive|parent` for an account.
 */
export async function saveDefaultVersion(taxId: string, versionFrom: string | undefined, d: PostingDefaults, applyFrom?: string): Promise<{ err: string | null; key: string; versions: DefaultVersion[] }> {
    requireApi();
    const r = await wiPut<{ result: Result; versions: WireVersion[] }>(`${base(taxId)}/ledger/posting-default-versions`, { versionFrom: versionFrom ?? "", applyFrom: applyFrom ?? "", defaults: d });
    const versions = (r.versions ?? []).map(toVersion);
    if (!r.result?.ok) return { err: r.result?.error ?? "missing", key: r.result?.params?.key ?? "", versions };
    await loadChart(taxId);
    return { err: null, key: "", versions };
}

/* ================================================================== text keys */

export const foldKey = (s: string): string =>
    (s ?? "")
        .normalize("NFD")
        .replace(/\p{M}+/gu, "")
        .replace(/đ/g, "d")
        .replace(/Đ/g, "D")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();
const lowerKey = (s: string): string => (s ?? "").trim().replace(/\s+/g, " ").toLowerCase();

/* ================================================================== groups */

export function getGroups(taxId: string): ItemGroup[] {
    return entry(taxId).groups ?? [];
}
export function groupUsage(taxId: string, code: string): number {
    return getGroups(taxId).find((g) => g.code === code)?.items ?? 0;
}
/** i18n key of the problem, or null when saved. */
export async function saveGroup(taxId: string, g: ItemGroup, original?: string): Promise<string | null> {
    requireApi();
    const r = await wiPost<Result>(`${base(taxId)}/catalog/groups`, { group: g, original: original ?? "" });
    if (!r.ok) return r.error ?? "cat.err.code_dup";
    await loadCatalog(taxId);
    return null;
}
export async function setGroupActive(taxId: string, code: string, active: boolean): Promise<void> {
    requireApi();
    await wiPut<Result>(`${base(taxId)}/catalog/groups/${encodeURIComponent(code)}/active`, { active });
    await loadCatalog(taxId);
}
export async function removeGroup(taxId: string, code: string): Promise<string | null> {
    requireApi();
    const r = await wiDelete<Result>(`${base(taxId)}/catalog/groups/${encodeURIComponent(code)}`);
    if (!r.ok) return r.error ?? "cat.err.group_used";
    await loadCatalog(taxId);
    return null;
}

/* ================================================================== units */

export function getUnits(taxId: string): Unit[] {
    return entry(taxId).units ?? [];
}
export const aliasList = (u: Pick<Unit, "aliases">): string[] =>
    (u.aliases ?? "")
        .split(";")
        .map((s) => s.trim())
        .filter(Boolean);
export function unitUsage(taxId: string, id: string): number {
    return getUnits(taxId).find((u) => u.id === id)?.items ?? 0;
}
export function unitName(taxId: string, id: string): string {
    return getUnits(taxId).find((u) => u.id === id)?.name ?? "";
}
/** Unit by name or alias (case-insensitive) — Excel import; later: invoice lines. */
export function findUnit(taxId: string, text: string): Unit | undefined {
    const k = lowerKey(text);
    if (!k) return undefined;
    const units = getUnits(taxId);
    return units.find((u) => lowerKey(u.name) === k) ?? units.find((u) => aliasList(u).some((a) => lowerKey(a) === k));
}
export async function saveUnit(taxId: string, u: Unit): Promise<{ err: string | null; params?: Record<string, string>; id?: string }> {
    requireApi();
    const r = await wiPost<Result>(`${base(taxId)}/catalog/units`, { ...u, id: u.id && /^\d+$/.test(u.id) ? u.id : "" });
    if (!r.ok) return { err: r.error ?? "cat.err.unit_dup", params: r.params };
    await loadCatalog(taxId);
    return { err: null, id: r.id ?? undefined };
}
export async function setUnitActive(taxId: string, ids: string[], active: boolean): Promise<void> {
    requireApi();
    await wiPut<Result>(`${base(taxId)}/catalog/units/active`, { ids, active });
    await loadCatalog(taxId);
}
export async function removeUnit(taxId: string, id: string): Promise<string | null> {
    requireApi();
    const r = await wiDelete<Result>(`${base(taxId)}/catalog/units/${encodeURIComponent(id)}`);
    if (!r.ok) return r.error ?? "cat.err.unit_used";
    await loadCatalog(taxId);
    return null;
}
/** Units on the MST's invoice lines that the catalogue does not know yet (name + number of lines). */
export async function unitsFromInvoices(taxId: string): Promise<{ name: string; count: number }[]> {
    requireApi();
    return wiGet<{ name: string; count: number }[]>(`${base(taxId)}/catalog/units/suggestions`);
}

/* ================================================================== items */

export function getItems(taxId: string): Item[] {
    return entry(taxId).items ?? [];
}
/** Next code of a group prefix: HH00001, HH00002… (largest number in use + 1; `taken` = codes not saved yet). */
export function nextCode(taxId: string, groupCode: string, taken: string[] = []): string {
    const g = getGroups(taxId).find((x) => x.code === groupCode);
    const prefix = g?.prefix ?? groupCode;
    const re = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\d{5,})$`, "i");
    let max = 0;
    for (const c of [...getItems(taxId).map((i) => i.code), ...taken]) {
        const m = re.exec(c);
        if (m) max = Math.max(max, Number(m[1]));
    }
    return prefix + String(max + 1).padStart(5, "0");
}
export function blankItem(taxId: string, type: ItemType): Item {
    const group = getGroups(taxId).some((g) => g.code === TYPE_GROUP[type]) ? TYPE_GROUP[type] : (getGroups(taxId)[0]?.code ?? "");
    return {
        id: "",
        code: group ? nextCode(taxId, group) : "",
        name: "",
        type,
        group,
        unitId: "",
        vatRate: "",
        taxRdc: "unknown",
        ...TYPE_DEFAULTS[type],
        accEdited: {},
        buyDesc: "",
        sellDesc: "",
        desc: "",
        sctGroup: "",
        convs: [],
        active: true,
        createdAt: "",
        updatedAt: "",
    };
}
/** Change the type: accounts follow the new type's defaults, except the ones set by hand. */
export function changeType(it: Item, type: ItemType): Item {
    const next: Item = { ...it, type };
    for (const k of ACC_KEYS) if (!it.accEdited[k]) next[k] = TYPE_DEFAULTS[type][k];
    return next;
}
/** Same name (warning only). */
export function sameName(taxId: string, it: Pick<Item, "id" | "name">): Item | undefined {
    const k = foldKey(it.name);
    return k ? getItems(taxId).find((x) => x.id !== it.id && foldKey(x.name) === k) : undefined;
}

/** Client copy of the server rules (`LedgerRules.validateItem`) — Excel preview; the server re-checks on save. */
export function validateItem(taxId: string, it: Item, items: Item[] = getItems(taxId)): ItemErr[] {
    const errs: ItemErr[] = [];
    if (!it.name.trim()) errs.push({ field: "name", key: "cat.err.name_required" });
    else if (it.name.trim().length > 255) errs.push({ field: "name", key: "cat.err.too_long" });
    const code = it.code.trim();
    if (!code) errs.push({ field: "code", key: "cat.err.code_required" });
    else if (!/^\S{1,25}$/.test(code)) errs.push({ field: "code", key: "cat.err.item_code_format" });
    else if (items.some((o) => o.id !== it.id && o.code.toLowerCase() === code.toLowerCase())) errs.push({ field: "code", key: "cat.err.code_dup" });
    if (!getGroups(taxId).some((g) => g.code === it.group)) errs.push({ field: "group", key: "cat.err.group_required" });
    const units = getUnits(taxId);
    if (it.unitId && !units.some((u) => u.id === it.unitId)) errs.push({ field: "unitId", key: "cat.err.unit_required" });
    for (const k of ACC_KEYS) {
        if (!it[k]) continue;
        const st = postable(taxId, it[k]);
        if (st !== "ok") errs.push({ field: k, key: `jn.acc_${st}` });
    }
    const seen = new Set<string>();
    it.convs.forEach((c, i) => {
        const f = `conv${i}`;
        if (!it.unitId) errs.push({ field: f, key: "cat.err.conv_need_main" });
        else if (!c.unitId || !units.some((u) => u.id === c.unitId)) errs.push({ field: f, key: "cat.err.conv_unit" });
        else if (c.unitId === it.unitId) errs.push({ field: f, key: "cat.err.conv_same" });
        else if (seen.has(c.unitId)) errs.push({ field: f, key: "cat.err.conv_dup" });
        else if (!(c.rate > 0)) errs.push({ field: f, key: "cat.err.conv_rate" });
        seen.add(c.unitId);
    });
    return errs;
}

/** Saves one item; field errors come back from the server. */
export async function saveItem(taxId: string, it: Item): Promise<ItemErr[]> {
    requireApi();
    const r = await wiPost<Result>(`${base(taxId)}/catalog/items`, toWireItem(it));
    if (!r.ok) return r.errors?.length ? r.errors : [{ field: "code", key: r.error ?? "cat.err.code_dup" }];
    await loadCatalog(taxId);
    await loadChart(taxId);
    return [];
}
export async function setItemsActive(taxId: string, ids: string[], active: boolean): Promise<void> {
    requireApi();
    await wiPut<Result>(`${base(taxId)}/catalog/items/active`, { ids, active });
    await loadCatalog(taxId);
}
/** Nothing references an item yet in this release → always deletable. */
export async function removeItems(taxId: string, ids: string[]): Promise<void> {
    requireApi();
    await wiPost<Result>(`${base(taxId)}/catalog/items/delete`, { ids });
    await loadCatalog(taxId);
    await loadChart(taxId);
}
export async function bulkUpdate(taxId: string, ids: string[], p: BulkPatch): Promise<ItemErr[]> {
    requireApi();
    const r = await wiPost<Result>(`${base(taxId)}/catalog/items/bulk`, { ids, patch: p });
    if (!r.ok) return r.errors ?? [];
    await loadCatalog(taxId);
    await loadChart(taxId);
    return [];
}
export async function itemHistory(taxId: string, id: string): Promise<{ at: string; by: string; what: string }[]> {
    requireApi();
    return wiGet(`${base(taxId)}/catalog/items/${encodeURIComponent(id)}/history`);
}

/* ================================================================== Excel import */

/**
 * Tính chất text (folded) → type. MISA's own names map too: "Vật tư hàng hoá" → goods; "Chỉ là diễn giải"
 * (a description-only line, no stock) has no own type among the 5 of §3.17 → service, the only type without an
 * inventory account.
 */
const TYPE_FROM: Record<string, ItemType> = {
    "hang hoa": "goods", "dich vu": "service", "nguyen vat lieu": "material", "vat tu": "material", "thanh pham": "product", "cong cu dung cu": "tool", "cong cu, dung cu": "tool",
    "vat tu hang hoa": "goods", "chi la dien giai": "service",
    goods: "goods", service: "service", material: "material", product: "product", tool: "tool",
};
const cellStr = (v: unknown): string => (v === null || v === undefined ? "" : String(v).trim());
/** Header (folded, without "(*)", "(%)") → field. Matches the WeInvoice template and MISA's export. */
const HEAD_FIELD: [RegExp, string][] = [
    [/^ma( vthh| hang)?$/, "code"],
    [/^ten( vthh| hang)?$/, "name"],
    [/^tinh chat$/, "type"],
    [/^nhom (vthh|vat tu.*)$/, "group"],
    [/^(don vi tinh chinh|dvt chinh|don vi tinh|dvt)$/, "unit"],
    [/^thue suat( gtgt)?$/, "vatRate"],
    [/^giam thue( theo quy dinh)?$/, "taxRdc"],
    [/^(tai khoan kho|tk kho)$/, "invAcc"],
    [/^(tk|tai khoan) chi phi$/, "expAcc"],
    [/^(tk|tai khoan) doanh thu$/, "revAcc"],
    [/^(tk|tai khoan) chiet khau$/, "discAcc"],
    [/^(tk|tai khoan) giam gia$/, "allowAcc"],
    [/^(tk|tai khoan) tra lai$/, "rtnAcc"],
    [/^dien giai khi mua$/, "buyDesc"],
    [/^dien giai khi ban$/, "sellDesc"],
    [/^mo ta$/, "desc"],
    [/^trang thai$/, "status"],
];
const fieldOf = (header: string): string | undefined => {
    const k = foldKey(header).replace(/\(\*\)|\(%\)/g, "").trim();
    return HEAD_FIELD.find(([re]) => re.test(k))?.[1];
};

/**
 * Reads the catalogue Excel (WeInvoice template or MISA export — by column NAME) into a per-row preview.
 * "Cập nhật" (`onDup = "update"`) only overwrites what the file says: a column that is absent, or a cell left empty,
 * keeps the stored value (type, group, unit, VAT rate, tax reduction, descriptions, status) — the same
 * "ô để trống = giữ nguyên" rule as bulk edit (§3.17). A new item takes the defaults.
 */
export function parseImport(taxId: string, rows: Record<string, unknown>[], onDup: "skip" | "update"): ImportResult[] {
    const groups = getGroups(taxId);
    const existing = getItems(taxId);
    const work: Item[] = [...existing];
    const takenCodes: string[] = [];
    const out: ImportResult[] = [];
    rows.forEach((raw, idx) => {
        const r: Record<string, string> = {};
        for (const [h, v] of Object.entries(raw)) {
            const f = fieldOf(h);
            if (f && !(f in r)) r[f] = cellStr(v);
        }
        const row = idx + 2;
        if (!r.code && !r.name) return;
        const dup = r.code ? work.find((x) => x.code.toLowerCase() === r.code.toLowerCase()) : undefined;
        if (dup && onDup === "skip") {
            out.push({ row, code: r.code, name: r.name || dup.name, status: "skip" });
            return;
        }
        const type = r.type ? TYPE_FROM[foldKey(r.type)] : (dup?.type ?? "goods");
        const notes: string[] = [];
        if (!type) {
            out.push({ row, code: r.code ?? "", name: r.name ?? "", status: "error", msg: "cat.err.type_invalid" });
            return;
        }
        const g = r.group ? groups.find((x) => x.code.toLowerCase() === r.group.toLowerCase() || foldKey(x.name) === foldKey(r.group)) : dup ? undefined : groups.find((x) => x.code === TYPE_GROUP[type]);
        const group = g?.code ?? "";
        let unitId = dup?.unitId ?? "";
        if (r.unit) {
            const u = findUnit(taxId, r.unit);
            if (u) unitId = u.id;
            else notes.push(`ĐVT "${r.unit}" chưa có trong danh mục`);
        }
        const vat = (r.vatRate ?? "").replace("%", "").trim().toUpperCase();
        const vatRate = vat && (VAT_RATES as readonly string[]).includes(vat) ? (vat as VatRateCd) : (dup?.vatRate ?? "");
        if (vat && !(VAT_RATES as readonly string[]).includes(vat)) notes.push(`Thuế suất "${r.vatRate}" không nhận được`);
        const rdcKey = foldKey(r.taxRdc ?? "");
        const taxRdc: TaxRdc = rdcKey === "co" || rdcKey === "yes" ? "yes" : rdcKey === "khong" || rdcKey === "no" ? "no" : dup?.taxRdc ?? "unknown";
        // an existing item that changes type: accounts follow the new type, except the ones set by hand (§3.17)
        const baseItem = dup ? changeType({ ...dup }, type) : blankItem(taxId, type);
        const it: Item = {
            ...baseItem,
            type,
            name: r.name || baseItem.name,
            group: group || baseItem.group,
            code: r.code || nextCode(taxId, group || baseItem.group, takenCodes),
            unitId,
            vatRate,
            taxRdc,
            buyDesc: r.buyDesc || baseItem.buyDesc,
            sellDesc: r.sellDesc || baseItem.sellDesc,
            desc: r.desc || baseItem.desc,
            active: r.status ? !foldKey(r.status).startsWith("ngung") : baseItem.active,
            accEdited: { ...baseItem.accEdited },
        };
        if (!dup) Object.assign(it, TYPE_DEFAULTS[type]);
        for (const k of ACC_KEYS) {
            if (r[k]) {
                it[k] = r[k];
                it.accEdited[k] = true;
            }
        }
        if (r.group && !g) notes.push(`Nhóm "${r.group}" chưa có → cat.err.group_required`);
        const errs = validateItem(taxId, it, work);
        if (errs.length) {
            out.push({ row, code: it.code, name: it.name, status: "error", msg: [...new Set(errs.map((e) => e.key))].join(" · ") });
            return;
        }
        takenCodes.push(it.code);
        if (dup) work[work.indexOf(dup)] = it;
        else work.push({ ...it, id: `new-${row}` });
        out.push({ row, code: it.code, name: it.name, status: dup ? "update" : "new", msg: notes.join(" · ") || undefined, item: it });
    });
    return out;
}

export type ImportApplied = {
    saved: number;
    /** Rows the server refused (the preview row turned into `status: "error"`, `msg` = the server's error keys). */
    failed: ImportResult[];
};
type BatchWire = { saved: number; rows?: { index: number; id?: string | null; code?: string; errors?: ItemErr[] }[] };

/**
 * Saves the "new" / "update" rows. The server re-validates every row against the catalogue as it stands after the
 * previous ones; the rows it refuses come back in `failed` (row number / code / name of the preview, reason keys)
 * so the screen can show them instead of dropping them.
 */
export async function applyImport(taxId: string, res: ImportResult[]): Promise<ImportApplied> {
    requireApi();
    const sent = res.filter((r) => (r.status === "new" || r.status === "update") && r.item);
    if (!sent.length) return { saved: 0, failed: [] };
    const r = await wiPost<BatchWire>(`${base(taxId)}/catalog/items/batch`, { items: sent.map((x) => toWireItem(x.item!)) });
    const failed: ImportResult[] = [];
    for (const row of r.rows ?? []) {
        if (!row.errors?.length) continue;
        const src = sent[row.index];
        if (!src) continue;
        failed.push({ row: src.row, code: src.code, name: src.name, status: "error", msg: [...new Set(row.errors.map((e) => e.key))].join(" · ") });
    }
    await loadCatalog(taxId);
    await loadChart(taxId);
    return { saved: r.saved, failed };
}

/* ================================================================== Excel downloads (server-built) */

async function save(p: Promise<{ blob: Blob; fileName: string }>) {
    const { blob, fileName } = await p;
    downloadBlob(blob, fileName);
}
/** Chart of accounts list, or the import template. */
export function downloadAccounts(taxId: string, template = false): Promise<void> {
    requireApi();
    return save(wiDownload("get", `${base(taxId)}/ledger/accounts/export`, { params: template ? { template: true } : undefined, fallbackName: template ? "Mau_nhap_danh_muc_tai_khoan.xlsx" : `Danh_muc_tai_khoan_${taxId}.xlsx` }));
}
/** The items the screen shows (`ids`, in display order), or the import template. */
export function downloadItems(taxId: string, ids: string[], template = false): Promise<void> {
    requireApi();
    return save(wiDownload("post", `${base(taxId)}/catalog/items/export`, { params: template ? { template: true } : undefined, body: { ids }, fallbackName: template ? "Mau_nhap_VTHH.xlsx" : `Danh_muc_VTHH_${taxId}.xlsx` }));
}
export function downloadUnits(taxId: string): Promise<void> {
    requireApi();
    return save(wiDownload("get", `${base(taxId)}/catalog/units/export`, { fallbackName: `Don_vi_tinh_${taxId}.xlsx` }));
}

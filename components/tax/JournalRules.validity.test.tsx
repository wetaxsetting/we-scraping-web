import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ request: vi.fn(), source: { DATA_SOURCE: "api" as "api" | "mock" } }));

vi.mock("@/lib/axios", async (io) => {
    const real = await io<typeof import("@/lib/axios")>();
    return { ...real, api: { ...real.api, request: h.request } };
});
vi.mock("@/lib/api/weinvoice/source", () => h.source);
vi.mock("next/navigation", () => ({
    useSearchParams: () => new URLSearchParams(),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
    usePathname: () => "/tax/journal-rules",
}));

import { versionFor, versionLabel } from "@/components/tax/DefaultsBlock";
import { periodQuery, readPeriodQuery, RulesPanel } from "@/components/tax/JournalPage";
import { DialogProvider } from "@/components/shared/dialog";
import { periodsOverlap, ruleMatches, validityOf, type JournalEntry, type JournalRule, type Period } from "@/lib/api/weinvoice/journal";
import { _resetLedgerCache, getChart, getDefaults, loadChart } from "@/lib/api/weinvoice/ledger";
import { LocaleProvider } from "@/lib/i18n";
import en from "@/locales/en.json";
import ko from "@/locales/ko.json";
import vi_ from "@/locales/vi.json";

// UI Spec v1.4 F4–F8 (file 02 §3.25) — record docs/features/weinvoice/weinvoice-posting-rule-validity-2026-12-16.md

const MST = "0319232069";
const P: Period = { taxId: MST, from: "2026-11-01", to: "2026-11-30", includeCashRegister: false };
const ok = (data: unknown) => ({ data: { status: { error: false, code: "WBI0000", message: "OK" }, data } });
type Call = { method: string; url: string; data?: Record<string, unknown> };
const calls = (): Call[] => h.request.mock.calls.map((c) => c[0] as Call);
const STD = { service: "6427", goods: "1561", vatIn: "1331", payable: "3311", receivable: "1311", revenue: "5111", revenueSvc: "5113", salesDisc: "5211", vatOut: "33311", feeOut: "3388" };
const ACCOUNTS = ["6427", "6428", "1561", "1331", "3311", "1311", "5111", "5113", "5211", "33311", "3388"].map((no) => ({ no, name: `TK ${no}`, nature: "D", active: true, std: true }));

const rule = (o: Partial<JournalRule>): JournalRule => ({ id: "1", direction: "purchase", keyword: "internet", match: "contains", main: "6427", counter: "3311", enabled: true, src: "manual", hits: 0, createdAt: "", ...o });
const entry = (o: Partial<JournalEntry>): JournalEntry => ({ id: "101|i1", entryId: "i1", invId: "101", direction: "purchase", date: "2026-11-05", line: "item", itemName: "Cước internet", partnerTaxId: "0101", ...o }) as JournalEntry;

describe("validity helpers (§3.25)", () => {
    it("classifies a rule against the viewed period", () => {
        expect(validityOf({}, P)).toBe("active");
        expect(validityOf({ validFrom: "2026-12-01" }, P)).toBe("upcoming");
        expect(validityOf({ validTo: "2026-10-31" }, P)).toBe("expired");
        expect(validityOf({ validFrom: "2026-11-15", validTo: "2027-01-01" }, P)).toBe("active");
    });

    it("duplicates count only when periods overlap", () => {
        expect(periodsOverlap({ validTo: "2026-10-31" }, { validFrom: "2026-11-01" })).toBe(false);
        expect(periodsOverlap({ validTo: "2026-11-01" }, { validFrom: "2026-11-01" })).toBe(true);
        expect(periodsOverlap({}, { validFrom: "2030-01-01" })).toBe(true);
    });

    it("a rule matches only lines of invoices issued inside its period", () => {
        expect(ruleMatches(rule({}), entry({}))).toBe(true);
        expect(ruleMatches(rule({ validFrom: "2026-11-06" }), entry({}))).toBe(false);
        expect(ruleMatches(rule({ validTo: "2026-11-05" }), entry({}))).toBe(true);
    });

    it("keeps the period between the journal screen and the rules page", () => {
        expect(periodQuery({ from: "2026-10-01", to: "2026-10-31" })).toBe("kind=month&n=10&year=2026");
        expect(periodQuery({ from: "2026-07-01", to: "2026-09-30" })).toBe("kind=quarter&n=3&year=2026");
        expect(periodQuery({ from: "2026-01-01", to: "2026-12-31" })).toBe("kind=year&n=1&year=2026");
        expect(readPeriodQuery("?kind=quarter&n=3&year=2026")).toEqual({ kind: "quarter", n: 3, year: 2026 });
        expect(readPeriodQuery("?kind=week&n=1&year=2026")).toBeNull();
    });

    it("default versions: label and the one a period opens on", () => {
        const t = (k: string) => ({ "jr.begin": "Từ đầu", "jr.now": "nay" })[k] ?? k;
        const vs = [{ to: "2026-10-31", defaults: STD }, { from: "2026-11-01", defaults: STD }];
        expect(versionLabel(vs[0], t)).toBe("Từ đầu → 31/10/2026");
        expect(versionLabel(vs[1], t)).toBe("01/11/2026 → nay");
        expect(versionFor(vs, "2026-10-31")).toBe(0);
        expect(versionFor(vs, "2026-11-30")).toBe(1);
    });

    it("labels exist in VI / EN / KO", () => {
        const keys = ["jr.valid", "jr.from", "jr.to", "jr.open_hint", "jr.err_range", "jr.ask_t", "jr.ask_from", "jr.ask_all", "jr.def_title", "jr.def_ask", "jr.def_this", "jr.st.active", "jr.st.future", "jr.st.expired", "jr.f.all", "jr.begin", "jr.now", "jr.back", "jn.go_rules", "nav.i.journal_rules"];
        for (const loc of [vi_, en, ko] as Record<string, string>[]) for (const k of keys) expect(loc[k], k).toBeTruthy();
        expect((vi_ as Record<string, string>)["nav.i.journal_rules"]).toBe("Quy tắc định khoản");
    });
});

describe("RulesPanel (F4, F6, F7)", () => {
    beforeEach(async () => {
        h.request.mockReset();
        window.localStorage.setItem("wecms_locale", "VI");
        _resetLedgerCache();
        h.request.mockImplementation(async (c: Call) => {
            const url = c.url.replace(`/api/v1/weinvoice/companies/${MST}`, "");
            const key = `${c.method.toUpperCase()} ${url}`;
            if (key === "GET /ledger/accounts") return ok({ accounts: ACCOUNTS, customized: false, defaults: STD, usage: [] });
            if (key === "GET /ledger/posting-default-versions") return ok({ result: { ok: true }, versions: [{ from: null, to: "2026-10-31", defaults: STD }, { from: "2026-11-01", to: null, defaults: { ...STD, service: "6428" } }] });
            if (key === "POST /journal/rules") return ok([]);
            if (key === "POST /journal/open") return ok({ from: P.from, to: P.to, invoices: 0, skipped: { cancelled: 0, replaced: 0, cash_register: 0 }, created: 0, by_rule: 0, edited_sides: 0, vouchers: [], rules: [] });
            throw new Error(`unexpected ${key}`);
        });
        await loadChart(MST);
    });

    const renderPanel = (rules: JournalRule[], fullPage = false) =>
        render(
            <LocaleProvider>
                <DialogProvider>
                    <RulesPanel taxId={MST} period={P} rules={rules} entries={[]} accList={getChart(MST)} pd={getDefaults(MST)} act={async (fn) => fn()} onDelete={() => {}} fullPage={fullPage} />
                </DialogProvider>
            </LocaleProvider>,
        );

    it("shows the Hiệu lực column; 'Đang áp dụng' by default hides rules of other periods", async () => {
        renderPanel([rule({ id: "1" }), rule({ id: "2", keyword: "điện", validFrom: "2026-12-01" }), rule({ id: "3", keyword: "nước", validTo: "2026-10-31" })]);
        expect(screen.getAllByTestId("rule-row")).toHaveLength(1);
        expect(screen.getByTestId("rule-validity").textContent).toBe("Từ đầu → nay");
        expect(screen.getByTestId("rules-page-link").getAttribute("href")).toBe("/tax/journal-rules?kind=month&n=11&year=2026");
        // default versions as buttons, the period opens on the version valid on its last day
        const vs = await screen.findByTestId("default-versions");
        expect(within(vs).getAllByRole("button").map((b) => b.textContent)).toEqual(["Từ đầu → 31/10/2026", "01/11/2026 → nay"]);
    });

    it("editing the accounts of a used rule asks 'Áp dụng từ ngày' and sends apply_from", async () => {
        renderPanel([rule({ id: "5", used: true, validFrom: "2026-01-01" })]);
        fireEvent.click(screen.getByTestId("rule-edit"));
        const modal = await screen.findByTestId("rule-modal");
        // step 3 validity is there
        expect(within(modal).getByTestId("rule-valid-from")).toHaveValue("2026-01-01");
        // an end date before the start date blocks saving (§3.25)
        fireEvent.change(within(modal).getByTestId("rule-valid-to"), { target: { value: "2025-12-31" } });
        expect(within(modal).getByTestId("rule-dates-bad")).toBeInTheDocument();
        expect(screen.getByTestId("rule-save")).toBeDisabled();
        fireEvent.change(within(modal).getByTestId("rule-valid-to"), { target: { value: "" } });
        // change the keyword (a condition) → asks
        fireEvent.change(within(modal).getByTestId("rule-kw"), { target: { value: "internet; wifi" } });
        fireEvent.click(screen.getByTestId("rule-save"));
        const ask = await screen.findByTestId("apply-from");
        expect(within(ask).getByTestId("apply-from-date")).toHaveValue("2026-11-01");
        fireEvent.click(within(ask).getByTestId("apply-from-go"));
        await waitFor(() => expect(calls().some((c) => c.url.endsWith("/journal/rules"))).toBe(true));
        const body = calls().find((c) => c.url.endsWith("/journal/rules"))!.data!;
        expect(body).toMatchObject({ id: 5, apply_from: "2026-11-01", valid_from: "2026-01-01", keyword: "internet; wifi" });
    });

    it("an unused rule is edited in place without asking", async () => {
        renderPanel([rule({ id: "6", used: false })]);
        fireEvent.click(screen.getByTestId("rule-edit"));
        fireEvent.change(within(await screen.findByTestId("rule-modal")).getByTestId("rule-kw"), { target: { value: "wifi" } });
        fireEvent.click(screen.getByTestId("rule-save"));
        await waitFor(() => expect(calls().some((c) => c.url.endsWith("/journal/rules"))).toBe(true));
        expect(screen.queryByTestId("apply-from")).toBeNull();
        expect(calls().find((c) => c.url.endsWith("/journal/rules"))!.data).toMatchObject({ id: 6, apply_from: "" });
    });

    it("the rules page pages 20 rows", () => {
        const many = Array.from({ length: 25 }, (_, i) => rule({ id: String(i + 1), keyword: `k${i}` }));
        renderPanel(many, true);
        expect(screen.getAllByTestId("rule-row")).toHaveLength(20);
        expect(screen.getByTestId("rules-pager")).toBeInTheDocument();
        expect(screen.queryByTestId("rules-page-link")).toBeNull();
    });
});

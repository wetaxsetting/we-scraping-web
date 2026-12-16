"use client";

import { ArrowLeft, SlidersHorizontal } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { guarded } from "@/components/catalog/shared";
import { useDialog } from "@/components/shared/dialog";
import { EmptyState } from "@/components/shared/EmptyState";
import PageLayout from "@/components/shared/PageLayout";
import { Select } from "@/components/shared/Select";
import { periodQuery, readPeriodQuery, RulesPanel, usePostable } from "@/components/tax/JournalPage";
import { Button } from "@/components/ui/button";
import { periodRange, type PeriodKind } from "@/lib/api/weinvoice/checks";
import { removeRule, retryJournal, useJournal, type Period } from "@/lib/api/weinvoice/journal";
import { getDefaults, retryLedger, useLedger } from "@/lib/api/weinvoice/ledger";
import { useStore } from "@/lib/api/weinvoice/store";
import { useTranslation } from "@/lib/i18n";

/*
 * Quy tắc định khoản — UI Spec v1.4 F8 (`/tax/journal-rules/`), file 02 §3.25: same data as the rules panel of the
 * auto-journal screen, full-page table (20 rows / page), every action, the default-account versions; period picker
 * (Tháng / Quý / Năm) that opens on the period of the link (`?kind=&n=&year=`).
 * Record: docs/features/weinvoice/weinvoice-posting-rule-validity-2026-12-16.md.
 */

export default function JournalRulesPage() {
    const { t } = useTranslation();
    const { toast, confirm } = useDialog();
    const taxId = useStore((s) => s.activeTaxId);
    const ledger = useLedger(taxId);
    const accList = usePostable(taxId, ledger.version);
    const pd = useMemo(() => getDefaults(taxId), [taxId, ledger.version]); // eslint-disable-line react-hooks/exhaustive-deps

    const now = new Date();
    const [kind, setKind] = useState<PeriodKind>("month");
    const [n, setN] = useState(now.getMonth() === 0 ? 12 : now.getMonth());
    const [year, setYear] = useState(now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear());
    // opened from the auto-journal screen: keep its period
    useEffect(() => {
        const p = readPeriodQuery(window.location.search);
        if (!p) return;
        // the URL is only readable after mount (static export, no server search params)
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setKind(p.kind);
        setN(p.n);
        setYear(p.year);
    }, []);
    const range = periodRange(kind, n, year);
    const period: Period = useMemo(() => ({ taxId, from: range.from, to: range.to, includeCashRegister: false }), [taxId, range.from, range.to]);
    const jr = useJournal(period);
    const res = jr.view;
    const [busy, setBusy] = useState(false);
    const act = (fn: () => Promise<void>) => {
        setBusy(true);
        return guarded(toast, t("jn.err"), fn).finally(() => setBusy(false));
    };
    const onDelete = async (id: string) => {
        if (await confirm({ title: t("jn.rule_delete"), danger: true, confirmLabel: t("common.delete") })) await act(() => removeRule(period, id));
    };

    let body;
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
    } else if (!res || !ledger.ready) body = <p className="py-16 text-center text-wb-13 text-wb-ntrl-6" data-testid="jr-loading">{t("common.loading")}</p>;
    else
        body = (
            <div className="rounded-lg bg-white px-4 shadow-wb-card" aria-busy={busy}>
                <RulesPanel taxId={taxId} period={period} rules={res.rules} entries={res.entries} accList={accList} pd={pd} act={act} onDelete={onDelete} fullPage onDefaultsChanged={() => { retryLedger(taxId); retryJournal(period); }} />
            </div>
        );

    return (
        <PageLayout>
            <div className="mx-auto flex w-full max-w-[1560px] flex-col gap-4 py-6" data-testid="journal-rules-page">
                <a href={`/tax/journal?${periodQuery(period)}`} className="flex w-fit items-center gap-1 text-wb-13 font-medium text-brand hover:underline" data-testid="jr-back">
                    <ArrowLeft className="size-4" />
                    {t("jr.back")}
                </a>
                <div>
                    <h1 className="flex items-center gap-2 text-wb-22 font-bold tracking-wb-tight text-wb-dark">
                        <SlidersHorizontal className="size-6 text-wb-ntrl-7" />
                        {t("nav.i.journal_rules")}
                    </h1>
                    <p className="mt-1 text-wb-13 text-wb-ntrl-6">{t("jr.subtitle")}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 rounded-lg bg-white p-4 shadow-wb-card">
                    <span className="text-wb-13 text-wb-ntrl-7">{t("jr.period")}</span>
                    <Select value={kind} width={140} options={(["month", "quarter", "year"] as const).map((k) => ({ value: k, label: t(`jn.by_${k}`) }))} onChange={(v) => { setKind(v); setN(v === "quarter" ? Math.min(4, Math.ceil(n / 3)) : v === "month" ? Math.min(12, n) : 1); }} />
                    {kind !== "year" && (
                        <Select value={String(n)} width={120} options={Array.from({ length: kind === "month" ? 12 : 4 }, (_, i) => ({ value: String(i + 1), label: t(kind === "month" ? "per.month_n" : "per.quarter_n", { n: i + 1 }) }))} onChange={(v) => setN(Number(v))} />
                    )}
                    <Select value={String(year)} width={120} options={[now.getFullYear() - 2, now.getFullYear() - 1, now.getFullYear()].map((y) => ({ value: String(y), label: t("per.year_n", { n: y }) }))} onChange={(v) => setYear(Number(v))} />
                </div>
                {body}
            </div>
        </PageLayout>
    );
}

"use client";

import { Building2, Loader2, Percent, Search, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { ComingSoonCard } from "@/components/checks/ComingSoonCard";
import { PeriodPicker, type PeriodValue } from "@/components/checks/PeriodPicker";
import PageLayout from "@/components/shared/PageLayout";
import { Select } from "@/components/shared/Select";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/shared/StatusPill";
import { invoiceRef, periodRange, rateLabel, scanTaxRates, type RateIssue } from "@/lib/api/weinvoice/checks";
import { partnerOf } from "@/lib/api/weinvoice/invoices";
import { fmtDate, fmtInvoiceMoney } from "@/lib/weinvoice/format";
import { useTranslation } from "@/lib/i18n";
import { useStore } from "@/lib/api/weinvoice/store";
import type { Direction } from "@/lib/weinvoice/types";
import { cn } from "@/lib/utils";

const lastMonth = () => { const d = new Date(); d.setDate(0); return { kind: "month" as const, n: d.getMonth() + 1, year: d.getFullYear() }; };

/** Kiểm tra rủi ro NCC (M09-F05..F08) — Invoy layout. The supplier status check vs the tax
 * registry shows "Sắp ra mắt" until a real registry exists (docs/issues/weinvoice-roadmap-and-simulation-labels-cleanup-2026-12-07.md). */
export default function SupplierRiskPage() {
    const { t } = useTranslation();
    const taxId = useStore((s) => s.activeTaxId);
    useStore((s) => s.invoices);
    const [per, setPer] = useState<PeriodValue>(lastMonth);
    const [dir, setDir] = useState<Direction>("purchase");
    const range = periodRange(per.kind, per.n, per.year);

    const [rates, setRates] = useState<{ checked: number; issues: RateIssue[] } | null>(null);
    const [rBusy, setRBusy] = useState<{ d: number; t: number } | null>(null);
    const key = `${taxId}|${dir}|${range.from}|${range.to}`;
    const [stamp, setStamp] = useState(key);
    if (stamp !== key) { setStamp(key); setRates(null); }

    return (
        <PageLayout>
            <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-4 py-6">
                <div>
                    <h1 className="flex items-center gap-2 text-wb-22 font-bold tracking-wb-tight text-wb-dark"><ShieldAlert className="size-6 text-wb-warn-text" />{t("risk.title")}</h1>
                    <p className="text-wb-13 text-wb-ntrl-6">{t("risk.subtitle")}</p>
                </div>
                <div className="flex flex-wrap items-end gap-3 rounded-lg bg-white p-4 shadow-wb-card">
                    <div>
                        <p className="mb-1 text-wb-12 font-semibold text-wb-ntrl-7">{t("risk.period")}</p>
                        <PeriodPicker value={per} onChange={setPer} />
                    </div>
                    <Select value={dir} width={210} options={[{ value: "purchase", label: t("risk.dir_purchase") }, { value: "sales", label: t("risk.dir_sales") }]} onChange={(v) => setDir(v as Direction)} />
                </div>

                {/* Trạng thái NCC — needs the real taxpayer registry: not available yet */}
                <ComingSoonCard icon={<Building2 />} title={t("risk.status_title")} hint={t("risk.status_hint")} />

                {/* Thuế suất bất thường */}
                <div className="rounded-lg bg-white p-4 shadow-wb-card">
                    <div className="flex flex-wrap items-start gap-3">
                        <span className="flex size-10 items-center justify-center rounded-lg bg-wb-warn-bg text-wb-warn-text"><Percent className="size-5" /></span>
                        <div className="min-w-0 flex-1">
                            <p className="text-wb-15 font-semibold">{t("risk.rate_title")}</p>
                            <p className="text-wb-12 text-wb-ntrl-6">{t("risk.rate_hint")}</p>
                        </div>
                        <Button size="md" variant="primary" icon={rBusy ? <Loader2 className="wb-spin" /> : <Search />} disabled={!!rBusy}
                            onClick={async () => { setRBusy({ d: 0, t: 1 }); setRates(await scanTaxRates(taxId, dir, range.from, range.to, (d, tt) => setRBusy({ d, t: tt }))); setRBusy(null); }}>
                            {t("risk.rate_scan")}
                        </Button>
                    </div>
                    {(rBusy || rates) && (
                        <div className="mt-3 rounded-md bg-wb-bg-sidebar p-3">
                            <div className="flex justify-between text-wb-13"><span>{t("risk.rate_checked", { d: rBusy ? rBusy.d : rates!.checked, t: rBusy ? rBusy.t : rates!.checked })}</span><span className="text-wb-12 text-wb-ntrl-6">{t("risk.coverage")} {rBusy ? Math.round((rBusy.d / Math.max(1, rBusy.t)) * 100) : 100}%</span></div>
                            <div className="mt-1.5 h-2 rounded-full bg-white"><div className="h-2 rounded-full bg-brand" style={{ width: `${rBusy ? (rBusy.d / Math.max(1, rBusy.t)) * 100 : 100}%` }} /></div>
                        </div>
                    )}
                    {rates && (
                        <>
                            <p className="mt-3"><span className={cn("rounded-md px-2.5 py-1 text-wb-12 font-semibold", rates.issues.length ? "bg-wb-status-rejected-bg text-wb-status-rejected-text" : "bg-wb-status-approved-bg text-wb-status-approved-text")}>{t("risk.abnormal", { n: rates.issues.length })}</span></p>
                            {rates.issues.length > 0 && (
                                <table className="mt-3 w-full text-wb-13">
                                    <thead>
                                        <tr className="border-b border-wb-table-border bg-wb-bg-sidebar text-left text-wb-ntrl-8">
                                            {["no", "date", "partner", "reason", "amount"].map((c) => <th key={c} className={cn("px-3 py-2 font-semibold", c === "amount" && "text-right")}>{t(`risk.rcol.${c}`)}</th>)}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {rates.issues.map((r) => (
                                            <tr key={r.inv.id} className="border-b border-wb-table-border">
                                                <td className="px-3 py-2 font-mono text-wb-12"><Link href={`/invoices/${r.inv.direction}/?open=${r.inv.id}`} className="hover:text-brand">{invoiceRef(r.inv)}</Link></td>
                                                <td className="px-3 py-2">{fmtDate(r.inv.issueDate)}</td>
                                                <td className="max-w-[360px] px-3 py-2"><p className="truncate">{partnerOf(r.inv).name}</p><p className="font-mono text-wb-11 text-wb-ntrl-6">{partnerOf(r.inv).taxId}</p></td>
                                                <td className="px-3 py-2"><StatusPill size="sm" variant="warning" label={t(r.kind === "multi" ? "risk.multi_rate" : "risk.invalid_rate", { r: r.rates.map(rateLabel).join(" + ") })} /></td>
                                                <td className="px-3 py-2 text-right font-semibold">{fmtInvoiceMoney(r.inv.total, r.inv.currency)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}
                            <p className="mt-2 text-wb-11 text-wb-ntrl-6">{t("risk.rate_note")}</p>
                        </>
                    )}
                </div>
            </div>
        </PageLayout>
    );
}

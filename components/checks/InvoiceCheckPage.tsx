"use client";

import { Clock3, FileText, Layers, Loader2, Play, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { ComingSoonCard } from "@/components/checks/ComingSoonCard";
import { PeriodPicker, type PeriodValue } from "@/components/checks/PeriodPicker";
import PageLayout from "@/components/shared/PageLayout";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/shared/StatusPill";
import { checkDates, invoiceRef, periodRange, reviewItems, type DateIssue } from "@/lib/api/weinvoice/checks";
import { partnerOf } from "@/lib/api/weinvoice/invoices";
import { fmtDate } from "@/lib/weinvoice/format";
import { useTranslation } from "@/lib/i18n";
import { useStore } from "@/lib/api/weinvoice/store";
import type { Direction } from "@/lib/weinvoice/types";
import { cn } from "@/lib/utils";

const lastMonth = () => {
    const d = new Date();
    d.setDate(0);
    return { kind: "month" as const, n: d.getMonth() + 1, year: d.getFullYear() };
};

/** Kiểm tra hoá đơn trước kê khai 01/GTGT (M09-F01..F04) — Invoy layout. The partner check vs the tax registry
 * shows "Sắp ra mắt" until a real registry exists (docs/issues/weinvoice-roadmap-and-simulation-labels-cleanup-2026-12-07.md). */
export default function InvoiceCheckPage() {
    const { t } = useTranslation();
    const taxId = useStore((s) => s.activeTaxId);
    useStore((s) => s.invoices);
    const [per, setPer] = useState<PeriodValue>(lastMonth);
    const [dir, setDir] = useState<Direction>("purchase");
    const range = periodRange(per.kind, per.n, per.year);
    const review = useMemo(() => reviewItems(taxId, dir, range.from, range.to), [taxId, dir, range.from, range.to]);

    // date check
    const [dates, setDates] = useState<{ checked: number; issues: DateIssue[] } | null>(null);
    const [datesBusy, setDatesBusy] = useState(false);
    const [open, setOpen] = useState<string | null>(null);
    const key = `${taxId}|${dir}|${range.from}`;
    const [stamp, setStamp] = useState(key);
    if (stamp !== key) { setStamp(key); setDates(null); setOpen(null); }

    const reviewed = 2 + (dates ? 1 : 0);

    return (
        <PageLayout>
            <div className="mx-auto flex w-full max-w-[980px] flex-col gap-4 py-6">
                <div>
                    <h1 className="text-wb-22 font-bold tracking-wb-tight text-wb-dark">{t("chk.title")}</h1>
                    <p className="max-w-[720px] text-wb-13 text-wb-ntrl-6">{t("chk.subtitle")}</p>
                </div>
                <div className="flex flex-wrap items-center gap-3 rounded-lg bg-white p-4 shadow-wb-card">
                    <PeriodPicker value={per} onChange={setPer} />
                    <div className="flex rounded-md bg-wb-bg-sidebar p-0.5">
                        {(["purchase", "sales"] as const).map((d) => (
                            <button key={d} type="button" onClick={() => setDir(d)} className={cn("h-8 cursor-pointer rounded px-3 text-wb-13 font-semibold", dir === d ? "bg-white text-brand shadow-wb-btn" : "text-wb-ntrl-7")}>{t(`nav.i.${d}`)}</button>
                        ))}
                    </div>
                    <span className="text-wb-12 text-wb-ntrl-6">{t("chk.in_period", { n: review.total, p: range.label })}</span>
                </div>

                {/* Đối chiếu thông tin đối tác với CQT — needs the real taxpayer registry: not available yet */}
                <ComingSoonCard icon={<ShieldCheck />} title={t("chk.valid_title")} hint={t("chk.valid_hint")} />

                {/* Rà soát 3 mục */}
                <div className="rounded-lg bg-white p-4 shadow-wb-card">
                    <div className="flex items-center justify-between text-wb-13">
                        <b>{t("chk.period", { p: range.label })}</b>
                        <span className="text-wb-12 text-wb-ntrl-6">{t("chk.reviewed", { n: reviewed })}</span>
                    </div>
                    <div className="mt-2 h-2 rounded-full bg-wb-bg-sidebar"><div className="h-2 rounded-full bg-brand transition-all" style={{ width: `${(reviewed / 3) * 100}%` }} /></div>
                </div>

                <ItemCard
                    icon={<Layers />} tone="bg-wb-warn-bg text-wb-warn-text" title={t("chk.i1")}
                    status={review.lifecycle.length ? t("chk.i1_n", { n: review.lifecycle.length }) : t("chk.none")}
                    bad={review.lifecycle.length > 0}
                    action={review.lifecycle.length > 0 && <button type="button" className="cursor-pointer text-wb-13 font-semibold text-brand hover:underline" onClick={() => setOpen(open === "i1" ? null : "i1")}>{t("chk.view_n", { n: review.lifecycle.length })} →</button>}
                >
                    {open === "i1" && (
                        <ul className="mt-2 divide-y divide-wb-border-sidebar text-wb-13">
                            {review.lifecycle.map((i) => (
                                <li key={i.id} className="flex items-center gap-3 py-1.5">
                                    <Link href={`/invoices/${i.direction}/?open=${i.id}`} className="w-[170px] font-medium hover:text-brand">{invoiceRef(i)}</Link>
                                    <span className="min-w-0 flex-1 truncate">{partnerOf(i).name}</span>
                                    <StatusPill size="sm" label={t(`status.${i.status}`)} variant={i.status === "cancelled" ? "failed" : "pending"} />
                                </li>
                            ))}
                        </ul>
                    )}
                </ItemCard>
                <ItemCard
                    icon={<FileText />} tone="bg-brand-soft text-brand" title={t("chk.i2")}
                    status={review.noXml.length ? t("chk.i2_n", { n: review.noXml.length }) : t("chk.none")}
                    bad={review.noXml.length > 0}
                    action={review.noXml.length > 0 && <Link href={`/invoices/${dir}/?missing=xml`} className="text-wb-13 font-semibold text-brand hover:underline">{t("chk.view_n", { n: review.noXml.length })} →</Link>}
                />
                <ItemCard
                    icon={<Clock3 />} tone="bg-[#f3e8ff] text-[#7e22ce]" title={t("chk.i3")}
                    status={!dates ? t("chk.not_run") : dates.issues.length ? t("chk.i3_n", { n: dates.issues.length, c: dates.checked }) : t("chk.i3_ok", { c: dates.checked })}
                    bad={!!dates?.issues.length}
                    action={
                        <Button size="wb-sm" variant="primary" icon={datesBusy ? <Loader2 className="wb-spin" /> : <Play />} disabled={datesBusy} onClick={async () => { setDatesBusy(true); setDates(await checkDates(taxId, dir, range.from, range.to)); setDatesBusy(false); }}>
                            {dates ? t("chk.rerun") : t("chk.run_item")}
                        </Button>
                    }
                >
                    {dates && dates.issues.length > 0 && (
                        <ul className="mt-2 divide-y divide-wb-border-sidebar text-wb-13">
                            {dates.issues.map((d) => (
                                <li key={d.inv.id} className="flex flex-wrap items-center gap-3 py-1.5">
                                    <span className="w-[170px] font-medium">{invoiceRef(d.inv)}</span>
                                    <span className="text-wb-12 text-wb-ntrl-7">{t("chk.dates", { l: fmtDate(d.inv.issueDate), s: d.signed ? fmtDate(d.signed) : "—", c: d.coded ? fmtDate(d.coded) : "—" })}</span>
                                    <StatusPill size="sm" label={t(`chk.date.${d.issue}`)} variant="warning" />
                                </li>
                            ))}
                        </ul>
                    )}
                    {dates && <p className="mt-1 text-wb-11 text-wb-ntrl-6">{t("chk.i3_note")}</p>}
                </ItemCard>
            </div>
        </PageLayout>
    );
}

function ItemCard({ icon, tone, title, status, bad, action, children }: { icon: React.ReactNode; tone: string; title: string; status: string; bad?: boolean; action?: React.ReactNode; children?: React.ReactNode }) {
    return (
        <div className="rounded-lg bg-white p-4 shadow-wb-card">
            <div className="flex items-center gap-3">
                <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-lg [&_svg]:size-5", tone)}>{icon}</span>
                <div className="min-w-0 flex-1">
                    <p className="text-wb-14 font-semibold">{title}</p>
                    <p className={cn("text-wb-12 font-medium", bad ? "text-wb-warn-text" : "text-wb-status-approved-text")}>{status}</p>
                </div>
                {action}
            </div>
            {children}
        </div>
    );
}

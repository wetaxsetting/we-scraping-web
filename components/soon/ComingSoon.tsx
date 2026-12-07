"use client";

import { CheckCircle2 } from "lucide-react";
import { usePathname } from "next/navigation";

import PageHeader from "@/components/shared/PageHeader";
import PageLayout from "@/components/shared/PageLayout";
import { useTranslation } from "@/lib/i18n";
import { itemFor } from "@/lib/weinvoice/nav";

/**
 * "Sắp ra mắt" page for a module that is not available yet — shows what it will do. No phase or roadmap
 * wording (docs/issues/weinvoice-roadmap-and-simulation-labels-cleanup-2026-12-07.md).
 */
export default function ComingSoon() {
    const { t } = useTranslation();
    const item = itemFor(usePathname());
    if (!item) return null;
    const features = [1, 2, 3, 4, 5].map((i) => t(`soon.${item.key}.f${i}`)).filter((s) => !s.startsWith("soon."));
    const Icon = item.icon;
    return (
        <PageLayout>
            <PageHeader title={t(`nav.i.${item.key}`)} />
            <div className="flex max-w-[760px] flex-col gap-4 rounded-xl bg-wb-bg-card p-6 shadow-wb-card">
                <div className="flex items-start gap-4">
                    <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand"><Icon className="size-6" /></span>
                    <div>
                        <p className="text-wb-16 font-semibold text-wb-ink">{t("soon.title")}</p>
                        <p className="mt-1 text-wb-13 leading-5 text-wb-ntrl-7">{t(`soon.${item.key}.desc`)}</p>
                    </div>
                </div>
                {features.length > 0 && (
                    <ul className="flex flex-col gap-2 border-t border-wb-border-sidebar pt-4">
                        {features.map((f) => (
                            <li key={f} className="flex items-start gap-2 text-wb-13 text-wb-ntrl-8">
                                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-brand" />
                                {f}
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </PageLayout>
    );
}

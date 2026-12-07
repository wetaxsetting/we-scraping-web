"use client";

import { StatusPill } from "@/components/shared/StatusPill";
import { useTranslation } from "@/lib/i18n";

/** Card of a check that is not available yet (no simulated result is shown). */
export function ComingSoonCard({ icon, title, hint }: { icon: React.ReactNode; title: string; hint: string }) {
    const { t } = useTranslation();
    return (
        <div className="flex items-start gap-3 rounded-lg bg-white p-4 shadow-wb-card">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-wb-bg-sidebar text-wb-ntrl-6 [&_svg]:size-5">{icon}</span>
            <div className="min-w-0 flex-1">
                <p className="text-wb-15 font-semibold">{title}</p>
                <p className="text-wb-12 text-wb-ntrl-6">{hint}</p>
            </div>
            <StatusPill size="sm" variant="pending" label={t("soon.title")} />
        </div>
    );
}

"use client";

import { ChevronDown, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase();

/**
 * Searchable partner dropdown: type a tax ID or a name (accent-insensitive). value "" = any partner.
 * Ported from UI Spec v1.2 `components/tax/PartnerPicker.tsx` —
 * record docs/issues/weinvoice-journal-rule-partner-picker-2026-12-04.md.
 */
export function PartnerPicker({
    value,
    onChange,
    partners,
    width = 300,
    testId,
}: {
    value: string;
    onChange: (taxId: string) => void;
    /** [tax ID, name] */
    partners: [string, string][];
    width?: number;
    testId?: string;
}) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const [q, setQ] = useState("");
    const ref = useRef<HTMLDivElement>(null);
    const cur = partners.find(([id]) => id === value);

    useEffect(() => {
        if (!open) return;
        const h = (e: MouseEvent) => {
            if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
        };
        document.addEventListener("mousedown", h);
        return () => document.removeEventListener("mousedown", h);
    }, [open]);

    const list = useMemo(() => {
        const kw = fold(q.trim());
        return kw ? partners.filter(([id, name]) => id.includes(kw) || fold(name).includes(kw)) : partners;
    }, [partners, q]);
    const pick = (id: string) => {
        onChange(id);
        setOpen(false);
        setQ("");
    };

    return (
        <div ref={ref} className="relative" style={{ width }} data-testid="partner-picker">
            <button
                type="button"
                onClick={() => setOpen((o) => !o)}
                data-testid={testId}
                data-value={value}
                className={cn("flex h-9 w-full cursor-pointer items-center gap-2 rounded-md bg-white px-2.5 text-left text-wb-13 shadow-wb-outline", open && "shadow-wb-focus")}
                title={cur ? `${cur[0]} · ${cur[1]}` : value || undefined}
            >
                {cur ? (
                    <>
                        <b className="font-mono text-wb-12">{cur[0]}</b>
                        <span className="min-w-0 flex-1 truncate">{cur[1]}</span>
                    </>
                ) : value ? (
                    <b className="min-w-0 flex-1 truncate font-mono text-wb-12">{value}</b>
                ) : (
                    <span className="flex-1 text-wb-ntrl-7">{t("jn.r.any_partner")}</span>
                )}
                {value && (
                    <span
                        role="button"
                        tabIndex={-1}
                        aria-label="clear"
                        data-testid="partner-picker-clear"
                        onClick={(e) => {
                            e.stopPropagation();
                            onChange("");
                        }}
                        className="rounded p-0.5 text-wb-ntrl-5 hover:bg-black/5"
                    >
                        <X className="size-3.5" />
                    </span>
                )}
                <ChevronDown className="size-4 shrink-0 text-wb-ntrl-6" />
            </button>
            {open && (
                <div className="absolute top-full left-0 z-30 mt-1 w-[440px] rounded-lg bg-white shadow-wb-popup ring-1 ring-black/5">
                    <div className="relative border-b border-wb-border-sidebar p-2">
                        <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-wb-ntrl-5" />
                        <input
                            autoFocus
                            value={q}
                            onChange={(e) => setQ(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                    e.preventDefault();
                                    if (list[0]) pick(list[0][0]);
                                }
                                if (e.key === "Escape") setOpen(false);
                            }}
                            placeholder={t("jn.partner_search")}
                            data-testid="partner-picker-search"
                            className="h-8 w-full rounded-md bg-wb-bg-sidebar pr-2 pl-8 text-wb-13 outline-none"
                        />
                    </div>
                    <div className="custom-scrollbar max-h-[320px] overflow-auto py-1">
                        {!q && (
                            <button type="button" onClick={() => pick("")} className={cn("flex w-full cursor-pointer px-3 py-1.5 text-left text-wb-13 hover:bg-wb-bg-sidebar", !value && "bg-brand-softer")}>
                                {t("jn.r.any_partner")}
                            </button>
                        )}
                        {list.map(([id, name]) => (
                            <button key={id} type="button" onClick={() => pick(id)} className={cn("flex w-full cursor-pointer items-baseline gap-2 px-3 py-1.5 text-left text-wb-13 hover:bg-wb-bg-sidebar", id === value && "bg-brand-softer")}>
                                <b className="w-[112px] shrink-0 whitespace-nowrap font-mono text-wb-12">{id}</b>
                                <span className="min-w-0 flex-1">{name}</span>
                            </button>
                        ))}
                        {list.length === 0 && <p className="px-3 py-4 text-center text-wb-12 text-wb-ntrl-6">{t("jn.partner_empty")}</p>}
                    </div>
                    <p className="border-t border-wb-border-sidebar px-3 py-1.5 text-wb-11 text-wb-ntrl-5">{t("jn.partner_note", { n: partners.length })}</p>
                </div>
            )}
        </div>
    );
}

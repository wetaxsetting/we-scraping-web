"use client";

import { ChevronDown, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { LedgerAccount } from "@/lib/api/weinvoice/ledger";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * Account dropdown fed by the company chart (Danh mục tài khoản) — only active detail accounts (TK con).
 * Type a number or a name to filter; suggested accounts are listed first.
 * UI Spec v1.2 §3.16 / §3.17 — record docs/features/weinvoice/weinvoice-ledger-catalog-v1-2-2026-12-02.md.
 */
export function AccountPicker({
    value,
    onChange,
    accounts,
    suggested = [],
    width = 230,
    invalid,
    align = "left",
    compact,
    disabled,
    highlight,
    testId,
}: {
    value: string;
    onChange: (no: string) => void;
    accounts: LedgerAccount[];
    suggested?: string[];
    width?: number;
    invalid?: boolean;
    align?: "left" | "right";
    /** table cell: show only the account number; dropdown floats above the table (not clipped by scroll containers) */
    compact?: boolean;
    disabled?: boolean;
    /** edited by hand (yellow) */
    highlight?: boolean;
    testId?: string;
}) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const [q, setQ] = useState("");
    const ref = useRef<HTMLDivElement>(null);
    const popRef = useRef<HTMLDivElement>(null);
    // `host` = the open dialog the picker sits in (null = page). A Radix modal blocks clicks, focus and scroll outside its
    // content, so inside a dialog the dropdown must live in that dialog, not in document.body
    // (docs/bugs/weinvoice-journal-voucher-detail-account-picker-fix-2026-12-04.md).
    const [pos, setPos] = useState<{ top: number; left: number; host: HTMLElement | null } | null>(null);
    const cur = accounts.find((a) => a.no === value);

    useEffect(() => {
        if (!open) return;
        const h = (e: MouseEvent) => {
            const t = e.target as Node;
            if (ref.current?.contains(t) || popRef.current?.contains(t)) return;
            setOpen(false);
        };
        const close = (e: Event) => { if (!popRef.current?.contains(e.target as Node)) setOpen(false); };
        document.addEventListener("mousedown", h);
        if (compact) { window.addEventListener("scroll", close, true); window.addEventListener("resize", close); }
        return () => { document.removeEventListener("mousedown", h); window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); };
    }, [open, compact]);
    const toggle = () => {
        if (disabled) return;
        if (!open && compact && ref.current) {
            const r = ref.current.getBoundingClientRect();
            const host = ref.current.closest<HTMLElement>('[role="dialog"]');
            // the dialog is `fixed` + translated, so it is the containing block: use coordinates relative to it
            const b = host ? host.getBoundingClientRect() : { top: 0, left: 0, bottom: window.innerHeight, right: window.innerWidth };
            const h = 400;
            const w = 360;
            const below = b.bottom - r.bottom;
            const above = r.top - b.top;
            let top = below < h + 4 && above > below ? r.top - h - 4 : r.bottom + 4;
            if (host) top = Math.max(b.top + 4, Math.min(top, b.bottom - h - 4));
            const left = Math.max(b.left + 4, Math.min(r.left, b.right - w - 12));
            setPos({ top: top - b.top, left: left - b.left, host });
        }
        setOpen((o) => !o);
    };

    const list = useMemo(() => {
        const kw = fold(q.trim());
        const hit = (a: LedgerAccount) => !kw || a.no.startsWith(kw) || fold(a.name).includes(kw) || fold(a.nameKo ?? "").includes(kw);
        const sug = suggested.map((n) => accounts.find((a) => a.no === n)).filter((a): a is LedgerAccount => !!a && hit(a));
        const rest = accounts.filter((a) => hit(a) && !suggested.includes(a.no));
        return { sug, rest };
    }, [accounts, suggested, q]);

    const pick = (no: string) => {
        onChange(no);
        setOpen(false);
        setQ("");
    };

    return (
        <div ref={ref} className="relative" style={{ width }} data-testid="acc-picker">
            <button
                type="button"
                onClick={toggle}
                disabled={disabled}
                data-testid={testId}
                data-value={value}
                className={cn(
                    "flex w-full cursor-pointer items-center gap-2 rounded-md bg-white text-left text-wb-13 shadow-wb-outline",
                    compact ? "h-8 px-2" : "h-9 px-2.5",
                    open && "shadow-wb-focus",
                    highlight && "bg-wb-warn-bg",
                    invalid && "ring-2 ring-wb-red-07/60",
                    disabled && "cursor-not-allowed bg-wb-bg-sidebar shadow-none",
                )}
                title={cur ? `${cur.no} · ${cur.name}` : value ? t("jn.acc_missing") : ""}
            >
                <b className={cn("font-mono", compact && "flex-1")}>{value || "—"}</b>
                {!compact && <span className="min-w-0 flex-1 truncate text-wb-ntrl-6">{cur?.name ?? (value ? t("jn.acc_missing") : "")}</span>}
                {!disabled && <ChevronDown className="size-4 shrink-0 text-wb-ntrl-6" />}
            </button>
            {open && (compact ? pos && createPortal(<div ref={popRef} style={{ position: pos.host ? "absolute" : "fixed", top: pos.top, left: pos.left }} className="z-50 w-[360px] rounded-lg bg-white shadow-wb-popup ring-1 ring-black/5" data-testid="acc-picker-pop">{panel()}</div>, pos.host ?? document.body) : (
                <div ref={popRef} className={cn("absolute top-full z-30 mt-1 w-[360px]", align === "right" ? "right-0" : "left-0", " rounded-lg bg-white shadow-wb-popup ring-1 ring-black/5")}>{panel()}</div>
            ))}
        </div>
    );

    function panel() {
        return (
            <>
                    <div className="relative border-b border-wb-border-sidebar p-2">
                        <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-wb-ntrl-5" />
                        <input
                            autoFocus
                            value={q}
                            onChange={(e) => setQ(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                    const first = list.sug[0] ?? list.rest[0];
                                    if (first) pick(first.no);
                                }
                                if (e.key === "Escape") setOpen(false);
                            }}
                            placeholder={t("jn.picker_search")}
                            className="h-8 w-full rounded-md bg-wb-bg-sidebar pr-2 pl-8 text-wb-13 outline-none"
                        />
                    </div>
                    <div className="custom-scrollbar max-h-[300px] overflow-auto py-1">
                        {list.sug.length > 0 && <p className="px-3 pt-1 pb-0.5 text-wb-11 font-semibold uppercase text-wb-ntrl-5">{t("jn.picker_suggested")}</p>}
                        {list.sug.map((a) => <Item key={`s${a.no}`} a={a} on={a.no === value} onPick={pick} />)}
                        {list.sug.length > 0 && list.rest.length > 0 && <p className="px-3 pt-2 pb-0.5 text-wb-11 font-semibold uppercase text-wb-ntrl-5">{t("jn.picker_all", { n: list.rest.length })}</p>}
                        {list.rest.map((a) => <Item key={a.no} a={a} on={a.no === value} onPick={pick} />)}
                        {list.sug.length + list.rest.length === 0 && <p className="px-3 py-4 text-center text-wb-12 text-wb-ntrl-6">{t("jn.picker_empty")}</p>}
                    </div>
                    <p className="border-t border-wb-border-sidebar px-3 py-1.5 text-wb-11 text-wb-ntrl-5">{t("jn.picker_note")}</p>
            </>
        );
    }
}

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();

function Item({ a, on, onPick }: { a: LedgerAccount; on: boolean; onPick: (no: string) => void }) {
    return (
        <button type="button" onClick={() => onPick(a.no)} className={cn("flex w-full cursor-pointer items-baseline gap-2 px-3 py-1.5 text-left text-wb-13 hover:bg-wb-bg-sidebar", on && "bg-brand-softer")}>
            <b className="w-[64px] shrink-0 font-mono">{a.no}</b>
            <span className="min-w-0 flex-1">{a.name}</span>
        </button>
    );
}

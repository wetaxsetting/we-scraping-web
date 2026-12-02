"use client";

import { ChevronDown, Pause, Pencil, Play, Trash2 } from "lucide-react";
import type { ReactNode } from "react";

import { EmptyState } from "@/components/shared/EmptyState";
import type { DialogKind } from "@/components/shared/dialog/types";
import { Popover } from "@/components/shared/Popover";
import { Button } from "@/components/ui/button";
import { retryLedger } from "@/lib/api/weinvoice/ledger";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/*
 * Building blocks of the catalogue screens (UI Spec v1.2 §3.16, §3.17 — Hệ thống tài khoản, VTHH, Nhóm VTHH,
 * Đơn vị tính). Record: docs/features/weinvoice/weinvoice-ledger-catalog-v1-2-2026-12-02.md.
 */

export function MenuItem({ icon, label, onClick, danger, disabled }: { icon: ReactNode; label: string; onClick: () => void; danger?: boolean; disabled?: boolean }) {
    return (
        <button
            type="button"
            disabled={disabled}
            onClick={onClick}
            className={cn("flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-wb-13 hover:bg-wb-bg-sidebar disabled:cursor-not-allowed disabled:opacity-40 [&_svg]:size-4", danger ? "text-wb-status-rejected-text" : "text-wb-ink")}
        >
            {icon}
            {label}
        </button>
    );
}

export function Field({ label, req, children, err, hint, className }: { label: string; req?: boolean; children: ReactNode; err?: string; hint?: ReactNode; className?: string }) {
    return (
        <label className={cn("flex min-w-0 flex-col gap-1 text-wb-13", className)}>
            <span className="font-medium text-wb-ntrl-8">
                {label}
                {req && <span className="text-wb-status-rejected-text"> *</span>}
            </span>
            {children}
            {err ? <span className="text-wb-12 text-wb-status-rejected-text">{err}</span> : hint ? <span className="text-wb-12 text-wb-ntrl-6">{hint}</span> : null}
        </label>
    );
}

export const inputCls = (bad?: boolean) =>
    cn("h-9 w-full rounded-md bg-white px-2.5 text-wb-13 text-wb-ink shadow-wb-outline outline-none focus:shadow-wb-focus", bad && "ring-1 ring-wb-status-rejected-text");

export function StatusText({ active, on, off }: { active: boolean; on: string; off: string }) {
    return <span className={cn("font-medium", active ? "text-wb-status-approved-text" : "text-wb-ntrl-5")}>{active ? on : off}</span>;
}

/** Row actions: "Sửa" + ▾ (Sửa · extra · Ngừng/Tiếp tục · Xoá). */
export function RowMenu({ onEdit, active, onToggle, onDelete, extra }: { onEdit: () => void; active: boolean; onToggle: () => void; onDelete: () => void; extra?: (close: () => void) => ReactNode }) {
    const { t } = useTranslation();
    return (
        <div className="flex items-center justify-center gap-0.5" data-ignore-row-click>
            <button type="button" className="cursor-pointer rounded px-1.5 py-1 text-wb-13 font-medium text-brand hover:bg-brand-softer" onClick={onEdit}>{t("cat.edit")}</button>
            <Popover align="right" width={200} trigger={({ toggle }) => <button type="button" className="cursor-pointer rounded p-1 text-wb-ntrl-6 hover:bg-black/5" onClick={toggle} aria-label="more"><ChevronDown className="size-4" /></button>}>
                {(close) => (
                    <div className="py-1">
                        <MenuItem icon={<Pencil />} label={t("cat.edit")} onClick={() => { close(); onEdit(); }} />
                        {extra?.(close)}
                        <MenuItem icon={active ? <Pause /> : <Play />} label={active ? t("cat.stop") : t("cat.resume")} onClick={() => { close(); onToggle(); }} />
                        <MenuItem icon={<Trash2 />} label={t("common.delete")} danger onClick={() => { close(); onDelete(); }} />
                    </div>
                )}
            </Popover>
        </div>
    );
}

/**
 * Loading / error / "pick a tax code" states of a catalogue screen; renders `children` once the MST's chart (and
 * catalogue) is loaded. WBE3000 = the build runs on mock data, which has no catalogue.
 */
export function LedgerGate({ taxId, ready, error, children }: { taxId: string; ready: boolean; error?: string; children: ReactNode }) {
    const { t } = useTranslation();
    if (!taxId) return <EmptyState title={t("cat.no_company")} />;
    if (error)
        return (
            <EmptyState
                title={t(error === "WBE3000" ? "cat.need_server" : "cat.load_failed")}
                hint={error === "WBE3000" ? undefined : error}
                action={error === "WBE3000" ? undefined : <Button variant="neutral" onClick={() => retryLedger(taxId)}>{t("cat.retry")}</Button>}
            />
        );
    if (!ready) return <p className="py-16 text-center text-wb-13 text-wb-ntrl-6" data-testid="ledger-loading">{t("common.loading")}</p>;
    return <>{children}</>;
}

/** Runs an async action, showing server / network failures as an error toast. */
export async function guarded(toast: (text: string, kind?: DialogKind) => void, fallback: string, fn: () => Promise<void>): Promise<void> {
    try {
        await fn();
    } catch (e) {
        toast(e instanceof Error && e.message ? e.message : fallback, "error");
    }
}

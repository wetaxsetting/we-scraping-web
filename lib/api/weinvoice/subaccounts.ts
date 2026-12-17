/*
 * Sub-accounts (screen "Tài khoản con", UI Spec v1.4 G5 — §3.10 / §3.23).
 *
 *  - mock mode (default): in-memory store. No invitation e-mail is sent and no credential is created: a new account is
 *    recorded as "invited"; lock / unlock only flips the status.
 *  - api mode — backend `WeInvoiceSubAccountController` (`/api/v1/weinvoice/sub-accounts`, owner only):
 *      GET    /sub-accounts                   → [SubAccountItem]
 *      POST   /sub-accounts {name,email,tax_ids,perms} → {item, mail}   (invitation e-mail C7, link 72 h)
 *      PUT    /sub-accounts/{id} {name,tax_ids,perms}   → item          (e-mail is fixed)
 *      POST   /sub-accounts/{id}/resend-invite → mail                   (new link; the old one stops working)
 *      POST   /sub-accounts/{id}/send-reset    → mail                   (reset e-mail C4 to the employee)
 *      POST   /sub-accounts/{id}/lock | /unlock → item                  (unlock also clears the 30-minute lock)
 *      DELETE /sub-accounts/{id}
 *    Every mutation calls the endpoint first and only then updates the store from the response. The owner never sees
 *    or sets the employee's password, and no code or link is ever returned to this screen.
 */

import type { SubAccount } from "@/lib/api/weinvoice/mockData";
import { wiDelete, wiGet, wiPost, wiPut } from "@/lib/api/weinvoice/http";
import { DATA_SOURCE } from "@/lib/api/weinvoice/source";
import { getState, setState } from "@/lib/api/weinvoice/store";
import { sleep } from "@/lib/utils";
import type { MailStatus } from "@/lib/weinvoice/accounts";

/** The 8 permissions of §3.10: xem, tải, đồng bộ, tải lên, tag, kiểm tra, báo cáo, kết nối. */
export const PERMS = ["view", "download", "sync", "upload", "tag", "check", "report", "connect"] as const;
export type Perm = (typeof PERMS)[number];
/** The 3 permission templates of §3.10. */
export const PRESETS: Record<string, Perm[]> = {
    viewer: ["view", "download"],
    accountant: ["view", "download", "sync", "upload", "tag", "check", "report"],
    manager: [...PERMS],
};

/** Kept for callers: sub-accounts exist in both modes since v1.4. */
export const subAccountsAvailable = (): boolean => true;

/** Signed-in account is the owner (mock mode / before hydration: owner). */
export const isOwner = (): boolean => (getState().access?.role ?? "owner") === "owner";

/** The signed-in account may do `perm` (owners may do everything). */
export function can(perm: Perm, access = getState().access): boolean {
    return !access || access.role === "owner" || access.perms.includes(perm);
}

type Item = SubAccount;
const onlyPerms = (perms: string[]) => perms.filter((p): p is Perm => (PERMS as readonly string[]).includes(p));

function upsert(item: Item) {
    setState((s) => {
        const list = s.subaccounts ?? [];
        const i = list.findIndex((x) => x.id === item.id);
        if (i >= 0) list[i] = item;
        else list.push(item);
        s.subaccounts = list;
    });
}

/** API mode: `GET /sub-accounts` → store. No-op in mock mode. */
export async function loadSubAccounts(): Promise<void> {
    if (DATA_SOURCE !== "api") return;
    const list = (await wiGet<Item[] | null>("/sub-accounts")) ?? [];
    setState((s) => {
        s.subaccounts = list;
    });
}

/** Create (status "invited", invitation e-mail) or update an existing sub-account; e-mail and status are kept on update. */
export async function saveSubAccount(a: Omit<SubAccount, "id" | "createdAt" | "status"> & { id?: string }): Promise<MailStatus | null> {
    const perms = onlyPerms(a.perms);
    if (DATA_SOURCE === "api") {
        if (a.id) {
            upsert(await wiPut<Item>(`/sub-accounts/${encodeURIComponent(a.id)}`, { name: a.name, taxIds: a.taxIds, perms }));
            return null;
        }
        const r = await wiPost<{ item: Item; mail: MailStatus | null }>("/sub-accounts", { name: a.name, email: a.email, taxIds: a.taxIds, perms });
        upsert(r.item);
        return r.mail;
    }
    await sleep(300);
    setState((s) => {
        const list = s.subaccounts ?? [];
        const existing = a.id ? list.find((x) => x.id === a.id) : undefined;
        if (existing) {
            existing.name = a.name;
            existing.taxIds = [...a.taxIds];
            existing.perms = perms;
        } else {
            list.push({ id: `sub-${Date.now()}`, name: a.name, email: a.email, taxIds: [...a.taxIds], perms, status: "invited", createdAt: new Date().toISOString() });
        }
        s.subaccounts = list;
    });
    return null;
}

export async function setSubStatus(id: string, status: SubAccount["status"]): Promise<void> {
    if (DATA_SOURCE === "api") {
        upsert(await wiPost<Item>(`/sub-accounts/${encodeURIComponent(id)}/${status === "locked" ? "lock" : "unlock"}`));
        return;
    }
    await sleep(150);
    setState((s) => {
        const a = (s.subaccounts ?? []).find((x) => x.id === id);
        if (a) a.status = status;
    });
}

/** "Gửi lại lời mời" — a new 72-hour link; the old one stops working. Mock: nothing is sent. */
export async function resendInvite(id: string): Promise<MailStatus | null> {
    if (DATA_SOURCE === "api") return wiPost<MailStatus>(`/sub-accounts/${encodeURIComponent(id)}/resend-invite`);
    void id;
    return null;
}

/** "Gửi email đặt lại mật khẩu" to an active / locked sub-account. Mock: nothing is sent. */
export async function sendResetFor(id: string): Promise<MailStatus | null> {
    if (DATA_SOURCE === "api") return wiPost<MailStatus>(`/sub-accounts/${encodeURIComponent(id)}/send-reset`);
    void id;
    return null;
}

export async function removeSubAccount(id: string): Promise<void> {
    if (DATA_SOURCE === "api") await wiDelete(`/sub-accounts/${encodeURIComponent(id)}`);
    else await sleep(150);
    setState((s) => {
        s.subaccounts = (s.subaccounts ?? []).filter((x) => x.id !== id);
    });
}

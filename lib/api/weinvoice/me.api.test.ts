import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ request: vi.fn(), source: { DATA_SOURCE: "api" as "api" | "mock" } }));

vi.mock("@/lib/axios", async (io) => {
    const real = await io<typeof import("@/lib/axios")>();
    return { ...real, api: { ...real.api, request: h.request } };
});
vi.mock("@/lib/api/weinvoice/source", () => h.source);

const ok = (data: unknown) => ({ data: { status: { error: false, code: "WBI0000", message: "OK" }, data } });

type Call = { method: string; url: string; params?: Record<string, unknown>; data?: Record<string, unknown> };
const calls = (): Call[] => h.request.mock.calls.map((c) => c[0] as Call);

function routes(map: Record<string, unknown | ((c: Call) => unknown)>) {
    h.request.mockImplementation(async (c: Call) => {
        const key = `${c.method.toUpperCase()} ${c.url.replace("/api/v1/weinvoice", "")}`;
        if (!(key in map)) throw new Error(`unexpected ${key}`);
        const v = map[key];
        return typeof v === "function" ? (v as (c: Call) => unknown)(c) : v;
    });
}

import { resetServerLang, rememberServerLang, saveLanguage, serverLocale } from "@/lib/api/weinvoice/me";

beforeEach(() => {
    h.source.DATA_SOURCE = "api";
    h.request.mockReset();
    resetServerLang();
});

describe("language preference (api)", () => {
    it("remembers the /me language and skips saving the same value", async () => {
        expect(rememberServerLang("en")).toBe("EN");
        expect(serverLocale()).toBe("EN");
        await saveLanguage("EN");
        expect(h.request).not.toHaveBeenCalled();
    });

    it("saves a changed language as lowercase lang_cd", async () => {
        rememberServerLang("vi");
        routes({ "PUT /me/preferences": ok({ lang_cd: "ko" }) });
        await saveLanguage("KO");
        expect(calls()[0].data).toEqual({ lang_cd: "ko" });
        expect(serverLocale()).toBe("KO");
    });

    it("ignores unknown codes and does nothing in mock mode", async () => {
        expect(rememberServerLang("fr")).toBeNull();
        h.source.DATA_SOURCE = "mock";
        await saveLanguage("EN");
        expect(h.request).not.toHaveBeenCalled();
    });
});

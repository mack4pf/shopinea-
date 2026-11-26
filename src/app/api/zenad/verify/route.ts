import { NextResponse } from "next/server";
import { zenadErrorMessage } from "@/lib/zenad-error";

const MAX_KEY_LENGTH = 1024;

// Only http(s) links from Zenad are passed on to the browser.
const safeUrl = (value: unknown) => {
    try {
        const url = new URL(String(value));
        return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : "";
    } catch {
        return "";
    }
};

// Checks a Zenad API key. Returns data about the key only: its name, ad credit balance,
// the link to buy credit and the store connected through it. No personal account details.
export async function POST(request: Request) {
    try {
        const body = await request.json();
        const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
        const endpoint = process.env.ZENAD_API_BASE_URL?.replace(/\/$/, "");

        if (!apiKey || apiKey.length > MAX_KEY_LENGTH) {
            return NextResponse.json({ error: "Enter a valid Zenad API key." }, { status: 400 });
        }
        if (!endpoint) {
            return NextResponse.json(
                { error: "Zenad API is not configured yet. Add ZENAD_API_BASE_URL on the server." },
                { status: 503 },
            );
        }

        const response = await fetch(`${endpoint}/v1/me`, {
            headers: { Authorization: `Bearer ${apiKey}` },
            cache: "no-store",
        });

        const contentType = response.headers.get("content-type") || "";
        const payload = contentType.includes("application/json")
            ? await response.json().catch(() => ({}))
            : {};
        if (!response.ok) {
            return NextResponse.json(
                { error: zenadErrorMessage(payload?.error || payload?.message, "That Zenad API key was not accepted.") },
                { status: response.status },
            );
        }
        if (payload?.ok !== true || !payload?.key || typeof payload.key.preview !== "string") {
            console.error("Zenad verify returned an unexpected response", { status: response.status, contentType });
            return NextResponse.json(
                { error: "Zenad returned an unexpected response. Check the Zenad API URL in Shoplinea deployment settings." },
                { status: 502 },
            );
        }

        return NextResponse.json({
            ok: true,
            key: payload?.key ? { name: String(payload.key.name || ""), preview: String(payload.key.preview || "") } : null,
            credit: { balanceCents: Math.max(0, Number(payload?.credit?.balanceCents) || 0), currency: "USD" },
            buyCreditUrl: safeUrl(payload?.buyCreditUrl),
            plan: payload?.plan ? { id: String(payload.plan.id || "free"), name: String(payload.plan.name || "Free") } : { id: "free", name: "Free" },
            connectedStore: payload?.connectedStore
                ? { storeName: String(payload.connectedStore.storeName || ""), storeUrl: String(payload.connectedStore.storeUrl || "") }
                : null,
        });
    } catch {
        return NextResponse.json({ error: "Unable to reach Zenad right now." }, { status: 500 });
    }
}

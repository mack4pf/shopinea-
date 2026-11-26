/* eslint-disable @typescript-eslint/no-explicit-any -- JSON from the Zenad API is checked field by field below */
import { NextResponse } from "next/server";
import { zenadErrorMessage } from "@/lib/zenad-error";

const MAX_KEY_LENGTH = 1024;

// Move Shoplinea ad balance to Zenad. action: send (create a pending transfer) | list (statuses)
export async function POST(request: Request) {
    try {
        const body = await request.json();
        const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
        const action = String(body.action || "");
        const endpoint = process.env.ZENAD_API_BASE_URL?.replace(/\/$/, "");
        if (!apiKey || apiKey.length > MAX_KEY_LENGTH) return NextResponse.json({ error: "Enter a valid Zenad API key." }, { status: 400 });
        if (!endpoint) return NextResponse.json({ error: "Zenad API is not configured yet." }, { status: 503 });
        const headers = { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` };

        if (action === "list") {
            const r = await fetch(`${endpoint}/v1/credit-transfers`, { headers, cache: "no-store" });
            const p = await r.json().catch(() => ({}));
            if (r.status === 404) return NextResponse.json({ transfers: [] });
            if (!r.ok) return NextResponse.json({ error: zenadErrorMessage(p?.error, "Zenad could not list transfers.") }, { status: r.status });
            return NextResponse.json({ transfers: (Array.isArray(p?.transfers) ? p.transfers : []).map((t: any) => ({ partnerRef: String(t.partnerRef || ""), status: String(t.status || ""), reason: t.reason ? String(t.reason) : null })) });
        }
        if (action !== "send") return NextResponse.json({ error: "Unknown action." }, { status: 400 });

        const amountUsd = Math.round(Number(body.amountUsd) * 100) / 100;
        const partnerRef = typeof body.partnerRef === "string" ? body.partnerRef.trim().slice(0, 80) : "";
        if (!Number.isFinite(amountUsd) || amountUsd < 1 || amountUsd > 100000) return NextResponse.json({ error: "Enter an amount between $1 and $100,000." }, { status: 400 });
        if (partnerRef.length < 4) return NextResponse.json({ error: "Missing transfer reference." }, { status: 400 });

        const r = await fetch(`${endpoint}/v1/credit-transfers`, { method: "POST", headers, body: JSON.stringify({ amountUsd, partnerRef }), cache: "no-store" });
        const p = await r.json().catch(() => ({}));
        if (r.status === 404) return NextResponse.json({ error: "Zenad is running an older version without credit transfers. Restart the Zenad server and try again. Your balance was not changed." }, { status: 502 });
        if (!r.ok) return NextResponse.json({ error: zenadErrorMessage(p?.error, "Zenad could not accept this transfer.") }, { status: r.status });
        return NextResponse.json({ transfer: { id: String(p?.transfer?.id || ""), status: String(p?.transfer?.status || "pending") } });
    } catch {
        return NextResponse.json({ error: "Unable to reach Zenad right now." }, { status: 500 });
    }
}

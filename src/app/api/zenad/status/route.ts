/* eslint-disable @typescript-eslint/no-explicit-any -- JSON from the Zenad API is checked field by field below */
import { NextResponse } from "next/server";
import { zenadErrorMessage } from "@/lib/zenad-error";

const MAX_KEY_LENGTH = 1024;

// Returns the status of the seller's Zenad campaigns (e.g. waiting for credit, live, completed)
// so the Shoplinea campaign history stays up to date.
export async function POST(request: Request) {
    try {
        const body = await request.json();
        const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
        const endpoint = process.env.ZENAD_API_BASE_URL?.replace(/\/$/, "");

        if (!apiKey || apiKey.length > MAX_KEY_LENGTH) {
            return NextResponse.json({ error: "Enter a valid Zenad API key." }, { status: 400 });
        }
        if (!endpoint) {
            return NextResponse.json({ error: "Zenad API is not configured yet." }, { status: 503 });
        }

        const response = await fetch(`${endpoint}/v1/campaigns`, {
            headers: { Authorization: `Bearer ${apiKey}` },
            cache: "no-store",
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
            return NextResponse.json({ error: zenadErrorMessage(payload?.error, "Zenad could not list campaigns.") }, { status: response.status });
        }
        const list: any[] = Array.isArray(payload?.campaigns) ? payload.campaigns : [];
        return NextResponse.json({
            campaigns: list.map((c) => ({
                id: String(c.id || ""),
                status: String(c.status || ""),
                durationDays: Number(c.durationDays) || null,
                endsAt: c.endsAt || null,
            })),
        });
    } catch {
        return NextResponse.json({ error: "Unable to reach Zenad right now." }, { status: 500 });
    }
}

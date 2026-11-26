import { NextResponse } from "next/server";
import { zenadErrorMessage } from "@/lib/zenad-error";

const MAX_KEY_LENGTH = 1024;

export async function POST(request: Request, context: { params: Promise<{ campaignId: string }> }) {
    try {
        const { campaignId } = await context.params;
        const body = await request.json();
        const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
        const endpoint = process.env.ZENAD_API_BASE_URL?.replace(/\/$/, "");

        if (!apiKey || apiKey.length > MAX_KEY_LENGTH) {
            return NextResponse.json({ error: "Enter a valid Zenad API key to sync performance." }, { status: 400 });
        }
        if (!endpoint) {
            return NextResponse.json({ error: "Zenad API is not configured yet." }, { status: 503 });
        }

        const response = await fetch(`${endpoint}/v1/campaigns/${encodeURIComponent(campaignId)}/metrics`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
            body: JSON.stringify({
                impressions: Number(body.impressions) || 0,
                clicks: Number(body.clicks) || 0,
                results: Number(body.results) || 0,
                spend: Number(body.spend) || 0,
            }),
            cache: "no-store",
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
            return NextResponse.json({ error: zenadErrorMessage(payload?.error, "Zenad could not sync these metrics.") }, { status: response.status });
        }
        return NextResponse.json({ ok: true });
    } catch {
        return NextResponse.json({ error: "Unable to sync Zenad performance right now." }, { status: 500 });
    }
}

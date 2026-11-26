/* eslint-disable @typescript-eslint/no-explicit-any -- JSON from the Zenad API is checked field by field below */
import { NextResponse } from "next/server";
import { zenadErrorMessage } from "@/lib/zenad-error";

const MAX_KEY_LENGTH = 1024;
const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? Math.round(x) : 0; };

// Sends the store traffic Shoplinea already records (views, visits, sales, countries) to Zenad,
// and returns Zenad's status, spend and ad credit so Shoplinea can show them.
// Zenad only records what is new since the last sync, so calling this often is safe.
export async function POST(request: Request) {
    try {
        const body = await request.json();
        const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
        const endpoint = process.env.ZENAD_API_BASE_URL?.replace(/\/$/, "");
        if (!apiKey || apiKey.length > MAX_KEY_LENGTH) return NextResponse.json({ error: "Enter a valid Zenad API key." }, { status: 400 });
        if (!endpoint) return NextResponse.json({ error: "Zenad API is not configured yet." }, { status: 503 });

        const campaigns = (Array.isArray(body.campaigns) ? body.campaigns : []).slice(0, 200)
            .filter((c: any) => c && typeof c.id === "string" && c.id)
            .map((c: any) => ({
                id: String(c.id).slice(0, 40),
                views: n(c.views), visits: n(c.visits), sales: n(c.sales),
                countries: (Array.isArray(c.countries) ? c.countries : []).filter((x: unknown) => typeof x === "string" && x.trim()).map((x: string) => x.trim().slice(0, 60)).slice(0, 30),
            }));
        const salesByCountry: Record<string, number> = {};
        if (body.salesByCountry && typeof body.salesByCountry === "object") {
            for (const [k, v] of Object.entries(body.salesByCountry).slice(0, 60)) if (k.trim()) salesByCountry[k.trim().slice(0, 60)] = n(v);
        }

        const response = await fetch(`${endpoint}/v1/traffic`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
            body: JSON.stringify({ campaigns, salesByCountry, practiceDelivered: (Array.isArray(body.practiceDelivered) ? body.practiceDelivered : []).filter((x: unknown) => typeof x === "string").map((x: string) => x.slice(0, 40)).slice(0, 50) }),
            cache: "no-store",
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) return NextResponse.json({ error: zenadErrorMessage(payload?.error, "Zenad could not sync right now."), syncError: payload?.syncError || null }, { status: response.status });

        return NextResponse.json({
            credit: { balanceCents: Math.max(0, Number(payload?.credit?.balanceCents) || 0) },
            // Practice mode (see src/components/zenad/practice.tsx).
            practice: {
                on: !!payload?.practice?.on,
                batches: (Array.isArray(payload?.practice?.batches) ? payload.practice.batches : []).slice(0, 20).map((b: any) => ({
                    id: String(b?.id || "").slice(0, 40), campaignId: String(b?.campaignId || "").slice(0, 40), orders: Math.min(50, n(b?.orders)),
                    countries: (Array.isArray(b?.countries) ? b.countries : []).filter((x: unknown) => typeof x === "string").map((x: string) => x.slice(0, 60)).slice(0, 20),
                })).filter((b: any) => b.id && b.orders > 0),
            },
            campaigns: (Array.isArray(payload?.campaigns) ? payload.campaigns : []).map((c: any) => ({
                id: String(c.id || ""), status: String(c.status || ""), spendCents: Math.max(0, Number(c.spendCents) || 0),
                name: String(c.brand || "").slice(0, 120), dailyBudget: Math.max(0, Number(c.dailyBudget) || 0),
                platforms: (Array.isArray(c.platforms) ? c.platforms : []).filter((x: unknown) => typeof x === "string").slice(0, 10),
                billedDays: Number(c.billedDays) || 0, durationDays: Number(c.durationDays) || null, endsAt: c.endsAt || null,
                reviewNote: typeof c.reviewNote === "string" ? c.reviewNote : null,
                zenadAdded: { views: n(c.zenadAdded?.views), visits: n(c.zenadAdded?.visits), sales: n(c.zenadAdded?.sales) },
                zenadToday: { day: String(c.zenadToday?.day || "").slice(0, 10), views: n(c.zenadToday?.views), visits: n(c.zenadToday?.visits), sales: n(c.zenadToday?.sales) },
                zenadCountries: (Array.isArray(c.zenadCountries) ? c.zenadCountries : []).filter((x: unknown) => typeof x === "string").map((x: string) => x.slice(0, 60)).slice(0, 30),
            })),
        });
    } catch {
        return NextResponse.json({ error: "Unable to reach Zenad right now." }, { status: 500 });
    }
}

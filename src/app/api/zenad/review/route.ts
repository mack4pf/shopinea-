/* eslint-disable @typescript-eslint/no-explicit-any -- JSON from the Zenad API is checked field by field below */
import { NextResponse } from "next/server";
import { zenadErrorMessage } from "@/lib/zenad-error";

const MAX_KEY_LENGTH = 1024;
const ID = /^[a-f0-9]{24}$/i;

// Preview and approve the ads Zenad AI wrote for a campaign.
// action: get | approve | reject (one ad) | approve_all | submit (send the approved ads)
export async function POST(request: Request) {
    try {
        const body = await request.json();
        const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
        const campaignId = typeof body.campaignId === "string" ? body.campaignId : "";
        const adId = typeof body.adId === "string" ? body.adId : "";
        const action = String(body.action || "");
        const endpoint = process.env.ZENAD_API_BASE_URL?.replace(/\/$/, "");
        if (!apiKey || apiKey.length > MAX_KEY_LENGTH) return NextResponse.json({ error: "Enter a valid Zenad API key." }, { status: 400 });
        if (!endpoint) return NextResponse.json({ error: "Zenad API is not configured yet." }, { status: 503 });
        if (!ID.test(campaignId)) return NextResponse.json({ error: "Campaign not found." }, { status: 404 });

        let path = `/v1/campaigns/${campaignId}`;
        let init: RequestInit = { method: "GET" };
        if (action === "approve" || action === "reject") {
            if (!ID.test(adId)) return NextResponse.json({ error: "Ad not found." }, { status: 404 });
            path += `/ads/${adId}/review`;
            init = { method: "POST", body: JSON.stringify({ decision: action }) };
        } else if (action === "approve_all") {
            path += "/approve-all"; init = { method: "POST", body: "{}" };
        } else if (action === "submit") {
            path += "/submit"; init = { method: "POST", body: "{}" };
        } else if (action !== "get") {
            return NextResponse.json({ error: "Unknown action." }, { status: 400 });
        }

        const response = await fetch(endpoint + path, {
            ...init,
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
            cache: "no-store",
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) return NextResponse.json({ error: zenadErrorMessage(payload?.error, "Zenad could not complete this."), upgrade: !!payload?.upgrade }, { status: response.status });

        const ad = (a: any) => ({
            id: String(a.id), platform: String(a.platform || ""), hook: String(a.hook || ""), script: String(a.script || ""),
            captions: Array.isArray(a.captions) ? a.captions.map(String) : [], cta: String(a.cta || ""),
            storyboard: Array.isArray(a.storyboard) ? a.storyboard.map((s: any) => ({ scene: Number(s.scene) || 0, visual: String(s.visual || ""), voiceover: String(s.voiceover || "") })) : [],
            status: String(a.status || "pending"), flagNote: a.flagNote ? String(a.flagNote) : null,
            // Preview image drawn by Grok in Zenad (public image link on the Zenad server).
            imageUrl: typeof a.imageUrl !== "string" ? null
                : a.aiImage && /^\/api\/ad-images\/[a-f0-9]{32}\.jpg$/.test(a.imageUrl) ? new URL(endpoint!).origin + a.imageUrl
                : /^https:\/\//.test(a.imageUrl) ? a.imageUrl.slice(0, 1000) : null, // the product's own photo
        });
        if (action === "get") {
            return NextResponse.json({
                campaign: { status: payload?.campaign?.status || "", reviewNote: payload?.campaign?.reviewNote || null, platforms: payload?.campaign?.platforms || [] },
                ads: (Array.isArray(payload?.ads) ? payload.ads : []).map(ad),
            });
        }
        if (payload?.ad) return NextResponse.json({ ad: ad(payload.ad) });
        return NextResponse.json({ status: String(payload?.status || ""), approved: Number(payload?.approved) || 0 });
    } catch {
        return NextResponse.json({ error: "Unable to reach Zenad right now." }, { status: 500 });
    }
}

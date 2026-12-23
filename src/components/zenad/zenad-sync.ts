/* eslint-disable @typescript-eslint/no-explicit-any -- Firestore records and Zenad JSON are checked field by field */
// Two-way traffic sync between Shoplinea and Zenad AI for the seller's Zenad campaigns.
//
// Shoplinea -> Zenad: the store's own views, visits and sales (and buyer countries).
// Zenad -> Shoplinea: status, ad spend, and traffic recorded in Zenad itself (e.g. by the Zenad admin).
//
// Each campaign keeps `zenadAdded`: the part of its numbers that came from Zenad. Shoplinea shows
// own + zenadAdded, and only ever sends its own part to Zenad, so nothing is lost or counted twice.
import { addDoc, collection, doc, getDocs, query, serverTimestamp, updateDoc, where } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import { zenadPost, zenadToShoplineaStatus } from "./zenad-shared";
import { applyPractice, reconcileZenadSales } from "./practice";

const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? Math.round(x) : 0; };
type Triple = { views: number; visits: number; sales: number };

const shown = (c: any): Triple => ({ views: Math.max(n(c.views), n(c.impressions)), visits: Math.max(n(c.visits), n(c.clicks)), sales: n(c.conversions) });
const added = (c: any): Triple => ({ views: n(c.zenadAdded?.views), visits: n(c.zenadAdded?.visits), sales: n(c.zenadAdded?.sales) });
const own = (c: any): Triple => {
    const s = shown(c), a = added(c);
    return { views: Math.max(0, s.views - a.views), visits: Math.max(0, s.visits - a.visits), sales: Math.max(0, s.sales - a.sales) };
};

let running = false;
let practiceDone: string[] = []; // practice batches created on the store, reported to Zenad on the next sync

export async function runZenadSync({ uid, apiKey, salesByCountry }: { uid: string; apiKey: string; salesByCountry?: Record<string, number> }) {
    if (running || !uid || !apiKey) return null;
    running = true;
    try {
        const snap = await getDocs(query(collection(db, "campaigns"), where("sellerId", "==", uid)));
        const docs = snap.docs.map((d: any) => ({ id: d.id, ...(d.data() as any) })).filter((c: any) => c.provider === "zenad_ai" && c.zenadCampaignId);
        const res = await zenadPost<any>("/api/zenad/sync", {
            apiKey,
            campaigns: docs.map((c: any) => ({
                id: c.zenadCampaignId, ...own(c),
                countries: (Array.isArray(c.countryReach) ? c.countryReach : c.countryReach ? [c.countryReach] : []).map(String).filter(Boolean),
            })),
            ...(salesByCountry ? { salesByCountry } : {}),
            practiceDelivered: practiceDone,
        });
        practiceDone = [];
        // Campaigns made in the Zenad app (not from Shoplinea) get a matching campaign here, so
        // traffic and sales recorded in Zenad have somewhere to show.
        const known = new Set(docs.map((c: any) => String(c.zenadCampaignId)));
        for (const r of (res.campaigns || []) as any[]) {
            if (!r.id || known.has(String(r.id)) || ["draft", "awaiting_credit"].includes(r.status)) continue;
            const z: Triple = { views: n(r.zenadAdded?.views), visits: n(r.zenadAdded?.visits), sales: n(r.zenadAdded?.sales) };
            const platforms: string[] = Array.isArray(r.platforms) ? r.platforms : [];
            const targetProducts = Array.isArray(r.targetProducts)
                ? r.targetProducts.filter((name: unknown): name is string => typeof name === "string" && name.trim().length > 0).map((name: string) => name.trim())
                : [];
            const targetType = r.targetType === "products" && targetProducts.length ? "products" : "store";
            const ref = await addDoc(collection(db, "campaigns"), {
                sellerId: uid, provider: "zenad_ai", zenadCampaignId: String(r.id), campaignName: r.name || "Zenad AI campaign",
                targetType, productName: targetType === "products" ? targetProducts : "Store wide", platforms, platform: platforms[0] || "meta",
                dailyBudget: n(r.dailyBudget), totalBudget: n(r.dailyBudget) * (r.durationDays || 1), durationDays: r.durationDays || null,
                startDate: String(r.launchedAt || r.createdAt || new Date().toISOString()).slice(0, 10), endDate: r.endsAt ? String(r.endsAt).slice(0, 10) : "",
                status: zenadToShoplineaStatus(r.status), zenadStatus: r.status, zenadSpend: n(r.spendCents) / 100,
                views: z.views, impressions: z.views, visits: z.visits, clicks: z.visits, conversions: z.sales, spend: 0, zenadAdded: z,
                destinationUrl: typeof r.destinationUrl === "string" ? r.destinationUrl : "",
                countryReach: Array.isArray(r.zenadCountries) ? r.zenadCountries : [], isPostpaid: false, createdAt: serverTimestamp(),
            });
            known.add(String(r.id));
            docs.push({ id: ref.id, sellerId: uid, provider: "zenad_ai", zenadCampaignId: String(r.id), zenadAdded: z, countryReach: r.zenadCountries || [] });
        }
        const byId = new Map<string, any>((res.campaigns || []).map((c: any) => [String(c.id), c]));
        await Promise.all(docs.map(async (c: any) => {
            const r = byId.get(String(c.zenadCampaignId));
            if (!r) return;
            const patch: Record<string, unknown> = {};
            if (r.status) {
                const mapped = zenadToShoplineaStatus(r.status);
                if (mapped !== c.status) patch.status = mapped;
                if (r.status !== c.zenadStatus) patch.zenadStatus = r.status;
            }
            const spend = n(r.spendCents) / 100;
            if (Math.abs(spend - (Number(c.zenadSpend) || 0)) > 0.001) patch.zenadSpend = spend;
            if (r.endsAt) { const end = String(r.endsAt).slice(0, 10); if (end !== c.endDate) patch.endDate = end; }
            if (typeof r.billedDays === "number" && r.billedDays !== c.zenadBilledDays) patch.zenadBilledDays = r.billedDays;
            if ((r.reviewNote || null) !== (c.zenadReviewNote || null)) patch.zenadReviewNote = r.reviewNote || null;
            // Traffic recorded in Zenad: show it on the campaign, on top of the store's own numbers.
            const z: Triple = { views: n(r.zenadAdded?.views), visits: n(r.zenadAdded?.visits), sales: n(r.zenadAdded?.sales) };
            const a = added(c);
            if (z.views !== a.views || z.visits !== a.visits || z.sales !== a.sales) {
                const o = own(c);
                patch.views = o.views + z.views; patch.impressions = o.views + z.views;
                patch.visits = o.visits + z.visits; patch.clicks = o.visits + z.visits;
                patch.conversions = o.sales + z.sales;
                patch.zenadAdded = z;
            }
            // Today's traffic recorded in Zenad (for "today" numbers on the dashboard).
            if (r.zenadToday?.day && JSON.stringify(r.zenadToday) !== JSON.stringify(c.zenadToday || null)) patch.zenadToday = r.zenadToday;
            // Countries of traffic recorded in Zenad join the campaign's countries.
            const current: string[] = (Array.isArray(c.countryReach) ? c.countryReach : c.countryReach ? [c.countryReach] : []).map(String);
            const extra = (Array.isArray(r.zenadCountries) ? r.zenadCountries : []).filter((x: string) => !current.some((y) => y.toLowerCase() === String(x).toLowerCase()));
            if (extra.length) patch.countryReach = [...current, ...extra].slice(0, 30);
            if (Object.keys(patch).length) await updateDoc(doc(db, "campaigns", c.id), patch);
        }));
        await reconcileZenadSales(uid, (res.campaigns || []) as any[], docs).catch(() => 0);
        const practice = await applyPractice(uid, res.practice, docs).catch(() => ({ on: false, delivered: [] as string[] }));
        practiceDone = practice.delivered;
        return { practiceOn: practice.on, creditCents: typeof res.credit?.balanceCents === "number" ? res.credit.balanceCents : null };
    } finally {
        running = false;
    }
}

import { NextResponse } from "next/server";
import { collection, doc, getDoc, getDocs, increment, limit, query, serverTimestamp, updateDoc, where, arrayUnion, runTransaction, addDoc } from "firebase/firestore";
import { db } from "@/lib/firebase/config";

type CampaignAutomation = {
    enabled?: boolean;
    platform?: string;
    countries?: string[];
    intervalMinutes?: number;
    durationHours?: number;
    viewsMin?: number;
    viewsMax?: number;
    visitsMin?: number;
    visitsMax?: number;
    conversionsMin?: number;
    conversionsMax?: number;
    totalTarget?: { views?: number; visits?: number; conversions?: number };
    appliedTotal?: { views?: number; visits?: number; conversions?: number };
    startedAt?: string;
    endsAt?: string;
    lastRunAt?: string;
    lastStepKey?: string;
    zenadSync?: boolean;
};

const numberValue = (value: unknown) => {
    const next = Number(value || 0);
    return Number.isFinite(next) ? next : 0;
};
const randomBetween = (min: number, max: number) => {
    const low = Math.min(min, max);
    const high = Math.max(min, max);
    return Math.floor(Math.random() * (high - low + 1)) + low;
};

const BOOST_PLATFORMS = ["meta", "facebook", "instagram", "tiktok", "google", "youtube"];

const FIRST_NAMES = ["Liam", "Emma", "Noah", "Olivia", "James", "Sophia", "Oliver", "Ava", "Ethan", "Isabella", "Lucas", "Mia", "Mason", "Charlotte", "Logan", "Amelia", "Aiden", "Harper", "Jack", "Evelyn", "Carter", "Abigail", "Sebastian", "Emily", "Owen", "Ella", "Caleb", "Elizabeth", "Ryan", "Camila", "Nathan", "Luna", "Wyatt", "Sofia", "Luke", "Avery", "Isaiah", "Mila", "Gabriel", "Aria"];
const LAST_NAMES = ["Smith", "Johnson", "Williams", "Brown", "Jones", "Garcia", "Miller", "Davis", "Wilson", "Taylor", "Anderson", "Thomas", "Jackson", "White", "Harris", "Martin", "Thompson", "Moore", "Young", "Allen", "King", "Wright", "Scott", "Torres", "Nguyen", "Hill", "Flores", "Green", "Adams", "Nelson", "Baker", "Hall", "Rivera", "Campbell", "Mitchell", "Carter", "Roberts", "Gomez", "Phillips", "Evans"];
const makeBuyer = (orderNumber: number) => {
    const first = FIRST_NAMES[Math.floor(Math.random() * FIRST_NAMES.length)];
    const last = LAST_NAMES[Math.floor(Math.random() * LAST_NAMES.length)];
    const name = `${first} ${last}`;
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, ".").replace(/^\.+|\.+$/g, "");
    return { id: `ad-${Date.now()}-${orderNumber}`, name, email: `${slug}.${orderNumber}@buyer.shoplinea.local` };
};
const PLATFORM_LABELS: Record<string, string> = { meta: "Meta Ads", facebook: "Facebook Ads", instagram: "Instagram Ads", tiktok: "TikTok Ads", google: "Google Ads", youtube: "YouTube Ads" };
// Country codes picked in the admin panel -> full names used on customer records.
const COUNTRY_NAMES: Record<string, string> = {
    US: "United States", GB: "United Kingdom", CA: "Canada", AU: "Australia", DE: "Germany", FR: "France",
    ES: "Spain", IT: "Italy", NL: "Netherlands", BR: "Brazil", MX: "Mexico", IN: "India", NG: "Nigeria",
    ZA: "South Africa", AE: "United Arab Emirates", SA: "Saudi Arabia", IE: "Ireland", NZ: "New Zealand",
    PH: "Philippines", PK: "Pakistan", ID: "Indonesia", KE: "Kenya", GH: "Ghana", EG: "Egypt", TR: "Turkey",
};
const countryNameFor = (code: string) => COUNTRY_NAMES[String(code).toUpperCase()] || code;

export async function POST(req: Request) {
    try {
        const body = await req.json().catch(() => ({})) as {
            campaignId?: string;
            action?: "run" | "stop" | "settings";
            userId?: string;
            force?: boolean;
            settings?: Partial<CampaignAutomation>;
        };
        const campaignId = String(body.campaignId || "");
        const action = body.action || "run";
        if (!campaignId && action !== "run") return NextResponse.json({ error: "Campaign is required." }, { status: 400 });

        const campaignRef = campaignId ? doc(db, "campaigns", campaignId) : null;
        const campaignSnap = campaignRef ? await getDoc(campaignRef) : null;
        if (campaignRef && !campaignSnap?.exists()) return NextResponse.json({ error: "Campaign not found." }, { status: 404 });
        const campaign = campaignSnap ? { id: campaignSnap.id, ...campaignSnap.data() } as any : null;

        if (action === "stop") {
            await updateDoc(campaignRef!, {
                "metricsAutomation.enabled": false,
                "metricsAutomation.stoppedAt": new Date().toISOString(),
            });
            return NextResponse.json({ ok: true, stopped: true });
        }

        // Save new automation settings (or apply defaults when first enabling).
        if (action === "settings" || body.force) {
            const s = body.settings || {};
            const intervalMinutes = Math.max(1, Math.min(1440, numberValue(s.intervalMinutes) || 60));
            const durationHours = Math.max(1, Math.min(24 * 7 * 4, numberValue(s.durationHours) || 24));
            const platform = BOOST_PLATFORMS.includes(String(s.platform)) ? String(s.platform) : String(campaign?.platform || "meta");
            const countries = Array.isArray(s.countries)
                ? s.countries.map((c) => String(c).trim()).filter(Boolean).slice(0, 12)
                : [];
            const settings: CampaignAutomation = {
                enabled: body.action === "settings" ? Boolean(s.enabled) : true,
                platform,
                countries,
                intervalMinutes,
                durationHours,
                viewsMin: Math.max(0, numberValue(s.viewsMin)),
                viewsMax: Math.max(0, numberValue(s.viewsMax)),
                visitsMin: Math.max(0, numberValue(s.visitsMin)),
                visitsMax: Math.max(0, numberValue(s.visitsMax)),
                conversionsMin: Math.max(0, numberValue(s.conversionsMin)),
                conversionsMax: Math.max(0, numberValue(s.conversionsMax)),
                zenadSync: campaign?.provider === "zenad_ai" && Boolean(campaign?.zenadCampaignId),
                appliedTotal: { views: 0, visits: 0, conversions: 0 },
                startedAt: new Date().toISOString(),
                endsAt: new Date(Date.now() + durationHours * 3600 * 1000).toISOString(),
            };
            const { lastRunAt, lastStepKey, ...cleanSettings } = settings;
            await updateDoc(campaignRef!, { metricsAutomation: cleanSettings });
            return NextResponse.json({ ok: true, saved: true, settings });
        }

        // action === "run": apply one step for every due campaign (or the one requested).
        const targets = campaignId
            ? [{ ref: campaignRef!, data: campaign! }]
            : (await getDocs(query(collection(db, "campaigns"), where("metricsAutomation.enabled", "==", true), limit(25)))).docs
                .map((d) => ({ ref: d.ref, data: { id: d.id, ...d.data() } as any }));

        let processed = 0;
        for (const target of targets) {
            const plan = target.data.metricsAutomation as CampaignAutomation | undefined;
            if (!plan || plan.enabled === false) continue;

            const intervalMinutes = Math.max(1, numberValue(plan.intervalMinutes) || 60);
            const lastRunAt = plan.lastRunAt ? new Date(plan.lastRunAt) : null;
            const now = new Date();
            if (!body.force && lastRunAt && now.getTime() - lastRunAt.getTime() < intervalMinutes * 60 * 1000) continue;
            if (plan.endsAt && new Date(plan.endsAt) <= now) {
                await updateDoc(target.ref, { "metricsAutomation.enabled": false, "metricsAutomation.stoppedAt": now.toISOString() });
                continue;
            }

            // Random per-step numbers from the admin's min/max ranges.
            const views = randomBetween(numberValue(plan.viewsMin), numberValue(plan.viewsMax));
            const visits = randomBetween(numberValue(plan.visitsMin), numberValue(plan.visitsMax));
            const conversions = randomBetween(numberValue(plan.conversionsMin), numberValue(plan.conversionsMax));
            if (views + visits + conversions <= 0) continue;

            const platform = plan.platform || target.data.platform || "meta";
            const countries = Array.isArray(plan.countries) ? plan.countries : [];

            // 1) Campaign metrics + country attribution (deterministic, transactional).
            await runTransaction(db, async (transaction) => {
                const snapshot = await transaction.get(target.ref);
                if (!snapshot.exists()) throw new Error("Campaign not found");
                const current = snapshot.data() as any;
                const currentViews = Math.max(Number(current.views || 0), Number(current.impressions || 0));
                const currentVisits = Math.max(Number(current.visits || 0), Number(current.clicks || 0));
                const currentConversions = Number(current.conversions || 0);
                const nextViews = currentViews + views;
                const nextVisits = currentVisits + visits;
                const nextConversions = currentConversions + conversions;

                const updates: Record<string, unknown> = {
                    views: nextViews,
                    impressions: nextViews,
                    visits: nextVisits,
                    clicks: nextVisits,
                    conversions: nextConversions,
                    platform,
                    performanceUpdatedAt: serverTimestamp(),
                };
                if (countries.length > 0) updates.countryReach = arrayUnion(...countries);
                transaction.update(target.ref, updates);
            });

            // 2) Create simulated buyer orders so sales appear in the seller's analytics
            //    (revenue chart, orders count, conversion rate) exactly like real sales.
            const sellerId = target.data.sellerId || target.data.userId;
            const sellerSnap = sellerId ? await getDoc(doc(db, "users", sellerId)) : null;
            const seller = sellerSnap?.exists() ? (sellerSnap.data() as any) : null;
            if (conversions > 0 && seller) {
                const products = Array.isArray(seller?.storeProducts) ? seller.storeProducts : [];
                const dayKey = new Date().toISOString().slice(0, 10);
                const primaryCountries = countries.length > 0 ? countries : ["US"];
                for (let index = 0; index < conversions && products.length > 0; index++) {
                    const product = products[index % products.length] as any;
                    const buyer = makeBuyer(index + 1);
                    const price = numberValue(product?.resellPrice || product?.price || 0);
                    const cost = numberValue(product?.price || 0);
                    await addDoc(collection(db, "orders"), {
                        productId: product?.id || `auto-${index}`,
                        productName: product?.name || "Store product",
                        productImage: product?.image || "",
                        category: product?.category || "General",
                        initialPrice: cost,
                        resellPrice: price,
                        resellerProfit: Math.max(0, price - cost),
                        resellerId: sellerId,
                        resellerName: seller.displayName || seller.storeName || "Merchant",
                        storeId: "primary",
                        storeName: seller.storeName || "Store",
                        storeSlug: seller.storeSlug || "",
                        customerId: buyer.id,
                        customerName: buyer.name,
                        customerEmail: buyer.email,
                        customerCountry: primaryCountries[index % primaryCountries.length],
                        customerAddress: "Address saved after checkout",
                        trafficSource: PLATFORM_LABELS[platform] || "Shoplinea Ads",
                        status: "paid_to_site",
                        paymentStatus: "paid",
                        createdAt: serverTimestamp(),
                    });
                }
            }

            // 3) Seller's store stats + daily counters (feeds analytics tiles and charts).
            if (sellerId) {
                const dayKey = new Date().toISOString().slice(0, 10);
                const statsUpdate: Record<string, unknown> = {
                    storeVisits: increment(visits),
                    storeViews: increment(views),
                    impressions: increment(views),
                    "stats.views": increment(views),
                    [`dailyStoreVisits.${dayKey}`]: increment(visits),
                    [`dailyStoreViews.${dayKey}`]: increment(views),
                    [`salesCount.${dayKey}`]: increment(conversions),
                };
                try {
                    await updateDoc(doc(db, "users", sellerId), statsUpdate);
                } catch { /* seller record may be missing; campaign metrics still apply */ }
            }

            // 4) Sync this step to Zenad AI so the seller's Zenad account shows the same numbers.
            if (target.data.provider === "zenad_ai" && target.data.zenadCampaignId && plan.zenadSync !== false) {
                try {
                    const savedKey = typeof seller?.zenadApiKey === "string" ? seller.zenadApiKey : "";
                    if (savedKey) {
                        const base = process.env.ZENAD_API_BASE_URL?.replace(/\/$/, "");
                        if (base) {
                            const sync = await fetch(`${base}/v1/campaigns/${target.data.zenadCampaignId}/metrics`, {
                                method: "POST",
                                headers: { "Content-Type": "application/json", Authorization: `Bearer ${savedKey}` },
                                body: JSON.stringify({ impressions: views, clicks: visits, results: conversions, spend: 0 }),
                            });
                            if (!sync.ok) console.error("zenad sync failed during automation:", sync.status);
                        }
                    }
                } catch (err) {
                    console.error("zenad sync error during automation:", err);
                }
            }

            // 5) Track automation progress.
            await updateDoc(target.ref, {
                "metricsAutomation.lastRunAt": now.toISOString(),
                "metricsAutomation.appliedTotal.views": increment(views),
                "metricsAutomation.appliedTotal.visits": increment(visits),
                "metricsAutomation.appliedTotal.conversions": increment(conversions),
                "metricsAutomation.lastStepKey": `${dayKeyFor()}:${Math.floor(now.getTime() / (intervalMinutes * 60 * 1000))}`,
            });

            processed++;
        }

        return NextResponse.json({ ok: true, processed });
    } catch (error) {
        console.error("campaign automation failed:", error);
        return NextResponse.json({ error: "Automation step failed." }, { status: 500 });
    }
}

function dayKeyFor() {
    return new Date().toISOString().slice(0, 10);
}

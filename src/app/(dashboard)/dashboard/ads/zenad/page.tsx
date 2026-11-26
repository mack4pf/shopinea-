"use client";

// Create ads with Zenad AI. A separate page from the Shoplinea ads page (/dashboard/ads),
// which keeps working as before with its own Shoplinea ad balance.
import { useEffect, useMemo, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { collection, doc, onSnapshot, query, where } from "firebase/firestore";
import { Loader2 } from "lucide-react";
import { auth, db } from "@/lib/firebase/config";
import ZenadAdsHub, { HubCampaign } from "@/components/zenad/ZenadAdsHub";

const num = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : 0;
};

export default function ZenadAdsPage() {
    const [uid, setUid] = useState<string | null>(null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Firestore user record
    const [userData, setUserData] = useState<any>(null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Firestore campaign records
    const [docs, setDocs] = useState<any[]>([]);
    const [salesByCountry, setSalesByCountry] = useState<Record<string, number>>({});
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let stopUser = () => {};
        let stopCampaigns = () => {};
        let stopOrders = () => {};
        const stopAuth = onAuthStateChanged(auth, (user) => {
            stopUser(); stopCampaigns(); stopOrders();
            if (!user) { setLoading(false); return; }
            setUid(user.uid);
            stopUser = onSnapshot(doc(db, "users", user.uid), (snap) => setUserData({ id: user.uid, ...snap.data() }));
            stopCampaigns = onSnapshot(query(collection(db, "campaigns"), where("sellerId", "==", user.uid)), (snap) => {
                // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Firestore campaign records
                setDocs(snap.docs.map((d) => ({ id: d.id, ...d.data() } as any)).filter((c) => c.provider === "zenad_ai"));
                setLoading(false);
            });
            // Buyer countries from the store's own orders (read only).
            stopOrders = onSnapshot(query(collection(db, "orders"), where("resellerId", "==", user.uid)), (snap) => {
                const counts: Record<string, number> = {};
                snap.docs.forEach((o) => {
                    const data = o.data() as any;
                    const addressCountry = typeof data?.customerAddress === "string" ? data.customerAddress.split(",").filter(Boolean).pop()?.trim() : "";
                    const country = String(data?.customerCountry || data?.cardPayment?.billingCountry || data?.country || addressCountry || "").trim();
                    if (country) counts[country] = (counts[country] || 0) + 1;
                });
                setSalesByCountry(counts);
            });
        });
        return () => { stopAuth(); stopUser(); stopCampaigns(); stopOrders(); };
    }, []);

    // Traffic numbers are the ones Shoplinea already records on each campaign.
    const campaigns: HubCampaign[] = useMemo(() => docs
        .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
        .map((c) => ({
            id: c.id,
            name: c.campaignName || "Zenad campaign",
            provider: c.provider,
            zenadCampaignId: c.zenadCampaignId,
            status: String(c.status || ""),
            platforms: Array.isArray(c.platforms) && c.platforms.length ? c.platforms : c.platform === "meta" ? ["facebook", "instagram"] : c.platform ? [String(c.platform)] : [],
            dailyBudget: num(c.dailyBudget),
            durationDays: c.durationDays ?? null,
            billedDays: num(c.zenadBilledDays),
            startDate: c.startDate,
            endDate: c.endDate,
            spendUsd: num(c.zenadSpend),
            views: Math.max(num(c.views), num(c.impressions)),
            visits: Math.max(num(c.visits), num(c.clicks)),
            sales: num(c.conversions),
            countries: (Array.isArray(c.countryReach) ? c.countryReach : c.countryReach ? [c.countryReach] : []).map(String).filter(Boolean),
        })), [docs]);

    if (loading) return <div className="flex h-[70vh] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>;

    return (
        <div className="pb-20 animate-in fade-in duration-500">
            <ZenadAdsHub uid={uid} userData={userData} campaigns={campaigns} salesByCountry={salesByCountry} />
        </div>
    );
}

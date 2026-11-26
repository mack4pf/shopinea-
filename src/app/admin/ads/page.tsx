"use client";

import { useState, useEffect } from "react";
import { db, auth } from "@/lib/firebase/config";
import { collection, query, getDocs, orderBy, updateDoc, doc, increment, where, serverTimestamp, getDoc, arrayUnion, deleteDoc, runTransaction } from "firebase/firestore";
import { COUNTRIES } from "@/lib/countries";
import { 
    Megaphone, 
    Zap, 
    Clock, 
    CheckCircle2, 
    XCircle, 
    Loader2,
    DollarSign,
    Target,
    BarChart3,
    ArrowUpRight,
    TrendingUp,
    Play,
    Pause,
    AlertCircle,
    UserCircle,
    Calendar,
    Wallet,
    Trash2,
    Eye
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { onAuthStateChanged } from "firebase/auth";

export default function AdCommandPage() {
    const [campaigns, setCampaigns] = useState<any[]>([]);
    const [adDeposits, setAdDeposits] = useState<any[]>([]);
    const [users, setUsers] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [processingId, setProcessingId] = useState<string | null>(null);

    // Per-campaign metrics automation (views/visits/conversions dripped over time).
    const [automationCampaignId, setAutomationCampaignId] = useState<string | null>(null);
    const [automationSaving, setAutomationSaving] = useState(false);
    const [automationForm, setAutomationForm] = useState({
        platform: "meta",
        countries: [] as string[],
        intervalMinutes: 60,
        durationHours: 24,
        viewsMin: 200,
        viewsMax: 500,
        visitsMin: 38,
        visitsMax: 50,
        conversionsMin: 2,
        conversionsMax: 5,
    });

    const todayAnalyticsKey = () => new Date().toISOString().slice(0, 10);
    const numberValue = (value: unknown) => {
        const next = Number(value || 0);
        return Number.isFinite(next) ? next : 0;
    };
    const todayStoreVisitsFor = (user: any) => numberValue(user?.dailyStoreVisits?.[todayAnalyticsKey()]);
    const totalStoreVisitsFor = (user: any) => numberValue(user?.storeVisits || user?.storeViews || user?.impressions || user?.stats?.views);
    const userForCampaign = (campaign: any) => users.find(user => user.id === campaign.sellerId || user.id === campaign.userId);

    const fetchData = async () => {
        try {
            // Fetch All Ad Campaigns
            const campSnap = await getDocs(query(collection(db, "campaigns"), orderBy("createdAt", "desc")));
            setCampaigns(campSnap.docs.map(d => ({ id: d.id, ...d.data() })));

            const usersSnap = await getDocs(collection(db, "users"));
            setUsers(usersSnap.docs.map(d => ({ id: d.id, ...d.data() })));

            // Fetch Pending Ad Deposits
            const adDepQuery = query(
                collection(db, "transactions"),
                where("type", "==", "ad_deposit"),
                where("status", "==", "pending")
            );
            const adDepSnap = await getDocs(adDepQuery);
            setAdDeposits(adDepSnap.docs.map(doc => ({ id: doc.id, ...doc.data() })));

        } catch (err) {
            console.error(err);
            toast.error("Failed to fetch ad network data.");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        const unsub = onAuthStateChanged(auth, async (u) => {
            if (u) {
                const userDoc = await getDoc(doc(db, "users", u.uid));
                if (userDoc.exists() && userDoc.data()?.isAdmin) {
                    fetchData();
                } else {
                    if (typeof window !== 'undefined') window.location.href = '/admin/login';
                }
            } else {
                if (typeof window !== 'undefined') window.location.href = '/admin/login';
            }
        });
        return () => unsub();
    }, []);

    const handleApproveCampaign = async (camp: any) => {
        setProcessingId(camp.id);
        try {
            await updateDoc(doc(db, "campaigns", camp.id), {
                status: "active",
                approvedAt: serverTimestamp()
            });

            const sellerDoc = await getDoc(doc(db, "users", camp.sellerId));
            if (sellerDoc.exists() && sellerDoc.data().email) {
                await fetch("/api/send-email", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        type: "custom",
                        to: sellerDoc.data().email,
                        data: {
                            subject: `Ad Campaign Approved - ${camp.platform?.toUpperCase()}`,
                            html: `<div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f9fafb; border-radius: 12px; border: 1px solid #e5e7eb;">
                                <h2 style="color: #111827; margin-bottom: 16px;">Traffic Protocol Active</h2>
                                <p style="color: #4b5563; line-height: 1.6;">Your <strong>${camp.platform?.toUpperCase() || 'network'}</strong> ad campaign has been approved and is now actively delivering traffic.</p>
                                <p style="color: #4b5563; line-height: 1.6;">You can track conversions and impressions in your dashboard.</p>
                            </div>`
                        }
                    })
                });
            }

            toast.success("Ad Campaign Propagated & Email Sent!");
            fetchData();
        } catch (err) {
            toast.error("Failed to activate campaign.");
        } finally {
            setProcessingId(null);
        }
    };

    const handleRejectCampaign = async (camp: any) => {
        const reason = window.prompt("Enter the rejection reason. This will be emailed to the merchant:");
        const cleanReason = reason?.trim();
        if (!cleanReason) {
            toast.error("A rejection reason is required.");
            return;
        }

        setProcessingId(`reject-${camp.id}`);
        try {
            const refundAmount = Number(camp.totalBudget || 0);
            await updateDoc(doc(db, "campaigns", camp.id), {
                status: "rejected",
                rejectionReason: cleanReason,
                rejectedAt: serverTimestamp()
            });

            if (camp.sellerId && refundAmount > 0) {
                await updateDoc(doc(db, "users", camp.sellerId), camp.isPostpaid ? {
                    pendingAdDebt: increment(-refundAmount)
                } : {
                    adWalletBalance: increment(refundAmount)
                });
            }

            const sellerDoc = await getDoc(doc(db, "users", camp.sellerId));
            if (sellerDoc.exists() && sellerDoc.data().email) {
                await fetch("/api/send-email", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        type: "custom",
                        to: sellerDoc.data().email,
                        data: {
                            subject: `Ad Campaign Rejected - ${camp.platform?.toUpperCase() || "ADS"}`,
                            html: `<p>Your ${camp.platform?.toUpperCase() || "ad"} campaign was rejected during review.</p>
                                <p><strong>Reason:</strong> ${cleanReason}</p>
                                ${refundAmount > 0 ? `<p><strong>Refund:</strong> $${refundAmount.toLocaleString()} has been ${camp.isPostpaid ? "removed from your pending ad debt" : "returned to your ad wallet"}.</p>` : ""}
                                <p>You can make the required changes and submit a new campaign anytime.</p>`
                        }
                    })
                });
            }

            toast.success("Campaign rejected, funds refunded, and email sent.");
            fetchData();
        } catch (err) {
            console.error(err);
            toast.error("Failed to reject campaign.");
        } finally {
            setProcessingId(null);
        }
    };

    const handleBoost = async (campaign: { id: string; provider?: string; zenadCampaignId?: string; sellerId?: string; userId?: string }, views: number, visits: number, conversions: number, countryText: string, zenadApiKey = "") => {
        try {
            const campaignRef = doc(db, "campaigns", campaign.id);
            const countries = countryText.split(',').map((country) => country.trim().toUpperCase()).filter(Boolean);

            if (campaign.provider === "zenad_ai" && campaign.zenadCampaignId) {
                // Prefer the seller's saved Zenad connection; fall back to a pasted key.
                let key = zenadApiKey.trim();
                const seller = users.find(user => user.id === campaign.sellerId || user.id === campaign.userId);
                if (!key && typeof seller?.zenadApiKey === "string") key = seller.zenadApiKey.trim();
                if (!key) {
                    toast.error("This seller has no Zenad API key connected yet.");
                    return;
                }
                const sync = await fetch(`/api/zenad/campaign/${encodeURIComponent(campaign.zenadCampaignId)}/metrics`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        apiKey: zenadApiKey,
                        impressions: Math.max(0, views),
                        clicks: Math.max(0, visits),
                        results: Math.max(0, conversions),
                        spend: 0,
                    }),
                });
                const payload = await sync.json().catch(() => ({}));
                if (!sync.ok) throw new Error(payload?.error || "Zenad performance sync failed.");
            }

            await runTransaction(db, async (transaction) => {
                const snapshot = await transaction.get(campaignRef);
                if (!snapshot.exists()) throw new Error("Campaign not found");

                const campaign = snapshot.data();
                const currentViews = Math.max(Number(campaign.views || 0), Number(campaign.impressions || 0));
                const currentVisits = Math.max(Number(campaign.visits || 0), Number(campaign.clicks || 0));
                const currentConversions = Number(campaign.conversions || 0);
                const nextViews = currentViews + Math.max(0, views);
                const nextVisits = currentVisits + Math.max(0, visits);
                const nextConversions = currentConversions + Math.max(0, conversions);

                const updates: Record<string, unknown> = {
                    views: nextViews,
                    impressions: nextViews,
                    visits: nextVisits,
                    clicks: nextVisits,
                    conversions: nextConversions,
                    performanceUpdatedAt: serverTimestamp(),
                };
                if (countries.length > 0) updates.countryReach = arrayUnion(...countries);
                transaction.update(campaignRef, updates);
            });

            toast.success(campaign.provider === "zenad_ai" ? "Metrics are synchronized with Zenad AI and Shoplinea." : "Views/impressions and visits/clicks are synchronized.");
            fetchData();
        } catch (err) {
            console.error(err);
            toast.error("Failed to inject performance.");
        }
    };

    const handleDeleteCampaign = async (campId: string) => {
        if (!window.confirm("Permenantly delete this campaign?")) return;
        setProcessingId(campId);
        try {
            await deleteDoc(doc(db, "campaigns", campId));
            toast.success("Campaign deleted.");
            fetchData();
        } catch (e) {
            toast.error("Failed to delete campaign.");
        } finally {
            setProcessingId(null);
        }
    };

    const openAutomationPanel = (camp: any) => {
        const plan = camp.metricsAutomation || {};
        setAutomationForm({
            platform: plan.platform || camp.platform || "meta",
            countries: Array.isArray(plan.countries) ? plan.countries : (Array.isArray(camp.countryReach) ? camp.countryReach.slice(0, 3) : ["US"]),
            intervalMinutes: plan.intervalMinutes || 60,
            durationHours: plan.durationHours || 24,
            viewsMin: plan.viewsMin ?? 200,
            viewsMax: plan.viewsMax ?? 500,
            visitsMin: plan.visitsMin ?? 38,
            visitsMax: plan.visitsMax ?? 50,
            conversionsMin: plan.conversionsMin ?? 2,
            conversionsMax: plan.conversionsMax ?? 5,
        });
        setAutomationCampaignId(camp.id);
    };

    const saveAutomation = async (enabled: boolean) => {
        if (!automationCampaignId) return;
        setAutomationSaving(true);
        try {
            const response = await fetch("/api/admin/campaign-automation", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    campaignId: automationCampaignId,
                    action: "settings",
                    settings: { ...automationForm, enabled },
                }),
            });
            const payload = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(payload?.error || "Automation save failed.");
            toast.success(enabled ? "Automation started. Metrics will drip on the schedule you set." : "Automation settings saved (paused).");
            setAutomationCampaignId(null);
            fetchData();
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Automation save failed.");
        } finally {
            setAutomationSaving(false);
        }
    };

    const stopAutomation = async (campId: string) => {
        try {
            const response = await fetch("/api/admin/campaign-automation", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ campaignId: campId, action: "stop" }),
            });
            const payload = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(payload?.error || "Stop failed.");
            toast.success("Automation stopped.");
            fetchData();
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Stop failed.");
        }
    };

    // Ticker: while the admin panel is open, run due automation steps every minute.
    // Each step only applies when its interval (per campaign) has elapsed.
    useEffect(() => {
        const tick = async () => {
            try {
                const response = await fetch("/api/admin/campaign-automation", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ action: "run" }),
                });
                const payload = await response.json().catch(() => ({}));
                if (response.ok && Number(payload?.processed) > 0) fetchData();
            } catch { /* network hiccup; next tick retries */ }
        };
        const timer = setInterval(tick, 60 * 1000);
        return () => clearInterval(timer);
    }, []);

    const handleApproveAdDeposit = async (dep: any) => {
        setProcessingId(dep.id);
        try {
            const userRef = doc(db, "users", dep.userId);
            const depRef = doc(db, "transactions", dep.id);

            // 1. Credit Ad Wallet + Apply Bonus
            await updateDoc(userRef, {
                adWalletBalance: increment(dep.amount + (dep.bonus || 0))
            });

            // 2. Mark Deposit as Completed
            await updateDoc(depRef, {
                status: "completed",
                approvedAt: serverTimestamp()
            });

            const userDoc = await getDoc(userRef);
            if (userDoc.exists() && userDoc.data().email) {
                await fetch("/api/send-email", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        type: "custom",
                        to: userDoc.data().email,
                        data: {
                            subject: "Ad Wallet Deposit Approved",
                            html: `<p>Hello ${userDoc.data().displayName || userDoc.data().fullName || "Merchant"},</p>
                                <p>Your ad wallet deposit has been approved.</p>
                                <p><strong>Amount:</strong> $${dep.amount?.toLocaleString()}</p>
                                ${(dep.bonus || 0) > 0 ? `<p><strong>Bonus:</strong> $${dep.bonus.toLocaleString()}</p>` : ""}
                                <p><strong>Total credited:</strong> $${(dep.amount + (dep.bonus || 0)).toLocaleString()}</p>`
                        }
                    })
                });
            }

            toast.success("Merchant Ad Wallet Credited & Email Sent!");
            fetchData();
        } catch (err) {
            toast.error("Deposit confirmation failed.");
        } finally {
            setProcessingId(null);
        }
    };

    const handleRejectAdDeposit = async (dep: any) => {
        const reason = window.prompt("Enter the deposit rejection reason. This will be emailed to the merchant:");
        const cleanReason = reason?.trim();
        if (!cleanReason) {
            toast.error("A rejection reason is required.");
            return;
        }

        setProcessingId(`reject-deposit-${dep.id}`);
        try {
            const userRef = doc(db, "users", dep.userId);
            await updateDoc(doc(db, "transactions", dep.id), {
                status: "declined",
                declineReason: cleanReason,
                declinedAt: serverTimestamp(),
                updatedAt: serverTimestamp()
            });

            const userDoc = await getDoc(userRef);
            if (userDoc.exists() && userDoc.data().email) {
                await fetch("/api/send-email", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        type: "custom",
                        to: userDoc.data().email,
                        data: {
                            subject: "Ad Wallet Deposit Rejected",
                            html: `<p>Hello ${userDoc.data().displayName || userDoc.data().fullName || "Merchant"},</p>
                                <p>Your ad wallet deposit request for <strong>$${dep.amount?.toLocaleString()}</strong> was rejected.</p>
                                <p><strong>Reason:</strong> ${cleanReason}</p>
                                <p>Please submit a new receipt after correcting the issue.</p>`
                        }
                    })
                });
            }

            toast.success("Ad deposit rejected & email sent.");
            fetchData();
        } catch (err) {
            console.error(err);
            toast.error("Deposit rejection failed.");
        } finally {
            setProcessingId(null);
        }
    };

    if (loading) return (
        <div className="h-screen flex items-center justify-center bg-zinc-950">
            <Loader2 className="w-10 h-10 animate-spin text-blue-600" />
        </div>
    );

    return (
        <div className="p-8 max-w-7xl mx-auto space-y-8 animate-in fade-in duration-500 pb-20">
            <div>
                <h1 className="text-2xl font-bold text-white">Ad Network</h1>
                <p className="text-sm text-zinc-500 mt-1">Manage campaigns, ad deposits, and performance metrics.</p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* Campaigns */}
                <div className="bg-white/[0.03] border border-white/[0.06] p-5 rounded-xl space-y-4 h-fit">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                            <Target className="w-4 h-4 text-indigo-400" />
                            <h2 className="text-sm font-semibold text-white">Campaigns</h2>
                        </div>
                        <span className="text-xs text-zinc-500 bg-white/[0.04] px-2.5 py-1 rounded border border-white/[0.06]">{campaigns.filter(c => c.status === 'scheduled' || c.status === 'reviewing').length} pending</span>
                    </div>

                    <div className="space-y-3">
                        {campaigns.length === 0 ? (
                            <div className="py-8 text-center">
                                <p className="text-sm text-zinc-600">No campaigns found</p>
                            </div>
                        ) : (
                            campaigns.map((c) => {
                                const todayStr = new Date().toISOString().split('T')[0];
                                const isExpired = c.endDate && c.endDate < todayStr;
                                const dStatus = isExpired ? 'completed' : c.status;
                                const seller = userForCampaign(c);
                                const sellerVisitsToday = todayStoreVisitsFor(seller);
                                const sellerTotalVisits = totalStoreVisitsFor(seller);
                                return (
                                <div key={c.id} className="bg-white/[0.02] border border-white/[0.04] p-4 rounded-lg group hover:border-indigo-500/30 transition-colors">
                                    <div className="flex justify-between items-start mb-3">
                                        <div className="flex items-center gap-3">
                                            <div className="w-8 h-8 rounded-lg bg-white/[0.04] flex items-center justify-center text-xs font-semibold text-zinc-400 border border-white/[0.06] uppercase">
                                                {c.platform?.slice(0,1) || 'A'}
                                            </div>
                                            <div>
                                                <p className="text-sm font-medium text-white">{c.productName || 'Campaign'}</p>
                                                <p className="text-[10px] text-violet-300 mt-1">
                                                    Store visits: {sellerVisitsToday.toLocaleString()} today / {sellerTotalVisits.toLocaleString()} total
                                                </p>
                                                <p className="text-xs text-zinc-500">{c.platform || 'General'} • {c.totalBudget ? `$${c.totalBudget.toLocaleString()}` : 'Custom'}</p>
                                            </div>
                                        </div>
                                        <div className="flex flex-col items-end gap-1.5">
                                            <span className={cn(
                                                "inline-flex items-center px-2 py-0.5 text-[10px] font-medium rounded border",
                                                dStatus === 'active' 
                                                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' 
                                                    : (dStatus === 'scheduled' || dStatus === 'reviewing')
                                                    ? 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                                                    : dStatus === 'completed'
                                                    ? 'bg-blue-500/10 text-blue-400 border-blue-500/20'
                                                    : 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                                            )}>
                                                {dStatus || 'queued'}
                                            </span>
                                            <button 
                                                onClick={() => handleDeleteCampaign(c.id)}
                                                className="text-zinc-600 hover:text-rose-400 transition-colors p-1"
                                            >
                                                <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                        </div>
                                    </div>

                                    {(dStatus === 'scheduled' || dStatus === 'reviewing') && (
                                        <div className="grid grid-cols-2 gap-2 mt-2">
                                        <button
                                            onClick={() => handleApproveCampaign(c)}
                                            disabled={!!processingId}
                                            className="w-full h-9 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium rounded-lg flex items-center justify-center gap-2 transition-colors"
                                        >
                                            {processingId === c.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                                            Activate Campaign
                                        </button>
                                        <button
                                            onClick={() => handleRejectCampaign(c)}
                                            disabled={!!processingId}
                                            className="w-full h-9 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-medium rounded-lg flex items-center justify-center gap-2 transition-colors"
                                        >
                                            {processingId === `reject-${c.id}` ? <Loader2 className="w-4 h-4 animate-spin" /> : <XCircle className="w-3.5 h-3.5" />}
                                            Reject
                                        </button>
                                        </div>
                                    )}

                                    {dStatus === 'active' && (
                                        <div className="mt-3 pt-3 border-t border-white/[0.06] space-y-2">
                                            {/* Traffic automation status / trigger */}
                                            <div className="flex items-center justify-between gap-2">
                                                <div className="flex items-center gap-2">
                                                    <Zap className={cn("w-3.5 h-3.5", c.metricsAutomation?.enabled ? "text-emerald-400" : "text-zinc-500")} />
                                                    <span className="text-[11px] text-zinc-400">
                                                        {c.metricsAutomation?.enabled
                                                            ? `Auto traffic ON · every ${c.metricsAutomation.intervalMinutes || 60} min${c.metricsAutomation.endsAt ? ` until ${new Date(c.metricsAutomation.endsAt).toLocaleDateString()}` : ""} · applied ${c.metricsAutomation.appliedTotal?.views || 0} views / ${c.metricsAutomation.appliedTotal?.visits || 0} visits / ${c.metricsAutomation.appliedTotal?.conversions || 0} sales`
                                                            : "Traffic automation off"}
                                                    </span>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    {c.metricsAutomation?.enabled ? (
                                                        <button onClick={() => stopAutomation(c.id)} className="text-[11px] font-medium text-rose-400 hover:text-rose-300 underline underline-offset-2">Stop</button>
                                                    ) : null}
                                                    <button onClick={() => openAutomationPanel(c)} className="text-[11px] font-medium text-indigo-400 hover:text-indigo-300 underline underline-offset-2">
                                                        {c.metricsAutomation?.enabled ? "Edit" : "Automate traffic"}
                                                    </button>
                                                </div>
                                            </div>

                                            {automationCampaignId === c.id && (
                                                <div className="rounded-lg border border-indigo-500/25 bg-indigo-500/[0.06] p-3 space-y-3">
                                                    <p className="text-xs font-semibold text-white">Traffic automation</p>
                                                    <p className="text-[11px] leading-4 text-zinc-400">Drip views, visits and sales to this campaign on a schedule. Numbers are also attributed to the platform and countries you pick, added to the seller's analytics and synced to Zenad when the campaign is a Zenad campaign.</p>
                                                    <div className="grid grid-cols-2 gap-2">
                                                        <label className="space-y-1">
                                                            <span className="text-[10px] font-medium text-zinc-500 uppercase tracking-wide">Platform shown to user</span>
                                                            <select value={automationForm.platform} onChange={(e) => setAutomationForm(prev => ({ ...prev, platform: e.target.value }))}
                                                                className="w-full h-9 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white px-2">
                                                                <option value="meta">Meta (Facebook & Instagram)</option>
                                                                <option value="facebook">Facebook</option>
                                                                <option value="instagram">Instagram</option>
                                                                <option value="tiktok">TikTok</option>
                                                                <option value="google">Google</option>
                                                                <option value="youtube">YouTube</option>
                                                            </select>
                                                        </label>
                                                        <label className="space-y-1">
                                                            <span className="text-[10px] font-medium text-zinc-500 uppercase tracking-wide">Countries</span>
                                                            <select multiple value={automationForm.countries} onChange={(e) => setAutomationForm(prev => ({ ...prev, countries: Array.from(e.target.selectedOptions).map(o => o.value) }))}
                                                                className="w-full h-20 bg-white/[0.04] border border-white/[0.08] rounded-lg text-xs text-white px-2 py-1">
                                                                {COUNTRIES.map(country => <option key={country.code} value={country.code}>{country.name}</option>)}
                                                            </select>
                                                        </label>
                                                    </div>
                                                    <div className="grid grid-cols-2 gap-2">
                                                        <label className="space-y-1">
                                                            <span className="text-[10px] font-medium text-zinc-500 uppercase tracking-wide">Every (minutes)</span>
                                                            <input type="number" min={1} max={1440} value={automationForm.intervalMinutes} onChange={(e) => setAutomationForm(prev => ({ ...prev, intervalMinutes: Math.max(1, Number(e.target.value) || 1) }))}
                                                                className="w-full h-9 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white px-3" />
                                                        </label>
                                                        <label className="space-y-1">
                                                            <span className="text-[10px] font-medium text-zinc-500 uppercase tracking-wide">Run for (hours)</span>
                                                            <input type="number" min={1} max={672} value={automationForm.durationHours} onChange={(e) => setAutomationForm(prev => ({ ...prev, durationHours: Math.max(1, Number(e.target.value) || 1) }))}
                                                                className="w-full h-9 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white px-3" />
                                                        </label>
                                                    </div>
                                                    <div className="grid grid-cols-3 gap-2">
                                                        {([
                                                            { key: "views", label: "Views / step", min: "viewsMin", max: "viewsMax" },
                                                            { key: "visits", label: "Visits / step", min: "visitsMin", max: "visitsMax" },
                                                            { key: "conversions", label: "Sales / step", min: "conversionsMin", max: "conversionsMax" },
                                                        ] as const).map(field => (
                                                            <div key={field.key} className="space-y-1">
                                                                <span className="text-[10px] font-medium text-zinc-500 uppercase tracking-wide">{field.label}</span>
                                                                <div className="grid grid-cols-2 gap-1">
                                                                    <input type="number" min={0} value={(automationForm as any)[field.min]} onChange={(e) => setAutomationForm(prev => ({ ...prev, [field.min]: Math.max(0, Number(e.target.value) || 0) } as any))}
                                                                        className="w-full h-9 bg-white/[0.04] border border-white/[0.08] rounded-lg text-xs text-white px-2" placeholder="min" />
                                                                    <input type="number" min={0} value={(automationForm as any)[field.max]} onChange={(e) => setAutomationForm(prev => ({ ...prev, [field.max]: Math.max(0, Number(e.target.value) || 0) } as any))}
                                                                        className="w-full h-9 bg-white/[0.04] border border-white/[0.08] rounded-lg text-xs text-white px-2" placeholder="max" />
                                                                </div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                    <div className="flex items-center gap-2 pt-1">
                                                        <button onClick={() => saveAutomation(true)} disabled={automationSaving}
                                                            className="flex-1 h-9 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-medium rounded-lg flex items-center justify-center gap-2">
                                                            {automationSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                                                            Start automation
                                                        </button>
                                                        <button onClick={() => setAutomationCampaignId(null)} disabled={automationSaving}
                                                            className="h-9 px-3 bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-zinc-300 text-xs font-medium rounded-lg">
                                                            Cancel
                                                        </button>
                                                    </div>
                                                </div>
                                            )}

                                            {/* Promotion suggestions */}
                                            {(() => {
                                                const cpmMap: Record<string, number> = { meta: 5, facebook: 5, tiktok: 3, google: 8, youtube: 6 };
                                                const ctrMap: Record<string, number> = { meta: 0.019, facebook: 0.019, tiktok: 0.009, google: 0.035, youtube: 0.005 };
                                                const convMap: Record<string, number> = { meta: 0.02, facebook: 0.02, tiktok: 0.015, google: 0.03, youtube: 0.01 };
                                                const p = (c.platform || 'meta').toLowerCase();
                                                const cpm = cpmMap[p] || 5;
                                                const ctr = ctrMap[p] || 0.019;
                                                const conv = convMap[p] || 0.02;
                                                const daily = c.dailyBudget || (c.totalBudget || 0);
                                                const sugImpr = Math.round((daily / cpm) * 1000);
                                                const sugClicks = Math.round(sugImpr * ctr);
                                                const sugConv = Math.round(sugClicks * conv);
                                                const todayEnd = new Date().toISOString().split('T')[0];
                                                const daysLeft = c.endDate ? Math.max(0, Math.ceil((new Date(c.endDate).getTime() - Date.now()) / 86400000)) : 0;
                                                return (
                                                    <div className="mb-3 p-3 bg-indigo-500/5 border border-indigo-500/15 rounded-lg space-y-2">
                                                        <div className="flex items-center gap-1.5 mb-2">
                                                            <Zap className="w-3 h-3 text-indigo-400" />
                                                            <span className="text-[10px] font-bold text-indigo-300 uppercase tracking-widest">Daily Projection</span>
                                                            {daysLeft > 0 && <span className="ml-auto text-[9px] text-zinc-500">{daysLeft}d left</span>}
                                                        </div>
                                                        <div className="grid grid-cols-3 gap-2 text-center">
                                                            <div className="bg-white/[0.03] rounded p-2">
                                                                <p className="text-sm font-bold text-white">{sugImpr.toLocaleString()}</p>
                                                                <p className="text-[9px] text-zinc-500">Impressions</p>
                                                            </div>
                                                            <div className="bg-white/[0.03] rounded p-2">
                                                                <p className="text-sm font-bold text-white">{sugClicks.toLocaleString()}</p>
                                                                <p className="text-[9px] text-zinc-500">Est. Clicks</p>
                                                            </div>
                                                            <div className="bg-white/[0.03] rounded p-2">
                                                                <p className="text-sm font-bold text-emerald-400">{sugConv}</p>
                                                                <p className="text-[9px] text-zinc-500">Est. Sales</p>
                                                            </div>
                                                        </div>
                                                        <p className="text-[9px] text-zinc-600">Based on ${cpm} CPM / {(ctr * 100).toFixed(1)}% CTR / {(conv * 100).toFixed(0)}% conv. rate for {p}</p>
                                                    </div>
                                                );
                                            })()}
                                            <p className="text-xs text-zinc-500">Inject performance metrics</p>
                                            <form 
                                                onSubmit={(e) => {
                                                    e.preventDefault();
                                                    const form = e.target as any;
                                                    handleBoost(
                                                        c,
                                                        parseInt(form.views.value || '0'),
                                                        parseInt(form.visits.value || '0'),
                                                        parseInt(form.conversions.value || '0'),
                                                        form.countries.value || '',
                                                        form.zenadApiKey?.value || ''
                                                    );
                                                    form.reset();
                                                }}
                                                className="space-y-3"
                                            >
                                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                                    <input 
                                                        type="number" 
                                                        name="views"
                                                        min="0"
                                                        placeholder="+ Views"
                                                        className="w-full h-9 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white px-3 focus:border-indigo-500/40 transition-colors placeholder:text-zinc-600"
                                                    />
                                                    <input 
                                                        type="number" 
                                                        name="visits"
                                                        min="0"
                                                        placeholder="+ Visits"
                                                        className="w-full h-9 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white px-3 focus:border-indigo-500/40 transition-colors placeholder:text-zinc-600"
                                                    />
                                                    <input
                                                        type="number"
                                                        name="conversions"
                                                        min="0"
                                                        placeholder="+ Conversions"
                                                        className="w-full h-9 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white px-3 focus:border-indigo-500/40 transition-colors placeholder:text-zinc-600"
                                                    />
                                                </div>
                                                <input 
                                                    type="text" 
                                                    name="countries"
                                                    defaultValue={Array.isArray(c.countryReach) ? c.countryReach.join(', ') : (c.countryReach || '')}
                                                    placeholder="Countries (e.g. US, UK, CA)" 
                                                    className="w-full h-9 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white px-3 focus:border-indigo-500/40 transition-colors placeholder:text-zinc-600"
                                                />
                                                {c.provider === "zenad_ai" && c.zenadCampaignId && (
                                                    <input
                                                        type="password"
                                                        name="zenadApiKey"
                                                        required
                                                        autoComplete="off"
                                                        placeholder="Zenad API key to sync both analytics"
                                                        className="w-full h-9 bg-cyan-500/[0.05] border border-cyan-400/20 rounded-lg text-sm text-white px-3 focus:border-cyan-400/50 transition-colors placeholder:text-zinc-600"
                                                    />
                                                )}
                                                <button type="submit" className="w-full h-9 bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500 hover:text-white text-xs font-medium rounded-lg transition-colors">
                                                    {c.provider === "zenad_ai" ? "Sync Metrics to Zenad + Shoplinea" : "Inject Metrics"}
                                                </button>
                                            </form>
                                            {c.countryReach && c.countryReach.length > 0 && (
                                                <div className="mt-2 text-[8px] font-black text-indigo-400 uppercase tracking-widest bg-indigo-500/10 p-2 rounded-lg break-words">
                                                    📍 {Array.isArray(c.countryReach) ? c.countryReach.join(', ') : c.countryReach}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )})
                        )}
                    </div>
                </div>

                {/* Ad Wallet Deposits */}
                <div className="bg-white/[0.03] border border-white/[0.06] p-5 rounded-xl space-y-4 h-fit">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                            <Wallet className="w-4 h-4 text-blue-400" />
                            <h2 className="text-sm font-semibold text-white">Ad Deposits</h2>
                        </div>
                        <span className="text-xs text-zinc-500 bg-white/[0.04] px-2.5 py-1 rounded border border-white/[0.06]">{adDeposits.length} pending</span>
                    </div>

                    <div className="space-y-3">
                        {adDeposits.length === 0 ? (
                            <div className="py-8 text-center">
                                <p className="text-sm text-zinc-600">No pending deposits</p>
                            </div>
                        ) : (
                            adDeposits.map((d) => (
                                <div key={d.id} className="bg-white/[0.02] border border-white/[0.04] p-4 rounded-lg">
                                    <div className="flex justify-between items-start mb-3">
                                        <div>
                                            <p className="text-sm font-medium text-white">{d.userName || 'Merchant'}</p>
                                            <p className="text-xs text-zinc-500">{d.method?.toUpperCase() || 'Transfer'} • {d.asset?.toUpperCase()}</p>
                                        </div>
                                        <div className="text-right">
                                            <p className="text-sm font-semibold text-white">${d.amount?.toLocaleString()}</p>
                                            {d.bonus > 0 && <p className="text-xs text-emerald-400">+${d.bonus} bonus</p>}
                                        </div>
                                    </div>
                                    <div className="grid grid-cols-2 gap-2">
                                        <button
                                            onClick={() => handleApproveAdDeposit(d)}
                                            disabled={!!processingId}
                                            className="w-full h-9 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium rounded-lg flex items-center justify-center gap-2 transition-colors"
                                        >
                                            {processingId === d.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                                            Approve
                                        </button>
                                        <button
                                            onClick={() => handleRejectAdDeposit(d)}
                                            disabled={!!processingId}
                                            className="w-full h-9 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-medium rounded-lg flex items-center justify-center gap-2 transition-colors"
                                        >
                                            {processingId === `reject-deposit-${d.id}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <XCircle className="w-3.5 h-3.5" />}
                                            Reject
                                        </button>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </div>
            </div>

            {/* Stats */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="p-5 bg-white/[0.03] border border-white/[0.06] rounded-xl flex items-center gap-4">
                    <div className="w-10 h-10 bg-indigo-500/10 rounded-lg flex items-center justify-center shrink-0">
                        <BarChart3 className="w-5 h-5 text-indigo-400" />
                    </div>
                    <div>
                        <p className="text-xs text-zinc-500">Total Impressions</p>
                        <p className="text-xl font-bold text-white">142.8M+</p>
                    </div>
                </div>
                <div className="p-5 bg-white/[0.03] border border-white/[0.06] rounded-xl flex items-center gap-4">
                    <div className="w-10 h-10 bg-blue-500/10 rounded-lg flex items-center justify-center shrink-0">
                        <TrendingUp className="w-5 h-5 text-blue-400" />
                    </div>
                    <div>
                        <p className="text-xs text-zinc-500">Avg Conversion Rate</p>
                        <p className="text-xl font-bold text-white">8.4%</p>
                    </div>
                </div>
                <div className="p-5 bg-white/[0.03] border border-white/[0.06] rounded-xl flex items-center gap-4">
                    <div className="w-10 h-10 bg-emerald-500/10 rounded-lg flex items-center justify-center shrink-0">
                        <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                    </div>
                    <div>
                        <p className="text-xs text-zinc-500">Active Campaigns</p>
                        <p className="text-xl font-bold text-white">{campaigns.filter(c => c.status === 'active').length}</p>
                    </div>
                </div>
                <div className="p-5 bg-white/[0.03] border border-white/[0.06] rounded-xl flex items-center gap-4">
                    <div className="w-10 h-10 bg-violet-500/10 rounded-lg flex items-center justify-center shrink-0">
                        <Eye className="w-5 h-5 text-violet-400" />
                    </div>
                    <div>
                        <p className="text-xs text-zinc-500">Store Visits Today</p>
                        <p className="text-xl font-bold text-white">{users.reduce((sum, user) => sum + todayStoreVisitsFor(user), 0).toLocaleString()}</p>
                        <p className="text-[10px] text-zinc-600">{users.reduce((sum, user) => sum + totalStoreVisitsFor(user), 0).toLocaleString()} current total</p>
                    </div>
                </div>
            </div>
        </div>
    );
}

function cn(...inputs: any[]) {
    return inputs.filter(Boolean).join(' ');
}

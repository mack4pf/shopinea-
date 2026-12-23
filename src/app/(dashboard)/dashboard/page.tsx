"use client";

import { useState, useEffect } from "react";
import { auth, db } from "@/lib/firebase/config";
import { doc, getDoc, collection, query, where, getDocs, orderBy, limit, updateDoc, onSnapshot } from "firebase/firestore";
import { onAuthStateChanged } from "firebase/auth";
import {
    ShoppingCart, TrendingUp, CheckCircle2, Circle,
    Loader2, Plus, Rocket, ChevronRight, Zap,
    Eye, Wallet, ArrowUpRight, Package, Megaphone,
    BarChart3, Settings, BadgeCheck
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCurrency } from "@/hooks/useCurrency";
import { formatNumber, formatPercent } from "@/lib/currency";
import { allStoresForAnalytics, analyticsNumber, orderBelongsToAnalyticsStore, storeTotalsForAnalytics } from "@/lib/store-analytics";
import { getStoreSubdomainUrl, makeLegacyStoreSlug, normalizeStoreSlug } from "@/lib/site";
import { PracticeBadge, loadPracticeOrders, loadZenadTraffic, usePracticeVisibility, usePracticeVisible } from "@/components/zenad/practice";

const numeric = analyticsNumber;
const firstName = (value: unknown) => {
    const name = typeof value === "string" ? value.trim() : "";
    return name ? name.split(/\s+/)[0] : "there";
};
const getConversionRate = (data: any, totalOrders: number, totalVisitors: number) => {
    const override = Number(data?.conversionRateOverride);
    if (Number.isFinite(override) && override >= 0) return override;
    return totalOrders > 0 && totalVisitors > 0 ? (totalOrders / totalVisitors) * 100 : 0;
};
const buildStoreBreakdown = (data: any, orders: any[]) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return allStoresForAnalytics(data).map((store: any) => {
        const storeOrders = orders.filter(order => orderBelongsToAnalyticsStore(order, store));
        const todayOrders = storeOrders.filter(order => {
            const createdAt = order?.createdAt?.toDate ? order.createdAt.toDate() : new Date(order?.createdAt || 0);
            return !Number.isNaN(createdAt.getTime()) && createdAt >= today;
        });
        const revenue = storeOrders.reduce((sum, order) => sum + numeric(order?.resellPrice || order?.totalAmount), 0);
        const revenueToday = todayOrders.reduce((sum, order) => sum + numeric(order?.resellPrice || order?.totalAmount), 0);
        const conversion = store.visits > 0 ? (storeOrders.length / store.visits) * 100 : 0;
        return { ...store, orders: storeOrders.length, ordersToday: todayOrders.length, revenue, revenueToday, conversion };
    });
};

const ensurePrimaryStoreSlug = async (userId: string, data: any) => {
    const rawSlug = String(data?.storeSlug || "");
    const existing = normalizeStoreSlug(data?.storeSlug);
    const storeSlug = existing || makeLegacyStoreSlug(userId, data?.storeName || data?.businessName || data?.displayName, "store");
    if (rawSlug === storeSlug) return { ...data, storeSlug };
    await updateDoc(doc(db, "users", userId), {
        storeSlug,
        updatedAt: new Date().toISOString(),
    });
    return { ...data, storeSlug };
};

export default function ResellerHome() {
    const router = useRouter();
    const [user, setUser] = useState<any>(null);
    const [userData, setUserData] = useState<any>(null);
    const [loading, setLoading] = useState(true);
    const [stats, setStats] = useState({ revenueToday: 0, ordersToday: 0, visitorsToday: 0, totalOrders: 0, totalVisitors: 0, zenadSales: 0, zenadSalesToday: 0 });
    const [recentOrders, setRecentOrders] = useState<any[]>([]);
    const [practiceCount, setPracticeCount] = useState(0);
    const [storeBreakdown, setStoreBreakdown] = useState<any[]>([]);
    const currency = useCurrency(userData);
    // Re-runs the load below when the admin flips the practice show/hide switch, so practice
    // orders and traffic disappear (or come back) from this page without a manual refresh.
    const [practiceTick, setPracticeTick] = useState(0);
    usePracticeVisibility(() => setPracticeTick((t) => t + 1));
    const practiceVisible = usePracticeVisible();

    useEffect(() => {
        const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
            try {
                if (firebaseUser) {
                setUser(firebaseUser);
                const userDoc = await getDoc(doc(db, "users", firebaseUser.uid));
                const rawData = userDoc.exists() ? userDoc.data() : {};
                const data = await ensurePrimaryStoreSlug(firebaseUser.uid, rawData);
                setUserData(data);

                if (data?.role === "buyer") { router.push("/buyer-orders"); return; }

                const storeTotals = storeTotalsForAnalytics(data);
                // "Today" must only count today's tracked visits — no falling back to
                // all-time totals, otherwise this card silently shows the all-time number.
                // Practice mode (development only): practice orders and traffic added in Zenad AI are included.
                const [practiceOrders, zenad] = await Promise.all([loadPracticeOrders(firebaseUser.uid), loadZenadTraffic(firebaseUser.uid)]);
                const visitorsToday = storeTotals.visitsToday + zenad.visitsToday;
                const totalVisitors = (storeTotals.visits || storeTotals.views) + (zenad.visits || zenad.views);

                const today = new Date();
                today.setHours(0, 0, 0, 0);
                const q = query(collection(db, "orders"), where("resellerId", "==", firebaseUser.uid), where("createdAt", ">=", today));
                const snap = await getDocs(q);
                let rev = 0;
                snap.docs.forEach(d => rev += numeric(d.data().resellPrice));
                const practiceToday = practiceOrders.filter((o: any) => (o.createdAt?.seconds || 0) * 1000 >= today.getTime());
                practiceToday.forEach((o: any) => rev += numeric(o.resellPrice));

                const allOrdersQ = query(collection(db, "orders"), where("resellerId", "==", firebaseUser.uid));
                const allOrdersSnap = await getDocs(allOrdersQ);
                const allOrders = [...allOrdersSnap.docs.map(d => ({ id: d.id, ...d.data() })), ...practiceOrders];
                const totalOrders = allOrdersSnap.size + practiceOrders.length;
                setPracticeCount(practiceOrders.length);

                setStats({ revenueToday: rev, ordersToday: snap.size + practiceToday.length, visitorsToday, totalOrders, totalVisitors, zenadSales: zenad.sales, zenadSalesToday: zenad.salesToday });
                setStoreBreakdown(buildStoreBreakdown(data, allOrders));

                const recentQ = query(collection(db, "orders"), where("resellerId", "==", firebaseUser.uid), orderBy("createdAt", "desc"), limit(5));
                let recentSnap;
                try {
                    recentSnap = await getDocs(recentQ);
                } catch (indexError) {
                    console.warn("Falling back to an unindexed recent-orders read:", indexError);
                    recentSnap = await getDocs(query(collection(db, "orders"), where("resellerId", "==", firebaseUser.uid)));
                }
                const toMillis = (value: any) => value?.toMillis ? value.toMillis() : value?.seconds ? value.seconds * 1000 : Date.parse(value || 0) || 0;
                setRecentOrders([...recentSnap.docs.map(d => ({ id: d.id, ...d.data() } as any)), ...practiceOrders].sort((a: any, b: any) => toMillis(b.createdAt) - toMillis(a.createdAt)).slice(0, 5));
                }
            } catch (error) {
                console.error("Dashboard overview failed to load:", error);
                setUserData({});
                setStats({ revenueToday: 0, ordersToday: 0, visitorsToday: 0, totalOrders: 0, totalVisitors: 0, zenadSales: 0, zenadSalesToday: 0 });
                setRecentOrders([]);
                setStoreBreakdown([]);
            } finally {
                setLoading(false);
            }
        });
        return () => unsubscribe();
    }, [practiceTick]); // practiceTick: re-load when the admin shows/hides practice data

    useEffect(() => {
        if (!user?.uid) return;
        const q = query(collection(db, "campaigns"), where("sellerId", "==", user.uid));
        return onSnapshot(q, (snap) => {
            const today = new Date().toISOString().slice(0, 10);
            let zenadSales = 0;
            let zenadSalesToday = 0;
            snap.docs.forEach((campaign) => {
                const data = campaign.data();
                if (data.provider !== "zenad_ai") return;
                zenadSales += Number(data.zenadAdded?.sales) || 0;
                if (data.zenadToday?.day === today) zenadSalesToday += Number(data.zenadToday.sales) || 0;
            });
            setStats((current) => ({ ...current, zenadSales, zenadSalesToday }));
        }, (error) => console.error("Zenad dashboard metrics failed to load:", error));
    }, [user?.uid]);

    if (loading) return (
        <div className="h-[80vh] flex items-center justify-center">
            <Loader2 className="w-5 h-5 animate-spin text-zinc-500" />
        </div>
    );

    // All-time conversion rate — keep this on one consistent time window
    // (total orders over total visits) rather than mixing "today" with "all-time".
    const conversionRate = getConversionRate(userData, stats.totalOrders, stats.totalVisitors);
    const conversion = formatPercent(conversionRate);

    const setupSteps = [
        { icon: Package,    title: "Add your first product",  desc: "Browse and select products to sell.", done: (userData?.storeProducts?.length > 0), href: '/dashboard/products' },
        { icon: Megaphone,  title: "Fund your ads wallet",    desc: "Start reaching buyers through targeted ads.", done: (userData?.adWalletBalance > 0), href: '/dashboard/ads' },
        { icon: Settings,   title: "Set up your store",       desc: "Customize your store name and branding.", done: !!userData?.storeName, href: '/dashboard/settings' },
        { icon: BadgeCheck, title: "Verify your identity",    desc: "Complete KYC to unlock payouts.", done: (userData?.kycStatus === 'verified' || userData?.kycStatus === 'pending'), href: '/dashboard/settings' },
    ];

    const doneCount = setupSteps.filter(s => s.done).length;
    const setupPct = Math.round((doneCount / setupSteps.length) * 100);

    return (
        <div className="space-y-6 animate-in fade-in duration-300 pb-10">

            {/* ── Header ── */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <p className="text-xs font-medium text-zinc-500 mb-1">Overview</p>
                    <h1 className="text-2xl font-bold text-white leading-tight">
                        Good day, {firstName(userData?.displayName)}
                    </h1>
                    <p className="text-sm text-zinc-500 mt-0.5">Here&apos;s what&apos;s happening with your store today.</p>
                    {practiceVisible && practiceCount > 0 && <p className="text-xs text-zinc-500 mt-1">Includes {practiceCount.toLocaleString()} practice orders and traffic from Zenad AI<PracticeBadge show /></p>}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    <button
                        onClick={() => window.open(getStoreSubdomainUrl(userData?.storeSlug || makeLegacyStoreSlug(user?.uid, userData?.storeName || userData?.displayName, "store")), "_blank")}
                        className="flex items-center gap-2 h-9 px-4 rounded-lg bg-white/[0.04] border border-white/[0.08] text-sm font-medium text-zinc-300 hover:bg-white/[0.08] transition-colors"
                    >
                        <Eye className="w-3.5 h-3.5" />
                        View Store
                    </button>
                    <button
                        onClick={() => router.push('/onboarding/reseller')}
                        className="flex items-center gap-2 h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-sm font-semibold text-white transition-colors"
                    >
                        <Plus className="w-3.5 h-3.5" />
                        Add Products
                    </button>
                </div>
            </div>

            {/* ── KPI Row ── */}
            <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
                {[
                    { label: "Revenue Today",  value: currency.money(stats.revenueToday), icon: TrendingUp,   color: "text-emerald-400", bg: "bg-emerald-500/10", trend: null },
                    { label: "Orders Today",   value: stats.ordersToday.toString(),                 icon: ShoppingCart, color: "text-blue-400",    bg: "bg-blue-500/10",    trend: null },
                    { label: "Zenad Sales",    value: formatNumber(stats.zenadSales),                icon: Megaphone,    color: "text-emerald-300", bg: "bg-emerald-500/10", trend: null, hint: `${formatNumber(stats.zenadSalesToday)} today · reported ad conversions` },
                    { label: "Visits Today",   value: formatNumber(stats.visitorsToday),             icon: Eye,          color: "text-violet-400",  bg: "bg-violet-500/10",  trend: null },
                    { label: "Total Visits",   value: formatNumber(stats.totalVisitors),             icon: Eye,          color: "text-sky-400",     bg: "bg-sky-500/10",     trend: null },
                    { label: "Conversion",     value: conversion,                                    icon: Zap,          color: "text-amber-400",   bg: "bg-amber-500/10",   trend: null },
                ].map((card, i) => (
                    <div key={i} className="bg-white/[0.03] border border-white/[0.06] rounded-xl p-5 flex flex-col gap-3">
                        <div className="flex items-center justify-between">
                            <span className="text-xs text-zinc-500">{card.label}</span>
                            <div className={`w-7 h-7 ${card.bg} rounded-lg flex items-center justify-center`}>
                                <card.icon className={`w-3.5 h-3.5 ${card.color}`} />
                            </div>
                        </div>
                        <p className="text-2xl font-bold text-white tracking-tight">{card.value}</p>
                        {"hint" in card && <p className="text-[10px] text-zinc-600">{card.hint}</p>}
                    </div>
                ))}
            </div>

            {/* ── Main Grid ── */}
            {storeBreakdown.length > 1 && (
                <div className="bg-white/[0.03] border border-white/[0.06] rounded-xl p-5 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                        <div>
                            <h2 className="text-sm font-semibold text-white">Store Performance</h2>
                            <p className="text-xs text-zinc-500 mt-1">Compare revenue, orders, visits, views, and conversion for each store.</p>
                        </div>
                        <button onClick={() => router.push('/dashboard/analytics')} className="text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1">
                            Full analytics <ArrowUpRight className="w-3 h-3" />
                        </button>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                        {storeBreakdown.map((store) => (
                            <div key={store.id} className="rounded-xl border border-white/[0.07] bg-zinc-950/40 p-4 space-y-3">
                                <div className="flex items-start justify-between gap-3">
                                    <div className="min-w-0">
                                        <p className="text-sm font-semibold text-white truncate">{store.name}</p>
                                        <p className="text-[10px] text-zinc-600">{store.products.length} products</p>
                                    </div>
                                    <p className="text-sm font-bold text-emerald-300">{currency.money(store.revenue)}</p>
                                </div>
                                <div className="grid grid-cols-2 gap-2 text-xs">
                                    <div className="rounded-lg bg-white/[0.03] p-2">
                                        <p className="text-zinc-600">Orders</p>
                                        <p className="font-bold text-white">{formatNumber(store.orders)}</p>
                                    </div>
                                    <div className="rounded-lg bg-white/[0.03] p-2">
                                        <p className="text-zinc-600">Visits</p>
                                        <p className="font-bold text-white">{formatNumber(store.visits)}</p>
                                    </div>
                                    <div className="rounded-lg bg-white/[0.03] p-2">
                                        <p className="text-zinc-600">Views</p>
                                        <p className="font-bold text-white">{formatNumber(store.views)}</p>
                                    </div>
                                    <div className="rounded-lg bg-white/[0.03] p-2">
                                        <p className="text-zinc-600">Conversion</p>
                                        <p className="font-bold text-white">{formatPercent(store.conversion)}</p>
                                    </div>
                                </div>
                                <div className="flex items-center justify-between rounded-lg bg-blue-500/[0.06] border border-blue-500/10 px-3 py-2">
                                    <span className="text-[10px] text-blue-200">Today</span>
                                    <span className="text-xs font-bold text-white">{currency.money(store.revenueToday)} - {store.ordersToday} orders - {formatNumber(store.visitsToday)} visits</span>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">

                {/* Left — checklist + ad CTA */}
                <div className="lg:col-span-2 space-y-5">

                    {/* Setup Checklist */}
                    <div className="bg-white/[0.03] border border-white/[0.06] rounded-xl p-5">
                        <div className="flex items-center justify-between mb-1">
                            <h2 className="text-sm font-semibold text-white">Getting Started</h2>
                            <span className="text-xs font-medium text-zinc-400">{doneCount}/{setupSteps.length} complete</span>
                        </div>
                        {/* Progress bar */}
                        <div className="w-full h-1 bg-white/[0.06] rounded-full mb-5 mt-2">
                            <div className="h-full bg-blue-500 rounded-full transition-all duration-700" style={{ width: `${setupPct}%` }} />
                        </div>
                        <div className="space-y-1">
                            {setupSteps.map((step, i) => (
                                <button
                                    key={i}
                                    onClick={() => router.push(step.href)}
                                    className="w-full flex items-center gap-4 px-4 py-3 rounded-lg hover:bg-white/[0.04] transition-colors text-left group"
                                >
                                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${step.done ? 'bg-emerald-500/15' : 'bg-white/[0.04] border border-white/[0.08]'}`}>
                                        {step.done
                                            ? <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                                            : <step.icon className="w-4 h-4 text-zinc-500" />
                                        }
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <p className={`text-sm font-medium leading-tight ${step.done ? 'text-zinc-500 line-through decoration-zinc-600' : 'text-zinc-200'}`}>{step.title}</p>
                                        <p className="text-xs text-zinc-600 mt-0.5">{step.desc}</p>
                                    </div>
                                    <ChevronRight className="w-4 h-4 text-zinc-700 group-hover:text-zinc-400 transition-colors shrink-0" />
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Ad / Campaign CTA */}
                    <div className="relative overflow-hidden rounded-xl border border-blue-500/20 bg-gradient-to-br from-blue-600/20 via-indigo-600/10 to-transparent p-6">
                        <div className="absolute -top-12 -right-12 w-48 h-48 bg-blue-600/20 rounded-full blur-[60px] pointer-events-none" />
                        <div className="relative flex flex-col sm:flex-row items-start sm:items-center gap-5">
                            <div className="w-11 h-11 rounded-xl bg-blue-500/20 border border-blue-500/30 flex items-center justify-center shrink-0">
                                <Rocket className="w-5 h-5 text-blue-400" />
                            </div>
                            <div className="flex-1">
                                <h3 className="text-sm font-semibold text-white">Start Advertising</h3>
                                <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                                    Reach buyers across Meta &amp; TikTok with automated campaigns. Fund your ads wallet to get started.
                                </p>
                            </div>
                            <button
                                onClick={() => router.push('/dashboard/ads')}
                                className="shrink-0 flex items-center gap-2 h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-sm font-semibold text-white transition-colors"
                            >
                                Launch Campaign
                                <ArrowUpRight className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    </div>

                    {/* Quick Links */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        {[
                            { label: "Products",   icon: Package,     href: '/dashboard/products',  color: "text-blue-400",    bg: "bg-blue-500/10" },
                            { label: "Analytics",  icon: BarChart3,   href: '/dashboard/analytics', color: "text-violet-400",  bg: "bg-violet-500/10" },
                            { label: "Orders",     icon: ShoppingCart,href: '/dashboard/orders',    color: "text-amber-400",   bg: "bg-amber-500/10" },
                            { label: "Marketing",  icon: Megaphone,   href: '/dashboard/marketing', color: "text-emerald-400", bg: "bg-emerald-500/10" },
                        ].map((link, i) => (
                            <button
                                key={i}
                                onClick={() => router.push(link.href)}
                                className="flex flex-col items-center gap-2.5 py-5 rounded-xl bg-white/[0.03] border border-white/[0.06] hover:bg-white/[0.06] hover:border-white/[0.10] transition-all group"
                            >
                                <div className={`w-9 h-9 ${link.bg} rounded-lg flex items-center justify-center group-hover:scale-110 transition-transform`}>
                                    <link.icon className={`w-4 h-4 ${link.color}`} />
                                </div>
                                <span className="text-xs font-medium text-zinc-400 group-hover:text-zinc-200 transition-colors">{link.label}</span>
                            </button>
                        ))}
                    </div>
                </div>

                {/* Right Sidebar */}
                <div className="space-y-5">

                    {/* Wallet Card */}
                    <div className="bg-white/[0.03] border border-white/[0.06] rounded-xl overflow-hidden">
                        <div className="p-5 border-b border-white/[0.05]">
                            <div className="flex items-center justify-between mb-5">
                                <div className="flex items-center gap-2">
                                    <Wallet className="w-4 h-4 text-zinc-400" />
                                    <h3 className="text-sm font-semibold text-white">Wallet</h3>
                                </div>
                                <button onClick={() => router.push('/dashboard/wallet')} className="text-xs text-zinc-500 hover:text-zinc-300 transition-colors flex items-center gap-1">
                                    Manage <ArrowUpRight className="w-3 h-3" />
                                </button>
                            </div>
                            <div className="space-y-4">
                                <div className="p-4 rounded-lg bg-white/[0.03] border border-white/[0.05]">
                                    <p className="text-xs text-zinc-500 mb-1.5">Main Balance</p>
                                    <p className="text-2xl font-bold text-white">{currency.money(userData?.walletBalance || 0)}</p>
                                </div>
                                <div className="p-4 rounded-lg bg-white/[0.03] border border-white/[0.05]">
                                    <div className="flex items-center justify-between mb-1.5">
                                        <p className="text-xs text-zinc-500">Ads Budget</p>
                                        {(userData?.adWalletBalance || 0) > 0 && (
                                            <span className="text-[10px] font-medium text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded">Active</span>
                                        )}
                                    </div>
                                    <p className="text-2xl font-bold text-white">{currency.money(userData?.adWalletBalance || 0)}</p>
                                </div>
                            </div>
                        </div>
                        <div className="p-4">
                            <button
                                onClick={() => router.push('/dashboard/wallet')}
                                className="w-full h-9 rounded-lg bg-blue-600 hover:bg-blue-700 text-sm font-semibold text-white transition-colors"
                            >
                                Add Funds
                            </button>
                        </div>
                    </div>

                    {/* Plan status */}
                    <div className="bg-white/[0.03] border border-white/[0.06] rounded-xl p-5">
                        <div className="flex items-center justify-between mb-4">
                            <h3 className="text-sm font-semibold text-white">Subscription</h3>
                            <button onClick={() => router.push('/dashboard/subscription')} className="text-xs text-zinc-500 hover:text-zinc-300 transition-colors">
                                Manage →
                            </button>
                        </div>
                        <div className="flex items-center gap-3 p-3 rounded-lg bg-white/[0.03] border border-white/[0.05]">
                            <div className="w-9 h-9 bg-blue-500/10 rounded-lg flex items-center justify-center">
                                <Zap className="w-4 h-4 text-blue-400" />
                            </div>
                            <div>
                                <p className="text-sm font-semibold text-white">{userData?.planName || "Free Plan"}</p>
                                <p className="text-xs text-zinc-500 mt-0.5">
                                    {userData?.planName ? "Active subscription" : "No active plan"}
                                </p>
                            </div>
                        </div>
                        {!userData?.planName && (
                            <button
                                onClick={() => router.push('/dashboard/subscription')}
                                className="w-full mt-3 h-9 rounded-lg bg-white/[0.04] border border-white/[0.08] text-sm font-medium text-zinc-300 hover:bg-white/[0.08] transition-colors"
                            >
                                Upgrade Plan
                            </button>
                        )}
                    </div>

                    {/* Recent Orders */}
                    <div className="bg-white/[0.03] border border-white/[0.06] rounded-xl p-5">
                        <div className="flex items-center justify-between mb-4">
                            <h3 className="text-sm font-semibold text-white">Recent Orders</h3>
                            <button onClick={() => router.push('/dashboard/orders')} className="text-xs text-zinc-500 hover:text-zinc-300 transition-colors">
                                View all →
                            </button>
                        </div>
                        {recentOrders.length === 0 ? (
                            <div className="flex flex-col items-center justify-center py-8 gap-2">
                                <div className="w-10 h-10 rounded-xl bg-white/[0.04] border border-white/[0.06] flex items-center justify-center">
                                    <ShoppingCart className="w-4 h-4 text-zinc-600" />
                                </div>
                                <p className="text-xs text-zinc-600 text-center">No orders yet. Start advertising to drive sales.</p>
                            </div>
                        ) : (
                            <div className="space-y-1">
                                {recentOrders.map((o) => (
                                    <div key={o.id} className="flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-white/[0.04] transition-colors cursor-pointer">
                                        <div className="w-8 h-8 rounded-lg bg-blue-500/10 flex items-center justify-center shrink-0">
                                            <ShoppingCart className="w-3.5 h-3.5 text-blue-400" />
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <p className="text-xs font-semibold text-zinc-200 truncate">#{o.id.replace(/^practice_/, "").slice(0, 8)}<PracticeBadge show={o.practice} /></p>
                                            <p className="text-[11px] text-zinc-600">{o.customerName || 'Customer'}</p>
                                        </div>
                                        <p className="text-xs font-semibold text-white shrink-0">{currency.money(o.resellPrice || 0)}</p>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}

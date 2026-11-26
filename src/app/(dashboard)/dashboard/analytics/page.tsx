"use client";

import { useState, useEffect } from "react";
import { auth, db } from "@/lib/firebase/config";
import { collection, query, where, getDocs, doc, getDoc, orderBy } from "firebase/firestore";
import { onAuthStateChanged } from "firebase/auth";
import {
    TrendingUp, Target, Zap, Users, ShoppingCart, Loader2,
    Eye, DollarSign, Package, ArrowRight, MapPin
} from "lucide-react";
import {
    Chart as ChartJS, CategoryScale, LinearScale, BarElement,
    Title, Tooltip, Legend, PointElement, LineElement, ArcElement, Filler
} from 'chart.js';
import { Line, Doughnut } from 'react-chartjs-2';
import Link from "next/link";
import { cn } from "@/lib/utils";
import { useCurrency } from "@/hooks/useCurrency";
import { formatNumber, formatPercent } from "@/lib/currency";
import { PracticeBadge, loadPracticeOrders, loadZenadTraffic, usePracticeVisibility, usePracticeVisible } from "@/components/zenad/practice";
import { allStoresForAnalytics, analyticsNumber, orderBelongsToAnalyticsStore, storeTotalsForAnalytics } from "@/lib/store-analytics";

ChartJS.register(CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend, PointElement, LineElement, ArcElement, Filler);

const numeric = analyticsNumber;
const safeText = (value: unknown, fallback = "") => {
    const text = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
    return text || fallback;
};
const getConversionRate = (data: any, totalOrders: number, totalVisits: number, impressions: number) => {
    const override = Number(data?.conversionRateOverride);
    if (Number.isFinite(override) && override >= 0) return override;
    const convBase = totalVisits || impressions;
    return convBase > 0 ? (totalOrders / convBase) * 100 : 0;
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
        const avgOrderValue = storeOrders.length > 0 ? revenue / storeOrders.length : 0;
        const conversion = store.visits > 0 ? (storeOrders.length / store.visits) * 100 : 0;
        return { ...store, orders: storeOrders.length, ordersToday: todayOrders.length, revenue, revenueToday, avgOrderValue, conversion };
    });
};

function computeChartData(orders: any[], timeframe: string): { labels: string[]; data: number[] } {
    const now = new Date();
    const toDate = (v: any): Date | null => {
        if (!v) return null;
        if (v?.toDate) return v.toDate();
        if (v instanceof Date) return v;
        if (typeof v === 'string' || typeof v === 'number') { const d = new Date(v); return isNaN(d.getTime()) ? null : d; }
        return null;
    };

    if (timeframe === '1H') {
        const BUCKETS = 12; const STEP = 5; // 5-min buckets
        const labels = Array.from({ length: BUCKETS }, (_, i) => {
            const d = new Date(now.getTime() - (BUCKETS - 1 - i) * STEP * 60000);
            return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
        });
        const data = Array(BUCKETS).fill(0);
        orders.forEach(o => {
            const t = toDate(o.createdAt); if (!t) return;
            const diffMin = (now.getTime() - t.getTime()) / 60000;
            if (diffMin >= 0 && diffMin < BUCKETS * STEP) {
                const idx = BUCKETS - 1 - Math.floor(diffMin / STEP);
                if (idx >= 0) data[idx] += o.resellPrice || 0;
            }
        });
        return { labels, data };
    }

    if (timeframe === '4H') {
        const BUCKETS = 8; const STEP = 30; // 30-min buckets
        const labels = Array.from({ length: BUCKETS }, (_, i) => {
            const d = new Date(now.getTime() - (BUCKETS - 1 - i) * STEP * 60000);
            return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
        });
        const data = Array(BUCKETS).fill(0);
        orders.forEach(o => {
            const t = toDate(o.createdAt); if (!t) return;
            const diffMin = (now.getTime() - t.getTime()) / 60000;
            if (diffMin >= 0 && diffMin < BUCKETS * STEP) {
                const idx = BUCKETS - 1 - Math.floor(diffMin / STEP);
                if (idx >= 0) data[idx] += o.resellPrice || 0;
            }
        });
        return { labels, data };
    }

    if (timeframe === '7D') {
        const DAYS = 7;
        const labels = Array.from({ length: DAYS }, (_, i) => {
            const d = new Date(now); d.setDate(d.getDate() - (DAYS - 1 - i)); d.setHours(0, 0, 0, 0);
            return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        });
        const data = Array(DAYS).fill(0);
        orders.forEach(o => {
            const t = toDate(o.createdAt); if (!t) return;
            const diff = Math.floor((now.getTime() - t.getTime()) / 86400000);
            if (diff >= 0 && diff < DAYS) data[DAYS - 1 - diff] += o.resellPrice || 0;
        });
        return { labels, data };
    }

    if (timeframe === '30D') {
        const DAYS = 30;
        const labels = Array.from({ length: DAYS }, (_, i) => {
            const d = new Date(now); d.setDate(d.getDate() - (DAYS - 1 - i)); d.setHours(0, 0, 0, 0);
            return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        });
        const data = Array(DAYS).fill(0);
        orders.forEach(o => {
            const t = toDate(o.createdAt); if (!t) return;
            const diff = Math.floor((now.getTime() - t.getTime()) / 86400000);
            if (diff >= 0 && diff < DAYS) data[DAYS - 1 - diff] += o.resellPrice || 0;
        });
        return { labels, data };
    }

    // All — monthly, last 6 months
    const MONTHS = 6;
    const labels = Array.from({ length: MONTHS }, (_, i) => {
        const d = new Date(now.getFullYear(), now.getMonth() - (MONTHS - 1 - i), 1);
        return d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
    });
    const data = Array(MONTHS).fill(0);
    orders.forEach(o => {
        const t = toDate(o.createdAt); if (!t) return;
        const mDiff = (now.getFullYear() - t.getFullYear()) * 12 + (now.getMonth() - t.getMonth());
        if (mDiff >= 0 && mDiff < MONTHS) data[MONTHS - 1 - mDiff] += o.resellPrice || 0;
    });
    return { labels, data };
}

export default function AnalyticsPage() {
    const [user, setUser] = useState<any>(null);
    const [userData, setUserData] = useState<any>(null);
    const [zenadShown, setZenadShown] = useState(false);
    const [practiceCount, setPracticeCount] = useState(0); // practice orders from Zenad AI included below (development only)
    const [loading, setLoading] = useState(true);
    const [timeframe, setTimeframe] = useState("7D");
    const [rawOrders, setRawOrders] = useState<any[]>([]);
    const [storeBreakdown, setStoreBreakdown] = useState<any[]>([]);

    const [stats, setStats] = useState({
        totalRevenue: 0, totalOrders: 0, totalImpressions: 0,
        totalVisits: 0, visitsToday: 0, conversionRate: 0, avgOrderValue: 0,
        topProducts: [] as any[],
        topCountry: "No traffic yet",
        topState: "No state yet",
        topCity: "No city yet",
        topTrafficSource: "Direct",
        estimatedProfit: 0,
        adSpend: 0,
        yesterdayRevenue: 0,
        yesterdayOrders: 0,
        bestStoreProduct: "No product yet",
        categoryDistribution: {} as Record<string, number>,
        recentOrders: [] as any[]
    });

    const chartData = computeChartData(rawOrders, timeframe);
    const currency = useCurrency(userData);
    // Re-runs the load below when the admin flips the practice show/hide switch.
    const [practiceTick, setPracticeTick] = useState(0);
    usePracticeVisibility(() => setPracticeTick((t) => t + 1));
    const practiceVisible = usePracticeVisible();

    useEffect(() => {
        const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
            if (firebaseUser) {
                setUser(firebaseUser);
                try {
                    const userDoc = await getDoc(doc(db, "users", firebaseUser.uid));
                    const uData = userDoc.data();
                    setUserData(uData);

                    const ordersQuery = query(
                        collection(db, "orders"),
                        where("resellerId", "==", firebaseUser.uid),
                        orderBy("createdAt", "desc")
                    );
                    let ordersSnap;
                    try {
                        ordersSnap = await getDocs(ordersQuery);
                    } catch (indexError) {
                        console.warn("Falling back to an unindexed analytics orders read:", indexError);
                        ordersSnap = await getDocs(query(collection(db, "orders"), where("resellerId", "==", firebaseUser.uid)));
                    }
                    // Practice mode (development only): practice orders and Zenad AI traffic count in these numbers,
                    // and the page says so under its title. Real wallet and payouts are not affected.
                    const practiceOrders = await loadPracticeOrders(firebaseUser.uid);
                    setPracticeCount(practiceOrders.length);
                    const orders = [...ordersSnap.docs.map(d => ({ id: d.id, ...d.data() } as any)), ...practiceOrders]
                        .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
                    const zenad = await loadZenadTraffic(firebaseUser.uid); // views/visits/spend added in Zenad AI (development only)
                    setRawOrders(orders);
                    setStoreBreakdown(buildStoreBreakdown(uData, orders));

                    const totalRev = orders.reduce((acc, curr) => acc + numeric(curr.resellPrice), 0);
                    const storeTotals = storeTotalsForAnalytics(uData);
                    setZenadShown(zenad.views + zenad.visits > 0);
                    const impressions = storeTotals.views + zenad.views;
                    const visits = storeTotals.visits + zenad.visits;
                    // Today's count only — don't fall back to the all-time total.
                    const visitsToday = storeTotals.visitsToday + zenad.visitsToday;
                    const convRate = getConversionRate(uData, orders.length, visits, impressions);
                    const avgVal = orders.length > 0 ? totalRev / orders.length : 0;
                    const yesterday = new Date();
                    yesterday.setDate(yesterday.getDate() - 1);
                    const yesterdayKey = yesterday.toISOString().slice(0, 10);
                    const yesterdayOrders = orders.filter(order => {
                        const createdAt = order?.createdAt?.toDate ? order.createdAt.toDate() : new Date(order?.createdAt || 0);
                        return !Number.isNaN(createdAt.getTime()) && createdAt.toISOString().slice(0, 10) === yesterdayKey;
                    });
                    const yesterdayRevenue = yesterdayOrders.reduce((sum, order) => sum + numeric(order.resellPrice), 0);
                    const estimatedProfit = orders.reduce((sum, order) => sum + numeric(order.resellerProfit || (numeric(order.resellPrice) - numeric(order.initialPrice))), 0);
                    const adSpend = numeric(uData?.adSpend || uData?.adStats?.spent || uData?.adsSpent || uData?.walletStats?.adSpend) + zenad.spend;

                    const productMap: Record<string, { sales: number, revenue: number }> = {};
                    orders.forEach(order => {
                        const name = safeText(order.productName, "Product");
                        if (!productMap[name]) productMap[name] = { sales: 0, revenue: 0 };
                        productMap[name].sales += numeric(order.quantity) || 1;
                        productMap[name].revenue += numeric(order.resellPrice);
                    });
                    const topProds = Object.entries(productMap)
                        .map(([name, data]) => ({ name, ...data }))
                        .sort((a, b) => b.revenue - a.revenue).slice(0, 5);

                    const catMap: Record<string, number> = {};
                    const countryMap: Record<string, number> = {};
                    const sourceMap: Record<string, number> = {};
                    orders.forEach(order => {
                        const cat = safeText(order.category, "General");
                        catMap[cat] = (catMap[cat] || 0) + 1;
                        const country = safeText(order.customerCountry || order.country, "Unknown");
                        countryMap[country] = (countryMap[country] || 0) + 1;
                        const source = safeText(order.trafficSource || order.source || order.adPlatform || order.platform, order.campaignId ? "Ads" : "Direct");
                        sourceMap[source] = (sourceMap[source] || 0) + 1;
                    });
                    const topCountry = Object.entries(countryMap).sort((a, b) => b[1] - a[1])[0]?.[0] || "No traffic yet";
                    const stateMap: Record<string, number> = {};
                    const cityMap: Record<string, number> = {};
                    orders.forEach((order: any) => {
                        const state = safeText(order.customerState || order.state, "");
                        const city = safeText(order.customerCity || order.city, "");
                        if (state) stateMap[state] = (stateMap[state] || 0) + 1;
                        if (city) cityMap[city] = (cityMap[city] || 0) + 1;
                    });
                    const topState = Object.entries(stateMap).sort((a, b) => b[1] - a[1])[0]?.[0] || "No state yet";
                    const topCity = Object.entries(cityMap).sort((a, b) => b[1] - a[1])[0]?.[0] || "No city yet";
                    const topTrafficSource = Object.entries(sourceMap).sort((a, b) => b[1] - a[1])[0]?.[0] || "Direct";
                    const bestStoreProduct = topProds[0]?.name || "No product yet";

                    setStats({
                        totalRevenue: totalRev, totalOrders: orders.length,
                        totalImpressions: impressions, totalVisits: visits, visitsToday, conversionRate: convRate,
                        avgOrderValue: avgVal,
                        topProducts: topProds, categoryDistribution: catMap,
                        topCountry, topState, topCity, topTrafficSource, estimatedProfit, adSpend, yesterdayRevenue, yesterdayOrders: yesterdayOrders.length, bestStoreProduct,
                        recentOrders: orders.slice(0, 5)
                    });
                } catch (e) {
                    console.error("Analytics Error:", e);
                }
            }
            setLoading(false);
        });
        return () => unsubscribe();
    }, [practiceTick]); // practiceTick: re-load when the admin shows/hides practice data

    const chartOptions: any = {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
            legend: { display: false },
            tooltip: {
                backgroundColor: '#18181b', titleColor: '#fff', bodyColor: '#a1a1aa',
                borderColor: 'rgba(255,255,255,0.06)', borderWidth: 1, padding: 12,
                cornerRadius: 8, titleFont: { weight: '600', size: 13 },
                bodyFont: { size: 12 }, displayColors: false
            }
        },
        scales: {
            y: {
                grid: { color: 'rgba(255,255,255,0.03)', drawTicks: false },
                border: { display: false },
                ticks: { color: '#52525b', font: { size: 11 }, callback: (v: any) => currency.money(Number(v)) }
            },
            x: {
                grid: { display: false }, border: { display: false },
                ticks: { color: '#52525b', font: { size: 11 } }
            }
        }
    };

    const salesData = {
        labels: chartData.labels,
        datasets: [{
            data: chartData.data,
            borderColor: '#3b82f6',
            backgroundColor: (context: any) => {
                const chart = context.chart;
                const { ctx, chartArea } = chart;
                if (!chartArea) return null;
                const gradient = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
                gradient.addColorStop(0, 'rgba(59,130,246,0.08)');
                gradient.addColorStop(1, 'rgba(59,130,246,0)');
                return gradient;
            },
            fill: true, tension: 0.4, borderWidth: 2,
            pointRadius: 0, pointHoverRadius: 5,
            pointHoverBackgroundColor: '#3b82f6',
            pointHoverBorderColor: '#fff', pointHoverBorderWidth: 2
        }]
    };

    const doughnutColors = ['#3b82f6', '#8b5cf6', '#10b981', '#f59e0b', '#ef4444'];

    if (loading) return (
        <div className="h-[60vh] flex items-center justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
        </div>
    );

    return (
        <div className="space-y-6 animate-in fade-in duration-500 pb-20">
            {/* Header */}
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-white">Analytics</h1>
                    <p className="text-sm text-zinc-500 mt-1">Track your store performance and sales data.</p>
                    {practiceVisible && (practiceCount > 0 || zenadShown) && <p className="text-xs text-zinc-500 mt-1">Includes {practiceCount.toLocaleString()} practice orders and traffic from Zenad AI<PracticeBadge show /></p>}
                </div>
                <div className="flex items-center gap-1 bg-white/[0.04] border border-white/[0.06] rounded-lg p-1">
                    {['1H', '4H', '7D', '30D', 'All'].map(t => (
                        <button key={t} onClick={() => setTimeframe(t)}
                            className={cn("px-3 py-1.5 rounded-md text-xs font-medium transition-colors",
                                timeframe === t ? "bg-white/[0.1] text-white" : "text-zinc-500 hover:text-zinc-300")}>
                            {t}
                        </button>
                    ))}
                </div>
            </div>

            {/* Hero Revenue + KPIs */}
            <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
                {/* Revenue Hero */}
                <div className="lg:col-span-2 relative rounded-2xl overflow-hidden p-6 bg-gradient-to-br from-blue-600 via-blue-700 to-indigo-800 shadow-xl shadow-blue-500/20">
                    <div className="absolute inset-0 opacity-20">
                        <div className="absolute top-0 right-0 w-48 h-48 bg-white rounded-full blur-3xl -translate-y-1/2 translate-x-1/4" />
                        <div className="absolute bottom-0 left-0 w-32 h-32 bg-blue-300 rounded-full blur-2xl translate-y-1/2 -translate-x-1/4" />
                    </div>
                    <div className="relative z-10">
                        <div className="flex items-center gap-2 mb-4">
                            <DollarSign className="w-4 h-4 text-blue-200" />
                            <span className="text-xs font-semibold text-blue-200 uppercase tracking-widest">Total Revenue</span>
                        </div>
                        <p className="text-4xl font-black text-white tracking-tight">
                            {currency.money(stats.totalRevenue)}
                        </p>
                        <p className="text-sm text-blue-200 mt-2">
                            Avg. {currency.money(stats.avgOrderValue)} per order
                        </p>
                        <div className="mt-6 flex items-center gap-4">
                            <div>
                                <p className="text-xs text-blue-300">Orders</p>
                                <p className="text-lg font-bold text-white">{stats.totalOrders}</p>
                            </div>
                            <div className="w-px h-8 bg-white/20" />
                            <div>
                                <p className="text-xs text-blue-300">Conversion</p>
                                <p className="text-lg font-bold text-white">{formatPercent(stats.conversionRate)}</p>
                            </div>
                            <div className="w-px h-8 bg-white/20" />
                            <div>
                                <p className="text-xs text-blue-300">Views</p>
                                <p className="text-lg font-bold text-white">{stats.totalImpressions.toLocaleString()}</p>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Supporting KPIs */}
                <div className="grid grid-cols-2 lg:grid-cols-1 lg:col-span-2 gap-4">
                    {[
                        { label: "Total Orders", value: formatNumber(stats.totalOrders), icon: Package, iconColor: "text-blue-400", iconBg: "bg-blue-500/10", change: "+0%" },
                        { label: "Store Views", value: formatNumber(stats.totalImpressions), icon: Eye, iconColor: "text-violet-400", iconBg: "bg-violet-500/10", change: "+0%" },
                        { label: "Visits Today", value: formatNumber(stats.visitsToday), icon: Users, iconColor: "text-emerald-400", iconBg: "bg-emerald-500/10", change: "" },
                        { label: "Conversion Rate", value: formatPercent(stats.conversionRate), icon: Target, iconColor: "text-amber-400", iconBg: "bg-amber-500/10", change: "" },
                        { label: "Avg. Order Value", value: currency.money(stats.avgOrderValue), icon: TrendingUp, iconColor: "text-emerald-400", iconBg: "bg-emerald-500/10", change: "" },
                    ].map((item, i) => (
                        <div key={i} className="bg-white/[0.03] border border-white/[0.06] rounded-xl p-4 hover:bg-white/[0.05] transition-colors flex items-center gap-4">
                            <div className={`w-10 h-10 ${item.iconBg} rounded-xl flex items-center justify-center shrink-0`}>
                                <item.icon className={`w-5 h-5 ${item.iconColor}`} />
                            </div>
                            <div className="min-w-0">
                                <p className="text-xs text-zinc-500 truncate">{item.label}</p>
                                <p className="text-xl font-bold text-white">{item.value}</p>
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-6 gap-3">
                {[
                    { label: "Best Product", value: stats.bestStoreProduct, sub: "Top revenue item", icon: Package },
                    { label: "Ad Spend vs Sales", value: `${currency.money(stats.adSpend)} / ${currency.money(stats.totalRevenue)}`, sub: "Spend compared to revenue", icon: Zap },
                    { label: "Profit Estimate", value: currency.money(stats.estimatedProfit), sub: "Revenue minus supplier cost", icon: DollarSign },
                    { label: "Top Country", value: stats.topCountry, sub: "Best converting market", icon: Users },                        { label: "Top State", value: stats.topState, sub: "Leading state or province", icon: MapPin },
                        { label: "Top City", value: stats.topCity, sub: "Leading buyer city", icon: MapPin },                    { label: "Traffic Source", value: stats.topTrafficSource, sub: "Leading source", icon: Target },
                    { label: "Yesterday", value: `${currency.money(stats.yesterdayRevenue)}`, sub: `${stats.yesterdayOrders} orders`, icon: TrendingUp },
                ].map((item) => (
                    <div key={item.label} className="rounded-xl border border-white/[0.06] bg-white/[0.03] p-4">
                        <item.icon className="h-4 w-4 text-blue-300" />
                        <p className="mt-3 text-[10px] font-bold uppercase tracking-widest text-zinc-500">{item.label}</p>
                        <p className="mt-1 truncate text-sm font-black text-white">{item.value}</p>
                        <p className="mt-0.5 text-[10px] text-zinc-600">{item.sub}</p>
                    </div>
                ))}
            </div>

            {storeBreakdown.length > 1 && (
                <div className="bg-white/[0.03] border border-white/[0.06] rounded-xl p-6 space-y-5">
                    <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
                        <div>
                            <h3 className="text-base font-semibold text-white">Store Comparison</h3>
                            <p className="text-xs text-zinc-500 mt-1">See what each store has made, how many buyers ordered, and how traffic converts.</p>
                        </div>
                        <div className="text-xs text-zinc-500">
                            {storeBreakdown.length} stores tracked
                        </div>
                    </div>
                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                        {storeBreakdown.map((store) => {
                            const bestRevenue = Math.max(...storeBreakdown.map(item => numeric(item.revenue)), 1);
                            const revenuePct = Math.round((numeric(store.revenue) / bestRevenue) * 100);
                            return (
                                <div key={store.id} className="rounded-xl border border-white/[0.07] bg-zinc-950/40 p-4">
                                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                                        <div className="min-w-0">
                                            <p className="text-sm font-semibold text-white truncate">{store.name}</p>
                                            <p className="text-[10px] text-zinc-600">{store.products.length} products</p>
                                        </div>
                                        <div className="text-left sm:text-right">
                                            <p className="text-lg font-black text-emerald-300">{currency.money(store.revenue)}</p>
                                            <p className="text-[10px] text-zinc-500">Today {currency.money(store.revenueToday)}</p>
                                        </div>
                                    </div>
                                    <div className="mt-4 h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                                        <div className="h-full rounded-full bg-emerald-500" style={{ width: `${revenuePct}%` }} />
                                    </div>
                                    <div className="mt-4 grid grid-cols-2 sm:grid-cols-5 gap-2">
                                        {[
                                            { label: "Orders", value: formatNumber(store.orders) },
                                            { label: "Visits", value: formatNumber(store.visits) },
                                            { label: "Views", value: formatNumber(store.views) },
                                            { label: "Conversion", value: formatPercent(store.conversion) },
                                            { label: "Avg Order", value: currency.money(store.avgOrderValue) },
                                        ].map((item) => (
                                            <div key={item.label} className="rounded-lg bg-white/[0.03] p-2">
                                                <p className="text-[10px] text-zinc-600">{item.label}</p>
                                                <p className="mt-1 text-xs font-bold text-white truncate">{item.value}</p>
                                            </div>
                                        ))}
                                    </div>
                                    <div className="mt-3 flex flex-wrap items-center gap-2 text-[10px] text-zinc-500">
                                        <span className="rounded-md bg-blue-500/[0.08] px-2 py-1 text-blue-200">{store.ordersToday} orders today</span>
                                        <span className="rounded-md bg-violet-500/[0.08] px-2 py-1 text-violet-200">{formatNumber(store.visitsToday)} visits today</span>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Charts Row */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Revenue line chart */}
                <div className="lg:col-span-2 bg-white/[0.03] border border-white/[0.06] rounded-xl p-6">
                    <div className="flex justify-between items-center mb-6">
                        <div>
                            <h3 className="text-base font-semibold text-white">Revenue Trend</h3>
                            <p className="text-xs text-zinc-500 mt-0.5">
                                {timeframe === '1H' ? 'Last hour (5-min intervals)' :
                                 timeframe === '4H' ? 'Last 4 hours (30-min intervals)' :
                                 timeframe === '7D' ? 'Daily revenue — last 7 days' :
                                 timeframe === '30D' ? 'Daily revenue — last 30 days' : 'Monthly revenue — all time'}
                            </p>
                        </div>
                        <div className="flex items-center gap-2">
                            <div className="w-2 h-2 rounded-full bg-blue-500" />
                            <span className="text-xs text-zinc-500">Sales</span>
                        </div>
                    </div>
                    <div className="h-[280px]">
                        <Line data={salesData} options={chartOptions} />
                    </div>
                </div>

                {/* Category split */}
                <div className="bg-white/[0.03] border border-white/[0.06] rounded-xl p-6 flex flex-col">
                    <h3 className="text-base font-semibold text-white mb-1">By Category</h3>
                    <p className="text-xs text-zinc-500 mb-5">Order distribution breakdown.</p>
                    <div className="h-[180px] relative flex items-center justify-center">
                        {Object.keys(stats.categoryDistribution).length > 0 ? (
                            <>
                                <Doughnut data={{
                                    labels: Object.keys(stats.categoryDistribution),
                                    datasets: [{
                                        data: Object.values(stats.categoryDistribution),
                                        backgroundColor: doughnutColors,
                                        borderWidth: 0, hoverOffset: 8
                                    }]
                                }} options={{ ...chartOptions, cutout: '72%' }} />
                                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                                    <p className="text-[10px] text-zinc-500 font-medium uppercase tracking-wider">Orders</p>
                                    <p className="text-2xl font-bold text-white">{stats.totalOrders}</p>
                                </div>
                            </>
                        ) : (
                            <div className="flex flex-col items-center">
                                <ShoppingCart className="w-8 h-8 text-zinc-700 mb-2" />
                                <p className="text-xs text-zinc-500">No data yet</p>
                            </div>
                        )}
                    </div>
                    <div className="space-y-1.5 mt-4">
                        {Object.entries(stats.categoryDistribution).map(([cat, val], i) => (
                            <div key={cat} className="flex justify-between items-center py-2 px-3 rounded-lg hover:bg-white/[0.03] transition-colors">
                                <div className="flex items-center gap-2.5">
                                    <div className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: doughnutColors[i % doughnutColors.length] }} />
                                    <span className="text-xs font-medium text-zinc-300">{cat}</span>
                                </div>
                                <span className="text-xs font-semibold text-white tabular-nums">{val}</span>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            {/* Bottom Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Top Products */}
                <div className="bg-white/[0.03] border border-white/[0.06] rounded-xl p-6">
                    <div className="flex items-center gap-2 mb-5">
                        <Package className="w-4 h-4 text-zinc-400" />
                        <h3 className="text-base font-semibold text-white">Top Products</h3>
                    </div>
                    {stats.topProducts.length === 0 ? (
                        <div className="py-10 text-center">
                            <Package className="w-8 h-8 text-zinc-700 mx-auto mb-2" />
                            <p className="text-xs text-zinc-500">No sales data yet.</p>
                        </div>
                    ) : (
                        <div className="space-y-1.5">
                            {stats.topProducts.map((p, i) => {
                                const maxRevenue = stats.topProducts[0]?.revenue || 1;
                                const pct = Math.round((p.revenue / maxRevenue) * 100);
                                return (
                                    <div key={i} className="group p-3 rounded-xl hover:bg-white/[0.04] transition-colors">
                                        <div className="flex items-center justify-between mb-1.5">
                                            <div className="flex items-center gap-3 min-w-0">
                                                <span className="text-xs font-bold text-zinc-600 w-4 shrink-0">#{i + 1}</span>
                                                <p className="text-sm font-medium text-zinc-200 truncate">{p.name}</p>
                                            </div>
                                            <div className="text-right shrink-0 ml-2">
                                                <p className="text-sm font-semibold text-white">{currency.money(p.revenue)}</p>
                                                <p className="text-[10px] text-zinc-600">{p.sales} sold</p>
                                            </div>
                                        </div>
                                        <div className="h-1 bg-white/[0.06] rounded-full overflow-hidden">
                                            <div className="h-full bg-blue-500 rounded-full transition-all duration-500" style={{ width: `${pct}%` }} />
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* Recent Orders */}
                <div className="bg-white/[0.03] border border-white/[0.06] rounded-xl p-6">
                    <div className="flex justify-between items-center mb-5">
                        <div className="flex items-center gap-2">
                            <ShoppingCart className="w-4 h-4 text-zinc-400" />
                            <h3 className="text-base font-semibold text-white">Recent Orders</h3>
                        </div>
                        <Link href="/dashboard/history?active=orders" className="text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1 transition-colors">
                            View all <ArrowRight className="w-3 h-3" />
                        </Link>
                    </div>
                    {stats.recentOrders.length === 0 ? (
                        <div className="py-10 text-center">
                            <ShoppingCart className="w-8 h-8 text-zinc-700 mx-auto mb-2" />
                            <p className="text-xs text-zinc-500">No orders yet.</p>
                        </div>
                    ) : (
                        <div className="space-y-1.5">
                            {stats.recentOrders.map((o, index) => {
                                const orderId = safeText(o.id, `order-${index}`);
                                const productName = safeText(o.productName, "Product");
                                const status = safeText(o.status, "pending");
                                return (
                                <div key={orderId} className="flex items-center justify-between p-3 rounded-xl hover:bg-white/[0.04] transition-colors">
                                    <div className="flex items-center gap-3 min-w-0">
                                        <div className="w-8 h-8 rounded-lg bg-white/[0.06] flex items-center justify-center shrink-0">
                                            <ShoppingCart className="w-3.5 h-3.5 text-zinc-500" />
                                        </div>
                                        <div className="min-w-0">
                                            <p className="text-sm font-medium text-zinc-200">#{orderId.slice(-6).toUpperCase()}<PracticeBadge show={o.practice} /></p>
                                            <p className="text-xs text-zinc-500 truncate max-w-[160px]">{productName}</p>
                                        </div>
                                    </div>
                                    <div className="text-right shrink-0 ml-2">
                                        <p className="text-sm font-semibold text-white">{currency.money(numeric(o.resellPrice))}</p>
                                        <span className={cn("text-[10px] font-medium capitalize",
                                            status === 'delivered' ? 'text-emerald-400' :
                                            status === 'cancelled' ? 'text-red-400' : 'text-blue-400'
                                        )}>
                                            {status}
                                        </span>
                                    </div>
                                </div>
                            )})}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}


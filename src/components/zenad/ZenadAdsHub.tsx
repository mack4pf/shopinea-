"use client";
/* eslint-disable @typescript-eslint/no-explicit-any -- JSON from the Zenad API is checked field by field below */

// The Shoplinea ads page, powered by Zenad AI.
// - Connect: the seller pastes their Zenad API key. Only that key links the two platforms.
// - Sync: views, visits, sales and countries that Shoplinea already records are sent to Zenad,
//   and Zenad's ad spend, status and credit come back to be shown here. How traffic reaches the
//   store is not touched: this only reads the numbers Shoplinea already has.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { doc, serverTimestamp, updateDoc } from "firebase/firestore";
import {
    ArrowLeft, ArrowLeftRight, ArrowRight, BarChart3, CheckCircle2, ExternalLink, Eye, Globe, KeyRound, Loader2, MapPin, Megaphone, MousePointerClick,
    Plus, RefreshCw, ShieldCheck, ShoppingBag, Sparkles, TrendingUp, Unplug, Wallet, Zap,
} from "lucide-react";
import { toast } from "sonner";
import { db } from "@/lib/firebase/config";
import { cn } from "@/lib/utils";
import { PlatformStack, StatusBadge, ZENAD_PLATFORMS, compact, platformNames, usd, zenadPost, zenadToShoplineaStatus } from "./zenad-shared";
import ZenadCreateSheet from "./ZenadCreateSheet";
import ZenadReviewSheet, { ReviewTarget } from "./ZenadReviewSheet";
import ZenadTransferSheet, { reconcileTransfers } from "./ZenadTransferSheet";
import { runZenadSync } from "./zenad-sync";
import { PracticePanel } from "./practice";

export type HubCampaign = {
    id: string;
    name: string;
    provider?: string;
    zenadCampaignId?: string;
    status: string;
    platforms: string[];
    dailyBudget: number;
    durationDays?: number | null;
    billedDays?: number;
    startDate?: string;
    endDate?: string;
    spendUsd: number;
    views: number;
    visits: number;
    sales: number;
    countries: string[];
};

type ZenadInfo = { keyName: string; keyPreview: string; creditCents: number; buyCreditUrl: string; planId: string; planName: string; storeName: string };

const SYNC_GAP_MS = 20000;
const cardCls = "rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-900/[0.03] dark:border-slate-800 dark:bg-slate-900/60 dark:shadow-none";

function Kpi({ icon: Icon, label, value, hint, accent }: { icon: any; label: string; value: string; hint?: string; accent: string }) {
    return (
        <div className={cn(cardCls, "p-4 sm:p-5")}>
            <div className="flex items-center justify-between">
                <span className="text-[13px] font-medium text-slate-500 dark:text-slate-400">{label}</span>
                <span className={cn("flex h-8 w-8 items-center justify-center rounded-lg", accent)}><Icon className="h-4 w-4" /></span>
            </div>
            <p className="mt-3 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">{value}</p>
            {hint && <p className="mt-1 truncate text-[12px] text-slate-500 dark:text-slate-400">{hint}</p>}
        </div>
    );
}

function Bars({ rows, empty }: { rows: { label: string; value: number; sub?: string }[]; empty: string }) {
    const max = Math.max(1, ...rows.map((r) => r.value));
    if (!rows.length) return <p className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">{empty}</p>;
    return (
        <ul className="space-y-3.5">
            {rows.map((r) => (
                <li key={r.label}>
                    <div className="mb-1.5 flex items-center justify-between gap-3 text-[13px]">
                        <span className="truncate font-medium text-slate-800 dark:text-slate-200">{r.label}</span>
                        <span className="shrink-0 text-slate-500 dark:text-slate-400">{r.sub}</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div className="h-full rounded-full bg-gradient-to-r from-slate-900 to-slate-600 dark:from-slate-200 dark:to-slate-400" style={{ width: `${Math.max(3, (r.value / max) * 100)}%` }} />
                    </div>
                </li>
            ))}
        </ul>
    );
}

export default function ZenadAdsHub({ uid, userData, campaigns, salesByCountry }: {
    uid: string | null; userData: any; campaigns: HubCampaign[]; salesByCountry: Record<string, number>;
}) {
    const apiKey: string = typeof userData?.zenadApiKey === "string" ? userData.zenadApiKey : "";
    const connected = Boolean(apiKey);
    const storeName: string = userData?.storeName || "your store";
    const storeUrl: string = userData?.storeSlug ? `https://${userData.storeSlug}.shoplinea.pro` : "";

    const [keyInput, setKeyInput] = useState("");
    const [changingKey, setChangingKey] = useState(false);
    const [connecting, setConnecting] = useState(false);
    const [zenad, setZenad] = useState<ZenadInfo | null>(null);
    const [syncing, setSyncing] = useState(false);
    const [syncedAt, setSyncedAt] = useState<Date | null>(null);
    const [syncError, setSyncError] = useState("");
    const [createOpen, setCreateOpen] = useState(false);

    useEffect(() => {
        window.dispatchEvent(new CustomEvent("shoplinea:support-widget", { detail: { hidden: createOpen } }));
    }, [createOpen]);
    const [review, setReview] = useState<ReviewTarget | null>(null);
    const [transferOpen, setTransferOpen] = useState(false);
    const shoplineaBalance = Math.max(0, Number(userData?.adWalletBalance) || 0);
    const lastSync = useRef(0);
    const campaignsRef = useRef(campaigns);
    campaignsRef.current = campaigns;
    const countriesRef = useRef(salesByCountry);
    countriesRef.current = salesByCountry;

    const zenadCampaigns = useMemo(() => campaigns.filter((c) => c.provider === "zenad_ai" && c.zenadCampaignId), [campaigns]);

    // Save Zenad's status/spend on the Shoplinea campaign so history and analytics show it.
    const applyRemote = useCallback(async (docId: string, remote: { status?: string; spendCents?: number; endsAt?: string | null; billedDays?: number; reviewNote?: string | null }) => {
        const local = campaignsRef.current.find((c) => c.id === docId);
        if (!local) return;
        const patch: Record<string, unknown> = {};
        if (remote.status) {
            const mapped = zenadToShoplineaStatus(remote.status);
            if (mapped !== local.status) patch.status = mapped;
            patch.zenadStatus = remote.status;
        }
        if (typeof remote.spendCents === "number" && Math.abs(remote.spendCents / 100 - local.spendUsd) > 0.001) patch.zenadSpend = remote.spendCents / 100;
        if (remote.endsAt) { const end = String(remote.endsAt).slice(0, 10); if (end !== local.endDate) patch.endDate = end; }
        if (typeof remote.billedDays === "number" && remote.billedDays !== local.billedDays) patch.zenadBilledDays = remote.billedDays;
        if (remote.reviewNote !== undefined) patch.zenadReviewNote = remote.reviewNote || null;
        if (Object.keys(patch).length) await updateDoc(doc(db, "campaigns", docId), patch).catch(() => {});
    }, []);

    const verify = useCallback(async (key: string) => {
        const data = await zenadPost<any>("/api/zenad/verify", { apiKey: key });
        const info: ZenadInfo = {
            keyName: data.key?.name || "Zenad API key", keyPreview: data.key?.preview || "",
            creditCents: Number(data.credit?.balanceCents) || 0, buyCreditUrl: data.buyCreditUrl || "",
            planId: data.plan?.id || "free", planName: data.plan?.name || "Free", storeName: data.connectedStore?.storeName || "",
        };
        return { data, info };
    }, []);

    // Send store traffic to Zenad and bring back status, spend and credit.
    const sync = useCallback(async (force = false) => {
        if (!apiKey) return;
        if (!force && Date.now() - lastSync.current < SYNC_GAP_MS) return;
        lastSync.current = Date.now();
        setSyncing(true);
        try {
            const { info } = await verify(apiKey);
            setZenad(info);
            // Two-way traffic sync (store traffic to Zenad; status, spend and Zenad-recorded traffic back).
            if (uid) {
                const out = await runZenadSync({ uid, apiKey, salesByCountry: countriesRef.current });
                if (out && typeof out.creditCents === "number") setZenad((z) => (z ? { ...z, creditCents: out.creditCents as number } : z));
            }
            if (uid) await reconcileTransfers(uid, apiKey).catch(() => {});
            setSyncedAt(new Date());
            setSyncError("");
        } catch (e) {
            setSyncError(e instanceof Error ? e.message : "Could not reach Zenad.");
        } finally {
            setSyncing(false);
        }
    }, [apiKey, uid, verify]);

    useEffect(() => {
        if (!apiKey) { setZenad(null); return; }
        sync(true);
        const onFocus = () => sync();
        window.addEventListener("focus", onFocus);
        const timer = window.setInterval(() => sync(), 120000);
        return () => { window.removeEventListener("focus", onFocus); window.clearInterval(timer); };
    }, [apiKey, sync]);

    const connect = async () => {
        const key = keyInput.trim();
        if (!key) { toast.error("Paste your Zenad API key first."); return; }
        if (!uid) return;
        setConnecting(true);
        try {
            const { info } = await verify(key);
            await updateDoc(doc(db, "users", uid), {
                zenadApiKey: key,
                zenadAccount: { keyName: info.keyName, keyPreview: info.keyPreview },
                zenadConnectedAt: serverTimestamp(),
            });
            setZenad(info);
            setKeyInput("");
            setChangingKey(false);
            toast.success(`Zenad AI is now connected to ${storeName}.`);
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Could not verify the API key.");
        } finally {
            setConnecting(false);
        }
    };

    const disconnect = async () => {
        if (!uid || !window.confirm("Disconnect Zenad AI from this store? Running campaigns keep running in Zenad.")) return;
        await updateDoc(doc(db, "users", uid), { zenadApiKey: "", zenadAccount: null, zenadConnectedAt: null }).catch(() => toast.error("Could not disconnect."));
        setZenad(null);
        toast.success("Zenad AI disconnected.");
    };

    const openBuy = () => (zenad?.buyCreditUrl ? window.open(zenad.buyCreditUrl, "_blank", "noopener,noreferrer") : toast.error("Reconnect to load your Zenad link."));

    // Totals for the analytics row
    const totals = useMemo(() => {
        const t = campaigns.reduce((a, c) => ({ spend: a.spend + (c.spendUsd || 0), views: a.views + c.views, visits: a.visits + c.visits, sales: a.sales + c.sales }), { spend: 0, views: 0, visits: 0, sales: 0 });
        const countrySet = new Set<string>([...Object.keys(salesByCountry), ...campaigns.flatMap((c) => c.countries)]);
        return { ...t, conversion: t.visits ? (t.sales / t.visits) * 100 : 0, costPerSale: t.spend > 0 && t.sales > 0 ? t.spend / t.sales : null, countries: countrySet.size, live: campaigns.filter((c) => c.status === "active").length };
    }, [campaigns, salesByCountry]);

    const byCampaign = useMemo(() => [...campaigns].sort((a, b) => b.views - a.views).slice(0, 6)
        .map((c) => ({ label: c.name, value: c.views, sub: `${compact(c.views)} views · ${compact(c.visits)} visits · ${compact(c.sales)} sales` })), [campaigns]);
    const byCountry = useMemo(() => Object.entries(salesByCountry).sort((a, b) => b[1] - a[1]).slice(0, 6)
        .map(([country, n]) => ({ label: country, value: n, sub: `${n.toLocaleString()} sale${n === 1 ? "" : "s"}` })), [salesByCountry]);

    const onStatus = useCallback((docId: string, status: string) => { applyRemote(docId, { status }); }, [applyRemote]);
    const openReview = (c: HubCampaign) => c.zenadCampaignId && setReview({ docId: c.id, zenadCampaignId: c.zenadCampaignId, name: c.name, platforms: c.platforms });
    const maxPlatforms = zenad?.planId === "free" || !zenad ? 2 : 6;
    const needsApproval = zenadCampaigns.filter((c) => c.status === "needs_approval");

    const actionFor = (c: HubCampaign) => {
        if (c.provider !== "zenad_ai") return null;
        const base = "inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-[13px] font-semibold";
        if (c.status === "needs_approval") return <button type="button" onClick={() => openReview(c)} className={cn(base, "bg-slate-900 text-white hover:bg-slate-700 dark:bg-white dark:text-slate-900")}>Review ads <ArrowRight className="h-3.5 w-3.5" /></button>;
        if (c.status === "pending_credit") return <button type="button" onClick={openBuy} className={cn(base, "bg-amber-400 text-slate-950 hover:bg-amber-300")}><Wallet className="h-3.5 w-3.5" /> Add credit</button>;
        return <button type="button" onClick={() => openReview(c)} className={cn(base, "border border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800")}>View ads</button>;
    };

    const runText = (c: HubCampaign) => (c.durationDays ? `${c.billedDays ? `Day ${Math.min(c.billedDays, c.durationDays)} of ` : ""}${c.durationDays} days` : "Until paused");

    return (
        <div className="zenad-ui space-y-6">
            {/* Header */}
            <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div>
                    <Link href="/dashboard/ads" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"><ArrowLeft className="h-3.5 w-3.5" /> Shoplinea ads</Link>
                    <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white sm:text-[28px]">Create ads with Zenad AI</h1>
                    <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Zenad AI writes and runs your ads. Track every view, visit and sale from them here.</p>
                </div>
                {connected && (
                    <div className="flex items-center gap-2">
                        <button type="button" onClick={() => sync(true)} disabled={syncing} className="flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
                            <RefreshCw className={cn("h-4 w-4", syncing && "animate-spin")} /> <span className="hidden sm:inline">Sync</span>
                        </button>
                        <button type="button" onClick={() => setCreateOpen(true)} className="flex h-10 items-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-700 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200">
                            <Plus className="h-4 w-4" /> New campaign
                        </button>
                    </div>
                )}
            </header>

            {/* Connect / connected */}
            {!connected || changingKey ? (
                <section className={cn(cardCls, "grid overflow-hidden lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]")}>
                    <div className="p-6 sm:p-8">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-[12px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200"><Sparkles className="h-3.5 w-3.5" /> Zenad AI for Shoplinea</span>
                        <h2 className="mt-4 text-2xl font-semibold leading-tight tracking-tight text-slate-900 dark:text-white sm:text-3xl">Let Zenad AI create and run ads for {storeName}</h2>
                        <p className="mt-3 max-w-lg text-[15px] leading-6 text-slate-600 dark:text-slate-300">Connect your Zenad account once. Zenad AI writes your ads, runs them on six platforms and reports every view, visit and sale back here.</p>
                        <ul className="mt-5 space-y-2.5 text-sm text-slate-700 dark:text-slate-300">
                            {[[Sparkles, "Writes hooks, scripts and captions for each platform"], [Zap, "Runs them for you, with no ad accounts to set up"], [BarChart3, "Shows spend, views, visits, sales and countries in one place"]].map(([Icon, t]: any) => (
                                <li key={t} className="flex items-center gap-2.5"><span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"><Icon className="h-3.5 w-3.5" /></span>{t}</li>
                            ))}
                        </ul>
                        <div className="mt-6 max-w-lg">
                            <label htmlFor="zenad-key" className="text-[13px] font-semibold text-slate-800 dark:text-slate-200">Zenad API key</label>
                            <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
                                <div className="relative flex-1">
                                    <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                                    <input id="zenad-key" value={keyInput} onChange={(e) => setKeyInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") connect(); }}
                                        placeholder="zk_live_…" autoComplete="off" spellCheck={false}
                                        className="h-12 w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 font-mono text-sm text-slate-900 outline-none focus:border-slate-900 focus:ring-4 focus:ring-slate-900/5 dark:border-slate-700 dark:bg-slate-900 dark:text-white" />
                                </div>
                                <button type="button" onClick={connect} disabled={connecting} className="flex h-12 items-center justify-center gap-2 rounded-xl bg-slate-900 px-6 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-60 dark:bg-white dark:text-slate-900">
                                    {connecting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />} {connecting ? "Connecting…" : "Connect"}
                                </button>
                            </div>
                            <div className="mt-3 flex flex-wrap gap-2">
                                <a href="https://zenadai.online/#/keys" target="_blank" rel="noopener noreferrer"
                                    className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-300 px-3.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
                                    <KeyRound className="h-4 w-4" /> Get my API key from Zenad <ExternalLink className="h-3.5 w-3.5" />
                                </a>
                                <a href="https://zenadai.online" target="_blank" rel="noopener noreferrer"
                                    className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-3.5 text-sm font-semibold text-white transition hover:bg-indigo-700">
                                    Create a Zenad account <ExternalLink className="h-3.5 w-3.5" />
                                </a>
                            </div>
                            <p className="mt-2 text-[12px] text-slate-500 dark:text-slate-400">Copy your Zenad API key and paste it above to connect. {changingKey && <button type="button" onClick={() => setChangingKey(false)} className="font-medium underline">Cancel</button>}</p>
                        </div>
                        <p className="mt-6 flex items-start gap-2 text-[12px] leading-5 text-slate-500 dark:text-slate-400"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> Only your API key links Shoplinea and Zenad. Shoplinea sees your key&apos;s name, ad credit and campaign results, never your Zenad email, password or payment details.</p>
                    </div>
                    <div className="relative hidden overflow-hidden bg-slate-950 p-8 lg:block">
                        <div className="absolute -right-16 -top-16 h-64 w-64 rounded-full bg-indigo-500/25 blur-3xl" />
                        <div className="absolute -bottom-20 left-10 h-64 w-64 rounded-full bg-emerald-400/15 blur-3xl" />
                        <div className="relative flex h-full flex-col justify-center gap-5">
                            <div className="grid grid-cols-3 gap-3">
                                {ZENAD_PLATFORMS.map(({ key, name, Logo }) => (
                                    <div key={key} className="flex flex-col items-center gap-2 rounded-2xl border border-white/10 bg-slate-900/80 px-2 py-4">
                                        <Logo size={30} /><span className="text-[11px] font-medium text-slate-300">{name}</span>
                                    </div>
                                ))}
                            </div>
                            <div className="rounded-2xl border border-white/10 bg-slate-900/80 p-4">
                                <div className="flex items-center gap-2 text-[12px] font-medium text-emerald-200"><CheckCircle2 className="h-4 w-4" /> Ads approved and running</div>
                                <p className="mt-1.5 text-[13px] leading-5 text-slate-300">Zenad AI is targeting buyers on the platforms you chose. Results appear on this page.</p>
                            </div>
                        </div>
                    </div>
                </section>
            ) : (
                <section className={cn(cardCls, "overflow-hidden")}>
                    <div className="grid gap-0 lg:grid-cols-[minmax(0,1fr)_300px]">
                        <div className="p-5 sm:p-6">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[12px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/15 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/20">
                                    <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" /><span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" /></span>
                                    Connected
                                </span>
                                {zenad && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[12px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">Zenad {zenad.planName} plan</span>}
                            </div>
                            <h2 className="mt-3 text-xl font-semibold tracking-tight text-slate-900 dark:text-white">Zenad AI is connected to {storeName}</h2>
                            <p className="mt-1.5 max-w-2xl text-sm leading-6 text-slate-600 dark:text-slate-300">
                                Zenad AI is now creating and running ads for your store on {platformNames(ZENAD_PLATFORMS.map((p) => p.key))}. Views, visits, sales and countries from your store sync to Zenad automatically.
                            </p>
                            <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-slate-500 dark:text-slate-400">
                                <span className="flex items-center gap-1.5"><KeyRound className="h-3.5 w-3.5" /> {zenad?.keyName || userData?.zenadAccount?.keyName || "API key"} <span className="font-mono text-[12px]">{zenad?.keyPreview || userData?.zenadAccount?.keyPreview || ""}</span></span>
                                <span className="flex items-center gap-1.5"><RefreshCw className={cn("h-3.5 w-3.5", syncing && "animate-spin")} /> {syncing ? "Syncing…" : syncedAt ? `Synced ${syncedAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "Not synced yet"}</span>
                                <button type="button" onClick={() => setChangingKey(true)} className="font-medium text-slate-600 underline-offset-2 hover:text-slate-900 hover:underline dark:text-slate-300 dark:hover:text-white">Change key</button>
                                <button type="button" onClick={disconnect} className="flex items-center gap-1 font-medium text-rose-600 underline-offset-2 hover:underline dark:text-rose-400"><Unplug className="h-3.5 w-3.5" /> Disconnect</button>
                            </div>
                            {syncError && <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-[13px] text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">{syncError}</p>}
                        </div>
                        <div className="border-t border-slate-200 bg-slate-50/80 p-5 dark:border-slate-800 dark:bg-slate-900 sm:p-6 lg:border-l lg:border-t-0">
                            <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">Ad credit on Zenad</p>
                            <p className="mt-1 text-3xl font-semibold tracking-tight text-slate-900 dark:text-white">{zenad ? usd(zenad.creditCents) : "…"}</p>
                            <p className="mt-1 text-[12px] text-slate-500 dark:text-slate-400">{zenad && zenad.creditCents > 0 ? "Live ads spend their daily budget from this credit through the day." : "You need ad credit before Zenad AI can start."}</p>
                            {/* Solid colours that read well in both themes (the dashboard repaints some light-theme classes). */}
                            <button type="button" onClick={openBuy} className={cn("mt-4 flex h-10 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold transition-colors",
                                zenad && zenad.creditCents > 0
                                    ? "bg-indigo-600 text-white hover:bg-indigo-700 dark:bg-indigo-500 dark:text-white dark:hover:bg-indigo-400 dark:hover:text-slate-900"
                                    : "bg-amber-400 text-slate-900 hover:bg-amber-300 dark:hover:text-slate-900")}>
                                <Wallet className="h-4 w-4" /> {zenad && zenad.creditCents > 0 ? "Add credit" : "Buy ad credit"} <ExternalLink className="h-3.5 w-3.5 opacity-70" />
                            </button>
                            <button type="button" onClick={() => setTransferOpen(true)}
                                className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:text-white dark:hover:bg-slate-200 dark:hover:text-slate-900">
                                <ArrowLeftRight className="h-4 w-4" /> Move from Shoplinea balance
                            </button>
                            <p className="mt-2 text-center text-[12px] text-slate-500 dark:text-slate-400">Shoplinea ad balance: ${shoplineaBalance.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                        </div>
                    </div>
                    {needsApproval.length > 0 && (
                        <button type="button" onClick={() => openReview(needsApproval[0])} className="flex w-full items-center justify-between gap-3 border-t border-violet-200 bg-violet-50 px-5 py-3 text-left text-sm text-violet-900 hover:bg-violet-100 dark:border-violet-500/20 dark:bg-violet-500/10 dark:text-violet-100 sm:px-6">
                            <span><span className="font-semibold">Zenad AI wrote new ads.</span> {needsApproval.length === 1 ? `"${needsApproval[0].name}" is` : `${needsApproval.length} campaigns are`} waiting for your approval.</span>
                            <span className="flex shrink-0 items-center gap-1 font-semibold">Review <ArrowRight className="h-4 w-4" /></span>
                        </button>
                    )}
                </section>
            )}

            <PracticePanel variant="ads" />

            {/* Analytics */}
            <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-7">
                <Kpi icon={Wallet} label="Ad spend" value={`$${totals.spend.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`} hint="From your Zenad ad credit" accent="bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200" />
                <Kpi icon={Eye} label="Views" value={compact(totals.views)} hint={`${totals.views.toLocaleString()} total`} accent="bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-300" />
                <Kpi icon={MousePointerClick} label="Visits" value={compact(totals.visits)} hint={totals.views ? `${((totals.visits / totals.views) * 100).toFixed(1)}% of views` : "Store visits"} accent="bg-sky-50 text-sky-600 dark:bg-sky-500/10 dark:text-sky-300" />
                <Kpi icon={ShoppingBag} label="Sales" value={compact(totals.sales)} hint={`${totals.sales.toLocaleString()} orders`} accent="bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300" />
                <Kpi icon={BarChart3} label="Cost per sale" value={totals.costPerSale === null ? "—" : usd(totals.costPerSale * 100)} hint={totals.costPerSale === null ? "Shows after spend and sales" : "Ad spend divided by sales"} accent="bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300" />
                <Kpi icon={TrendingUp} label="Conversion" value={`${totals.conversion.toFixed(2)}%`} hint="Sales per visit" accent="bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-300" />
                <Kpi icon={Globe} label="Countries" value={String(totals.countries)} hint={`${totals.live} live campaign${totals.live === 1 ? "" : "s"}`} accent="bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300" />
            </section>

            <section className="grid gap-4 lg:grid-cols-2">
                <div className={cn(cardCls, "p-5 sm:p-6")}>
                    <div className="mb-5 flex items-center justify-between">
                        <div><h3 className="text-[15px] font-semibold text-slate-900 dark:text-white">Traffic by campaign</h3><p className="text-[13px] text-slate-500 dark:text-slate-400">Views, visits and sales from each campaign</p></div>
                        <BarChart3 className="h-4 w-4 text-slate-400" />
                    </div>
                    <Bars rows={byCampaign} empty="Traffic shows here once your ads run." />
                </div>
                <div className={cn(cardCls, "p-5 sm:p-6")}>
                    <div className="mb-5 flex items-center justify-between">
                        <div><h3 className="text-[15px] font-semibold text-slate-900 dark:text-white">Sales by country</h3><p className="text-[13px] text-slate-500 dark:text-slate-400">Where your buyers are</p></div>
                        <MapPin className="h-4 w-4 text-slate-400" />
                    </div>
                    <Bars rows={byCountry} empty="Countries show here after your first sales." />
                </div>
            </section>

            {/* Campaigns */}
            <section className={cn(cardCls, "overflow-hidden")}>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800 sm:px-6">
                    <div>
                        <h3 className="text-[15px] font-semibold text-slate-900 dark:text-white">Campaigns</h3>
                        <p className="text-[13px] text-slate-500 dark:text-slate-400">{campaigns.length} campaign{campaigns.length === 1 ? "" : "s"}{totals.live ? ` · ${totals.live} live` : ""}</p>
                    </div>
                    <Link href="/dashboard/ads" className="text-[13px] font-medium text-slate-500 underline-offset-2 hover:text-slate-900 hover:underline dark:text-slate-400 dark:hover:text-white">Shoplinea campaigns are on the Shoplinea ads page</Link>
                </div>

                {campaigns.length === 0 ? (
                    <div className="flex flex-col items-center px-6 py-16 text-center">
                        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"><Megaphone className="h-5 w-5" /></span>
                        <h4 className="mt-4 text-base font-semibold text-slate-900 dark:text-white">No campaigns yet</h4>
                        <p className="mt-1 max-w-sm text-sm text-slate-500 dark:text-slate-400">{connected ? "Create your first campaign. Zenad AI writes the ads and you approve them before anything runs." : "Connect Zenad AI above to create your first campaign."}</p>
                        {connected && <button type="button" onClick={() => setCreateOpen(true)} className="mt-5 flex h-10 items-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-700 dark:bg-white dark:text-slate-900"><Plus className="h-4 w-4" /> New campaign</button>}
                    </div>
                ) : (
                    <>
                        <div className="hidden overflow-x-auto lg:block">
                            <table className="w-full text-left text-sm">
                                <thead>
                                    <tr className="border-b border-slate-200 text-[12px] font-medium uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:text-slate-400">
                                        <th className="px-6 py-3 font-medium">Campaign</th><th className="px-3 py-3 font-medium">Status</th><th className="px-3 py-3 font-medium">Budget</th>
                                        <th className="px-3 py-3 text-right font-medium">Spend</th><th className="px-3 py-3 text-right font-medium">Views</th><th className="px-3 py-3 text-right font-medium">Visits</th><th className="px-3 py-3 text-right font-medium">Sales</th><th className="px-6 py-3" />
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                    {campaigns.map((c) => (
                                        <tr key={c.id} className="align-middle hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                                            <td className="px-6 py-4">
                                                <div className="flex items-center gap-3">
                                                    <PlatformStack keys={c.platforms} />
                                                    <div className="min-w-0">
                                                        <p className="max-w-[260px] truncate font-semibold text-slate-900 dark:text-white">{c.name}</p>
                                                        <p className="text-[12px] text-slate-500 dark:text-slate-400">{c.provider === "zenad_ai" ? "Zenad AI" : "Shoplinea"}{c.countries.length ? ` · ${c.countries.slice(0, 2).join(", ")}${c.countries.length > 2 ? ` +${c.countries.length - 2}` : ""}` : ""}</p>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="px-3 py-4"><StatusBadge status={c.status} /></td>
                                            <td className="px-3 py-4"><p className="font-medium text-slate-900 dark:text-white">${(c.dailyBudget || 0).toLocaleString()}/day</p><p className="text-[12px] text-slate-500 dark:text-slate-400">{runText(c)}</p></td>
                                            <td className="px-3 py-4 text-right font-medium text-slate-900 dark:text-white">${(c.spendUsd || 0).toFixed(2)}</td>
                                            <td className="px-3 py-4 text-right text-slate-700 dark:text-slate-300">{c.views.toLocaleString()}</td>
                                            <td className="px-3 py-4 text-right text-slate-700 dark:text-slate-300">{c.visits.toLocaleString()}</td>
                                            <td className="px-3 py-4 text-right font-semibold text-emerald-700 dark:text-emerald-300">{c.sales.toLocaleString()}</td>
                                            <td className="px-6 py-4 text-right">{actionFor(c)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        <ul className="divide-y divide-slate-100 lg:hidden dark:divide-slate-800">
                            {campaigns.map((c) => (
                                <li key={c.id} className="space-y-3 p-4 sm:px-6">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="flex min-w-0 items-center gap-3">
                                            <PlatformStack keys={c.platforms} size={20} />
                                            <div className="min-w-0">
                                                <p className="truncate font-semibold text-slate-900 dark:text-white">{c.name}</p>
                                                <p className="text-[12px] text-slate-500 dark:text-slate-400">${(c.dailyBudget || 0).toLocaleString()}/day · {runText(c)}</p>
                                            </div>
                                        </div>
                                        <StatusBadge status={c.status} />
                                    </div>
                                    <dl className="grid grid-cols-4 gap-2 rounded-xl bg-slate-50 p-3 text-center dark:bg-slate-900">
                                        {[["Spend", `$${(c.spendUsd || 0).toFixed(0)}`], ["Views", compact(c.views)], ["Visits", compact(c.visits)], ["Sales", compact(c.sales)]].map(([k, v]) => (
                                            <div key={k}><dt className="text-[11px] text-slate-500">{k}</dt><dd className="text-sm font-semibold text-slate-900 dark:text-white">{v}</dd></div>
                                        ))}
                                    </dl>
                                    {actionFor(c) && <div className="[&>button]:w-full [&>button]:justify-center">{actionFor(c)}</div>}
                                </li>
                            ))}
                        </ul>
                    </>
                )}
            </section>

            {connected && (
                <>
                    <ZenadCreateSheet open={createOpen} onClose={() => setCreateOpen(false)} uid={uid} userData={userData} apiKey={apiKey}
                        creditCents={zenad?.creditCents || 0} buyCreditUrl={zenad?.buyCreditUrl || ""} maxPlatforms={maxPlatforms} planName={zenad?.planName || "Free"}
                        onCreated={(r) => {
                            setCreateOpen(false);
                            if (r.status === "review") setReview({ docId: r.docId, zenadCampaignId: r.zenadCampaignId, name: r.name, platforms: r.platforms });
                            sync(true);
                        }} />
                    <ZenadTransferSheet open={transferOpen} onClose={() => setTransferOpen(false)} uid={uid} apiKey={apiKey}
                        shoplineaBalance={shoplineaBalance} zenadCreditCents={zenad?.creditCents || 0} onDone={() => sync(true)} />
                    <ZenadReviewSheet target={review} apiKey={apiKey} store={userData?.storeName || "Your store"} url={storeUrl}
                        onClose={() => { setReview(null); sync(true); }} onStatus={onStatus} />
                </>
            )}
        </div>
    );
}

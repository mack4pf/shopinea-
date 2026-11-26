"use client";
/* eslint-disable @typescript-eslint/no-explicit-any -- JSON from the Zenad API is checked field by field below */

// Preview the ads Zenad AI wrote for a campaign and approve all of them or one by one.
// Approved ads then go to the Zenad team for a final check; the seller is emailed when they run.
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCheck, Loader2, Send, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Sheet, platformMeta, platformNames, zenadPost } from "./zenad-shared";
import { ZenadAd, ZenadAdPreview } from "./ZenadAdPreview";

export type ReviewTarget = { docId: string; zenadCampaignId: string; name: string; platforms: string[] };

export default function ZenadReviewSheet({ target, apiKey, store, url, onClose, onStatus }: {
    target: ReviewTarget | null; apiKey: string; store: string; url: string;
    onClose: () => void; onStatus: (docId: string, zenadStatus: string, extra?: Record<string, unknown>) => void;
}) {
    const [ads, setAds] = useState<ZenadAd[]>([]);
    const [status, setStatus] = useState("");
    const [note, setNote] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const [busy, setBusy] = useState<string | null>(null);
    const [filter, setFilter] = useState("all");

    const load = useCallback(async () => {
        if (!target) return;
        setLoading(true);
        try {
            const data = await zenadPost<{ campaign: any; ads: ZenadAd[] }>("/api/zenad/review", { apiKey, campaignId: target.zenadCampaignId, action: "get" });
            setAds(data.ads || []);
            setStatus(data.campaign?.status || "");
            setNote(data.campaign?.reviewNote || null);
            if (data.campaign?.status) onStatus(target.docId, data.campaign.status);
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Could not load the ads.");
        } finally {
            setLoading(false);
        }
    }, [target, apiKey, onStatus]);

    useEffect(() => { setAds([]); setStatus(""); setFilter("all"); if (target) load(); }, [target, load]);

    const canDecide = status === "review";
    const approved = ads.filter((a) => a.status === "approved").length;
    const ready = ads.filter((a) => a.status !== "flagged").length;
    const platforms = useMemo(() => [...new Set(ads.map((a) => a.platform))], [ads]);
    const shown = filter === "all" ? ads : ads.filter((a) => a.platform === filter);

    const decide = async (ad: ZenadAd, decision: "approve" | "reject") => {
        if (!target) return;
        setBusy(ad.id);
        try {
            const data = await zenadPost<{ ad: ZenadAd }>("/api/zenad/review", { apiKey, campaignId: target.zenadCampaignId, action: decision, adId: ad.id });
            setAds((list) => list.map((a) => (a.id === ad.id ? { ...a, status: data.ad.status } : a)));
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Could not save your choice.");
        } finally {
            setBusy(null);
        }
    };

    const send = async (mode: "approve_all" | "submit") => {
        if (!target) return;
        setBusy(mode);
        try {
            const data = await zenadPost<{ status: string; approved: number }>("/api/zenad/review", { apiKey, campaignId: target.zenadCampaignId, action: mode });
            onStatus(target.docId, data.status, { approvedAds: data.approved });
            toast.success(`${data.approved} ad${data.approved === 1 ? "" : "s"} sent to Zenad AI for a final check. You will get an email as soon as they are running.`);
            onClose();
        } catch (e) {
            const err = e as Error & { upgrade?: boolean };
            toast.error(err.message);
        } finally {
            setBusy(null);
        }
    };

    const footer = canDecide ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-slate-600 dark:text-slate-300"><span className="font-semibold text-slate-900 dark:text-white">{approved}</span> of {ready} ads approved</p>
            <div className="flex flex-col gap-2 sm:flex-row">
                <button type="button" disabled={!!busy || !approved} onClick={() => send("submit")}
                    className="flex h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800">
                    {busy === "submit" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send {approved || ""} approved
                </button>
                <button type="button" disabled={!!busy || !ready} onClick={() => send("approve_all")}
                    className="flex h-11 items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200">
                    {busy === "approve_all" ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCheck className="h-4 w-4" />} Approve all and send
                </button>
            </div>
        </div>
    ) : null;

    return (
        <Sheet open={!!target} onClose={onClose} wide title={target ? `Ads for ${target.name}` : "Ads"}
            subtitle={target ? `Written by Zenad AI for ${platformNames(target.platforms)}` : undefined} footer={footer}>
            {loading && !ads.length ? (
                <div className="flex h-64 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>
            ) : (
                <div className="space-y-5">
                    {status === "admin_review" && (
                        <div className="flex gap-3 rounded-2xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900 dark:border-sky-500/20 dark:bg-sky-500/10 dark:text-sky-100">
                            <ShieldCheck className="h-5 w-5 shrink-0" />
                            <p><span className="font-semibold">With Zenad AI for a final check.</span> You approved these ads. We email you as soon as they are running.</p>
                        </div>
                    )}
                    {canDecide && (
                        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                            Approve the ads you like or skip the ones you don&apos;t, then send them. You can also approve all of them at once. Nothing runs until Zenad AI has done a final check.
                        </div>
                    )}
                    {note && canDecide && (
                        <div className="flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-100">
                            <AlertTriangle className="h-5 w-5 shrink-0" />
                            <p><span className="font-semibold">Changes requested:</span> {note}</p>
                        </div>
                    )}
                    {platforms.length > 1 && (
                        <div className="flex flex-wrap gap-2">
                            {["all", ...platforms].map((p) => {
                                const meta = platformMeta(p);
                                const n = p === "all" ? ads.length : ads.filter((a) => a.platform === p).length;
                                return (
                                    <button key={p} type="button" onClick={() => setFilter(p)}
                                        className={cn("flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-medium",
                                            filter === p ? "border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300")}>
                                        {meta && <meta.Logo size={14} />}{p === "all" ? "All" : meta?.name || p}<span className="opacity-60">{n}</span>
                                    </button>
                                );
                            })}
                        </div>
                    )}
                    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                        {shown.map((ad) => (
                            <ZenadAdPreview key={ad.id} ad={ad} store={store} url={url} canDecide={canDecide} busy={busy === ad.id} onDecide={(d) => decide(ad, d)} />
                        ))}
                    </div>
                    {!loading && !ads.length && <p className="py-16 text-center text-sm text-slate-500">Zenad AI starts writing the ads once you have ad credit.</p>}
                </div>
            )}
        </Sheet>
    );
}

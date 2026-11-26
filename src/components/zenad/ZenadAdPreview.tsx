"use client";

// Realistic previews of the ads Zenad AI wrote, shaped like each platform shows them.
import { Bookmark, Check, Globe, Heart, MessageCircle, MoreHorizontal, Music2, Play, Send, ThumbsDown, ThumbsUp, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { platformMeta } from "./zenad-shared";

export type ZenadAd = {
    id: string;
    platform: string;
    hook: string;
    script?: string;
    captions?: string[];
    cta?: string;
    storyboard?: { scene: number; visual: string; voiceover: string }[];
    status: "pending" | "approved" | "rejected" | "flagged";
    flagNote?: string | null;
    imageUrl?: string | null; // preview image drawn by Grok in Zenad AI
};

const host = (url: string) => { try { return new URL(url).host.replace(/^www\./, ""); } catch { return url; } };

function Avatar({ name }: { name: string }) {
    return (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-slate-800 to-slate-600 text-sm font-bold text-white">
            {(name.trim()[0] || "S").toUpperCase()}
        </span>
    );
}

function FeedPost({ ad, store, url }: { ad: ZenadAd; store: string; url: string }) {
    const caption = ad.captions?.[0] || ad.script?.split(". ")[0] || "";
    return (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2.5 px-3.5 py-3">
                <Avatar name={store} />
                <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold text-slate-900 dark:text-white">{store}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Sponsored · <Globe className="inline h-3 w-3" /></p>
                </div>
                <MoreHorizontal className="h-4 w-4 text-slate-400" />
            </div>
            <p className="px-3.5 pb-3 text-[13px] leading-5 text-slate-800 dark:text-slate-200">{caption}</p>
            <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-900 p-6">
                {/* eslint-disable-next-line @next/next/no-img-element -- image served by Zenad AI */}
                {ad.imageUrl ? <img src={ad.imageUrl} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" /> : <p className="text-center text-xl font-bold leading-snug tracking-tight text-white drop-shadow-sm sm:text-2xl">{ad.hook}</p>}
                <span className="absolute bottom-2 right-2 rounded-md bg-slate-950/50 px-1.5 py-0.5 text-[10px] font-medium text-white/80">{ad.imageUrl ? "AI image preview" : "Video · AI storyboard"}</span>
            </div>
            <div className="flex items-center justify-between gap-3 bg-slate-50 px-3.5 py-2.5 dark:bg-slate-800/60">
                <div className="min-w-0">
                    <p className="truncate text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">{host(url)}</p>
                    <p className="truncate text-[13px] font-semibold text-slate-900 dark:text-white">{ad.hook}</p>
                </div>
                <span className="shrink-0 rounded-lg bg-slate-200 px-3 py-1.5 text-[12px] font-semibold text-slate-900 dark:bg-slate-700 dark:text-white">{ad.cta || "Shop now"}</span>
            </div>
            <div className="flex items-center gap-4 px-3.5 py-2.5 text-slate-500 dark:text-slate-400">
                <Heart className="h-[18px] w-[18px]" /><MessageCircle className="h-[18px] w-[18px]" /><Send className="h-[18px] w-[18px]" /><Bookmark className="ml-auto h-[18px] w-[18px]" />
            </div>
        </div>
    );
}

function VerticalVideo({ ad, store }: { ad: ZenadAd; store: string }) {
    const isTikTok = ad.platform === "tiktok";
    return (
        <div className="relative mx-auto aspect-[9/16] w-full max-w-[260px] overflow-hidden rounded-[1.6rem] bg-gradient-to-b from-slate-800 via-slate-900 to-black shadow-lg ring-1 ring-black/10">
            {/* eslint-disable-next-line @next/next/no-img-element -- image served by Zenad AI */}
            {ad.imageUrl && <><img src={ad.imageUrl} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" /><div className="absolute inset-0 bg-gradient-to-b from-black/30 via-transparent to-black/70" /></>}
            <div className="absolute inset-x-0 top-0 flex items-center justify-center gap-4 pt-3 text-[12px] font-semibold text-white/60">
                {isTikTok ? (<><span>Following</span><span className="text-white">For You</span></>) : (<span className="text-white">Shorts</span>)}
            </div>
            <div className="absolute inset-0 flex items-center justify-center px-5">
                <p className="text-center text-[19px] font-extrabold leading-tight text-white [text-shadow:0_2px_10px_rgba(0,0,0,.5)]">{ad.hook}</p>
            </div>
            <Play className="absolute left-1/2 top-[64%] h-9 w-9 -translate-x-1/2 fill-white/25 text-white/50" />
            <div className="absolute bottom-0 left-0 right-12 space-y-1.5 p-3 text-white">
                <p className="text-[13px] font-semibold">@{store.toLowerCase().replace(/[^a-z0-9]+/g, "") || "store"} <span className="ml-1 rounded bg-white/20 px-1 py-px text-[10px] font-medium">Sponsored</span></p>
                <p className="line-clamp-2 text-[12px] leading-4 text-white/90">{ad.captions?.[0] || ad.script}</p>
                <span className="inline-block rounded-md bg-rose-500 px-3 py-1.5 text-[12px] font-bold">{ad.cta || "Shop now"}</span>
                {isTikTok && <p className="flex items-center gap-1 text-[11px] text-white/70"><Music2 className="h-3 w-3" /> Original sound</p>}
            </div>
            <div className="absolute bottom-20 right-2.5 flex flex-col items-center gap-4 text-white">
                <Heart className="h-6 w-6" /><MessageCircle className="h-6 w-6" /><Send className="h-6 w-6" />
            </div>
        </div>
    );
}

function SearchResult({ ad, store, url }: { ad: ZenadAd; store: string; url: string }) {
    return (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2.5">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-100 text-[11px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">{(store[0] || "S").toUpperCase()}</span>
                <div className="min-w-0 leading-tight">
                    <p className="text-[13px] text-slate-900 dark:text-white">{store}</p>
                    <p className="truncate text-[12px] text-slate-500 dark:text-slate-400">{url}</p>
                </div>
            </div>
            <p className="mt-1.5 text-[11px] font-bold text-slate-900 dark:text-white">Sponsored</p>
            <p className="mt-1 text-[18px] leading-snug text-[#1a0dab] dark:text-[#8ab4f8]">{ad.hook}</p>
            <p className="mt-1 text-[13px] leading-5 text-slate-600 dark:text-slate-300">{ad.captions?.join(" · ") || ad.script}</p>
        </div>
    );
}

export function ZenadAdPreview({ ad, store, url, onDecide, busy, canDecide }: {
    ad: ZenadAd; store: string; url: string; onDecide?: (decision: "approve" | "reject") => void; busy?: boolean; canDecide?: boolean;
}) {
    const meta = platformMeta(ad.platform);
    const vertical = ["tiktok", "youtube", "snapchat"].includes(ad.platform);
    const approved = ad.status === "approved";
    const rejected = ad.status === "rejected";
    return (
        <article className={cn(
            "flex flex-col gap-3 rounded-3xl border bg-slate-50/70 p-3 transition-colors dark:bg-slate-900/40",
            approved ? "border-emerald-300 ring-4 ring-emerald-100 dark:border-emerald-500/40 dark:ring-emerald-500/10" : rejected ? "border-slate-200 opacity-60 dark:border-slate-800" : "border-slate-200 dark:border-slate-800",
        )}>
            <div className="flex items-center justify-between px-1">
                <span className="flex items-center gap-2 text-[13px] font-semibold text-slate-800 dark:text-slate-100">{meta && <meta.Logo size={18} />}{meta?.name || ad.platform}</span>
                {approved && <span className="flex items-center gap-1 text-[12px] font-semibold text-emerald-700 dark:text-emerald-300"><Check className="h-3.5 w-3.5" /> Approved</span>}
                {rejected && <span className="text-[12px] font-medium text-slate-500">Not used</span>}
                {ad.status === "flagged" && <span className="text-[12px] font-medium text-amber-700 dark:text-amber-300">Needs edits</span>}
            </div>
            {ad.platform === "google" ? <SearchResult ad={ad} store={store} url={url} /> : vertical ? <VerticalVideo ad={ad} store={store} /> : <FeedPost ad={ad} store={store} url={url} />}
            {ad.script && (
                <details className="group rounded-2xl bg-white px-3.5 py-2.5 text-[13px] dark:bg-slate-900">
                    <summary className="cursor-pointer list-none font-medium text-slate-700 marker:hidden dark:text-slate-200">Script and storyboard <span className="text-slate-400 group-open:hidden">· show</span></summary>
                    <p className="mt-2 leading-5 text-slate-600 dark:text-slate-300">{ad.script}</p>
                    {!!ad.storyboard?.length && (
                        <ol className="mt-2 space-y-1.5">
                            {ad.storyboard.map((s) => (
                                <li key={s.scene} className="flex gap-2 text-[12px] leading-4 text-slate-600 dark:text-slate-300">
                                    <span className="mt-px flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[10px] font-bold text-slate-700 dark:bg-slate-700 dark:text-slate-200">{s.scene}</span>
                                    <span>{s.visual} <em className="text-slate-500">&ldquo;{s.voiceover}&rdquo;</em></span>
                                </li>
                            ))}
                        </ol>
                    )}
                </details>
            )}
            {ad.status === "flagged" && ad.flagNote && <p className="rounded-xl bg-amber-50 px-3 py-2 text-[12px] text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">{ad.flagNote}</p>}
            {canDecide && ad.status !== "flagged" && onDecide && (
                <div className="grid grid-cols-2 gap-2">
                    <button type="button" disabled={busy || approved} onClick={() => onDecide("approve")}
                        className={cn("flex h-10 items-center justify-center gap-1.5 rounded-xl text-[13px] font-semibold transition-colors disabled:cursor-default",
                            approved ? "bg-emerald-600 text-white" : "bg-slate-900 text-white hover:bg-slate-700 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200")}>
                        <ThumbsUp className="h-4 w-4" /> {approved ? "Approved" : "Approve"}
                    </button>
                    <button type="button" disabled={busy || rejected} onClick={() => onDecide("reject")}
                        className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white text-[13px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
                        {rejected ? <X className="h-4 w-4" /> : <ThumbsDown className="h-4 w-4" />} {rejected ? "Skipped" : "Skip"}
                    </button>
                </div>
            )}
        </article>
    );
}

"use client";
/* eslint-disable @typescript-eslint/no-explicit-any -- JSON from the Zenad API is checked field by field below */

// Shared pieces for the Zenad AI ads area on Shoplinea.
// Shoplinea talks to Zenad only through the seller's Zenad API key (sent to our own /api/zenad/* routes).

import { useEffect } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { FacebookLogo, GoogleLogo, InstagramLogo, SnapchatLogo, TikTokLogo, YouTubeLogo } from "@/components/shared/BrandLogos";

export const ZENAD_PLATFORMS = [
    { key: "facebook", name: "Facebook", Logo: FacebookLogo },
    { key: "instagram", name: "Instagram", Logo: InstagramLogo },
    { key: "tiktok", name: "TikTok", Logo: TikTokLogo },
    { key: "youtube", name: "YouTube", Logo: YouTubeLogo },
    { key: "google", name: "Google", Logo: GoogleLogo },
    { key: "snapchat", name: "Snapchat", Logo: SnapchatLogo },
] as const;

export const platformMeta = (key: string) => ZENAD_PLATFORMS.find((p) => p.key === key);
export const platformNames = (keys: string[] = []) => keys.map((k) => platformMeta(k)?.name || k).join(", ");

export const usd = (cents: number) =>
    `$${(Math.max(0, cents || 0) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const compact = (n: number) =>
    Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(Math.max(0, n || 0));

// Zenad status -> status saved on the Shoplinea campaign.
export const zenadToShoplineaStatus = (status: string) =>
    ({
        live: "active",
        awaiting_credit: "pending_credit",
        review: "needs_approval",
        approved: "needs_approval",
        ready_to_launch: "needs_approval",
        admin_review: "final_review",
        paused: "paused",
        completed: "completed",
    } as Record<string, string>)[status] || "needs_approval";

export const STATUS_META: Record<string, { label: string; tone: string; dot: string }> = {
    active: { label: "Live", tone: "bg-emerald-50 text-emerald-700 ring-emerald-600/15 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/20", dot: "bg-emerald-500" },
    needs_approval: { label: "Approve your ads", tone: "bg-violet-50 text-violet-700 ring-violet-600/15 dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-400/20", dot: "bg-violet-500" },
    final_review: { label: "Final review", tone: "bg-sky-50 text-sky-700 ring-sky-600/15 dark:bg-sky-500/10 dark:text-sky-300 dark:ring-sky-400/20", dot: "bg-sky-500" },
    pending_credit: { label: "Waiting for ad credit", tone: "bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/20", dot: "bg-amber-500" },
    paused: { label: "Paused", tone: "bg-slate-100 text-slate-700 ring-slate-500/15 dark:bg-slate-500/10 dark:text-slate-300 dark:ring-slate-400/20", dot: "bg-slate-400" },
    completed: { label: "Completed", tone: "bg-slate-100 text-slate-700 ring-slate-500/15 dark:bg-slate-500/10 dark:text-slate-300 dark:ring-slate-400/20", dot: "bg-slate-400" },
    review: { label: "In review", tone: "bg-sky-50 text-sky-700 ring-sky-600/15 dark:bg-sky-500/10 dark:text-sky-300 dark:ring-sky-400/20", dot: "bg-sky-500" },
    reviewing: { label: "In review", tone: "bg-sky-50 text-sky-700 ring-sky-600/15 dark:bg-sky-500/10 dark:text-sky-300 dark:ring-sky-400/20", dot: "bg-sky-500" },
};

export function StatusBadge({ status }: { status: string }) {
    const known = STATUS_META[status];
    const meta = known || { label: status ? status.replace(/_/g, " ") : "Draft", tone: STATUS_META.paused.tone, dot: "bg-slate-400" };
    return (
        <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset", !known && "capitalize", meta.tone)}>
            <span className={cn("h-1.5 w-1.5 rounded-full", meta.dot, status === "active" && "animate-pulse")} />
            {meta.label}
        </span>
    );
}

export function PlatformStack({ keys, size = 22 }: { keys: string[]; size?: number }) {
    return (
        <div className="flex -space-x-1.5">
            {keys.map((k) => {
                const meta = platformMeta(k);
                if (!meta) return null;
                return (
                    <span key={k} title={meta.name} className="flex items-center justify-center rounded-full bg-white p-0.5 ring-2 ring-white dark:bg-slate-900 dark:ring-slate-900">
                        <meta.Logo size={size} />
                    </span>
                );
            })}
        </div>
    );
}

// Right-hand panel on desktop, bottom sheet on phones.
export function Sheet({ open, onClose, title, subtitle, children, footer, wide }: {
    open: boolean; onClose: () => void; title: string; subtitle?: string; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean;
}) {
    useEffect(() => {
        if (!open) return;
        const prev = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
        window.addEventListener("keydown", onKey);
        return () => { document.body.style.overflow = prev; window.removeEventListener("keydown", onKey); };
    }, [open, onClose]);
    if (!open) return null;
    return (
        <div className="fixed inset-0 z-[100] flex justify-end" role="dialog" aria-modal="true" aria-label={title}>
            <div className="absolute inset-0 bg-slate-950/40 backdrop-blur-[2px] animate-in fade-in duration-200" onClick={onClose} />
            <div className={cn(
                "zenad-ui relative mt-auto flex max-h-[94vh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl dark:bg-slate-950 sm:mt-0 sm:h-full sm:max-h-none sm:rounded-none sm:rounded-l-3xl",
                "animate-in slide-in-from-bottom sm:slide-in-from-right duration-300",
                wide ? "sm:max-w-5xl" : "sm:max-w-2xl",
            )}>
                <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-slate-800 sm:px-7 sm:py-5">
                    <div className="min-w-0">
                        <h2 className="truncate text-lg font-semibold tracking-tight text-slate-900 dark:text-white">{title}</h2>
                        {subtitle && <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>}
                    </div>
                    <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white">
                        <X className="h-5 w-5" />
                    </button>
                </div>
                <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-7 sm:py-6">{children}</div>
                {footer && <div className="border-t border-slate-200 bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-950 sm:px-7">{footer}</div>}
            </div>
        </div>
    );
}

export async function zenadPost<T = any>(path: string, body: Record<string, unknown>): Promise<T> {
    const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        const err = new Error(data?.error || "Zenad could not complete this request.") as Error & { status?: number; upgrade?: boolean };
        err.status = res.status;
        err.upgrade = !!data?.upgrade;
        throw err;
    }
    return data as T;
}

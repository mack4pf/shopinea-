"use client";
/* eslint-disable @typescript-eslint/no-explicit-any -- Firestore records and Zenad JSON are checked field by field */

// Move Shoplinea ad balance into the seller's Zenad ad credit.
// 1. The amount comes off the Shoplinea ad balance and is recorded in `zenadTransfers`.
// 2. Zenad receives it as a pending transfer; the Zenad team checks and approves it.
// 3. If Zenad rejects it (or it could not be sent), the amount goes back to the Shoplinea balance.
import { useEffect, useState } from "react";
import { addDoc, collection, doc, getDocs, increment, query, serverTimestamp, updateDoc, where } from "firebase/firestore";
import { ArrowRight, CheckCircle2, Clock, Loader2, Undo2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { db } from "@/lib/firebase/config";
import { cn } from "@/lib/utils";
import { Sheet, usd, zenadPost } from "./zenad-shared";

type Transfer = { id: string; amountUsd: number; status: string; zenadStatus?: string; createdAt?: any; reason?: string | null };

const money = (n: number) => `$${(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

async function loadTransfers(uid: string): Promise<Transfer[]> {
    const snap = await getDocs(query(collection(db, "zenadTransfers"), where("sellerId", "==", uid)));
    return snap.docs.map((d: any): Transfer => ({ id: d.id, ...(d.data() as any) }))
        .sort((a: Transfer, b: Transfer) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
}

// Bring transfer statuses up to date from Zenad. Rejected transfers are returned to the Shoplinea balance once.
export async function reconcileTransfers(uid: string, apiKey: string) {
    const local = (await loadTransfers(uid)).filter((t) => t.status === "pending");
    if (!local.length) return;
    const res = await zenadPost<{ transfers: { partnerRef: string; status: string; reason?: string | null }[] }>("/api/zenad/transfer", { apiKey, action: "list" });
    const byRef = new Map(res.transfers.map((t) => [t.partnerRef, t]));
    for (const t of local) {
        const remote = byRef.get(t.id);
        if (!remote || remote.status === "pending") continue;
        if (remote.status === "approved") {
            await updateDoc(doc(db, "zenadTransfers", t.id), { status: "completed", zenadStatus: "approved", decidedAt: serverTimestamp() });
        } else if (remote.status === "rejected") {
            await updateDoc(doc(db, "zenadTransfers", t.id), { status: "returned", zenadStatus: "rejected", reason: remote.reason || null, decidedAt: serverTimestamp() });
            await updateDoc(doc(db, "users", uid), { adWalletBalance: increment(t.amountUsd) });
        }
    }
}

const STATUS: Record<string, { label: string; Icon: any; tone: string }> = {
    pending: { label: "Waiting for Zenad AI", Icon: Clock, tone: "text-amber-700 dark:text-amber-300" },
    sending: { label: "Sending", Icon: Clock, tone: "text-slate-500" },
    completed: { label: "Added to Zenad", Icon: CheckCircle2, tone: "text-emerald-700 dark:text-emerald-300" },
    returned: { label: "Returned to Shoplinea", Icon: Undo2, tone: "text-slate-600 dark:text-slate-300" },
    failed: { label: "Not sent, returned", Icon: XCircle, tone: "text-rose-700 dark:text-rose-300" },
};

export default function ZenadTransferSheet({ open, onClose, uid, apiKey, shoplineaBalance, zenadCreditCents, onDone }: {
    open: boolean; onClose: () => void; uid: string | null; apiKey: string; shoplineaBalance: number; zenadCreditCents: number; onDone: () => void;
}) {
    const [amount, setAmount] = useState("");
    const [busy, setBusy] = useState(false);
    const [history, setHistory] = useState<Transfer[]>([]);

    useEffect(() => {
        if (!open || !uid) return;
        reconcileTransfers(uid, apiKey).catch(() => {}).finally(() => loadTransfers(uid).then(setHistory).catch(() => {}));
    }, [open, uid, apiKey]);

    const value = Math.round((Number(amount) || 0) * 100) / 100;
    const valid = value >= 1 && value <= shoplineaBalance;

    const send = async () => {
        if (!uid || !valid) return;
        setBusy(true);
        let ref: string | null = null;
        try {
            // Record it and take it off the Shoplinea ad balance first.
            const created = await addDoc(collection(db, "zenadTransfers"), { sellerId: uid, amountUsd: value, status: "sending", createdAt: serverTimestamp() });
            ref = created.id;
            await updateDoc(doc(db, "users", uid), { adWalletBalance: increment(-value) });
            const res = await zenadPost<{ transfer: { id: string } }>("/api/zenad/transfer", { apiKey, action: "send", amountUsd: value, partnerRef: ref });
            await updateDoc(doc(db, "zenadTransfers", ref), { status: "pending", zenadTransferId: res.transfer.id });
            toast.success(`${money(value)} sent to Zenad. It is added to your Zenad ad credit as soon as Zenad AI confirms it.`);
            setAmount("");
            onDone();
            setHistory(await loadTransfers(uid));
        } catch (e) {
            if (ref) {
                // Could not reach Zenad: give the amount back.
                await updateDoc(doc(db, "users", uid), { adWalletBalance: increment(value) }).catch(() => {});
                await updateDoc(doc(db, "zenadTransfers", ref), { status: "failed" }).catch(() => {});
            }
            toast.error(e instanceof Error ? e.message : "Could not move the credit.");
        } finally {
            setBusy(false);
        }
    };

    return (
        <Sheet open={open} onClose={onClose} title="Move ad credit to Zenad" subtitle="Use your Shoplinea ad balance for Zenad AI campaigns.">
            <div className="space-y-5">
                <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
                        <p className="text-[13px] text-slate-500 dark:text-slate-400">Shoplinea ad balance</p>
                        <p className="mt-1 text-xl font-semibold text-slate-900 dark:text-white">{money(shoplineaBalance)}</p>
                    </div>
                    <div className="rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
                        <p className="text-[13px] text-slate-500 dark:text-slate-400">Zenad ad credit</p>
                        <p className="mt-1 text-xl font-semibold text-slate-900 dark:text-white">{usd(zenadCreditCents)}</p>
                    </div>
                </div>

                <div>
                    <label htmlFor="zenad-move" className="text-[13px] font-semibold text-slate-800 dark:text-slate-200">Amount to move (USD)</label>
                    <div className="mt-1.5 flex items-center rounded-xl border border-slate-300 bg-white focus-within:border-slate-900 dark:border-slate-700 dark:bg-slate-900">
                        <span className="pl-3 text-sm text-slate-500">$</span>
                        <input id="zenad-move" type="number" min={1} step="0.01" max={shoplineaBalance} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00"
                            className="h-12 w-full border-0 bg-transparent px-2 text-base font-semibold text-slate-900 outline-none dark:text-white" />
                        <button type="button" onClick={() => setAmount(String(Math.floor(shoplineaBalance * 100) / 100))} className="mr-2 rounded-lg px-2.5 py-1 text-[12px] font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">Max</button>
                    </div>
                    {value > shoplineaBalance && <p className="mt-1.5 text-[13px] text-rose-600 dark:text-rose-300">That is more than your Shoplinea ad balance.</p>}
                </div>

                <ol className="space-y-2 rounded-2xl bg-slate-50 p-4 text-[13px] text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                    <li className="flex gap-2"><b className="text-slate-900 dark:text-white">1.</b> The amount comes off your Shoplinea ad balance now.</li>
                    <li className="flex gap-2"><b className="text-slate-900 dark:text-white">2.</b> Zenad AI confirms it, usually within a few hours.</li>
                    <li className="flex gap-2"><b className="text-slate-900 dark:text-white">3.</b> It is added to your Zenad ad credit and you get an email. If it can&apos;t be confirmed, it comes back to your Shoplinea balance.</li>
                </ol>

                <button type="button" onClick={send} disabled={!valid || busy}
                    className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200">
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />} {busy ? "Moving…" : valid ? `Move ${money(value)} to Zenad` : "Move to Zenad"}
                </button>

                {history.length > 0 && (
                    <div>
                        <h3 className="mb-2 text-[13px] font-semibold text-slate-800 dark:text-slate-200">Recent transfers</h3>
                        <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                            {history.slice(0, 8).map((t) => {
                                const meta = STATUS[t.status] || STATUS.pending;
                                return (
                                    <li key={t.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                                        <div>
                                            <p className="font-semibold text-slate-900 dark:text-white">{money(t.amountUsd)}</p>
                                            <p className="text-[12px] text-slate-500 dark:text-slate-400">{t.createdAt?.seconds ? new Date(t.createdAt.seconds * 1000).toLocaleString() : "Just now"}{t.reason ? ` · ${t.reason}` : ""}</p>
                                        </div>
                                        <span className={cn("flex items-center gap-1.5 text-[12px] font-semibold", meta.tone)}><meta.Icon className="h-3.5 w-3.5" />{meta.label}</span>
                                    </li>
                                );
                            })}
                        </ul>
                    </div>
                )}
            </div>
        </Sheet>
    );
}

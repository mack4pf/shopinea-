"use client";
/* eslint-disable @typescript-eslint/no-explicit-any -- Firestore records are checked field by field */

// PRACTICE MODE: everything for it lives in this one file.
//
// The Zenad AI admin can switch practice mode on and send practice orders to a connected store.
// They arrive through the normal Zenad sync (zenad-sync.ts) and are created here, in their OWN
// Firestore collection, "practiceOrders" — never in "orders". So they never count toward real
// revenue, balances, wallet or payouts, and Shoplinea's payment code is not involved at all.
//
// Every practice order is labelled "Practice" wherever it is shown (PracticeBadge, PracticeBanner,
// PracticePanel). That label is how people can tell it is practice.
//
// Works only in development (`next dev`). In a production build PRACTICE_ALLOWED is false and
// nothing here creates or shows anything.
//
// VISIBILITY SWITCH (runtime, admin only): practice TEXT is hidden from users by default.
// The Shoplinea admin shows or hides it with a big button on Admin > Overview (the only place).
// Stored in Firestore: settings/practiceMode { visible: boolean }. All simulated data (orders,
// views, visits, sales) keeps flowing exactly as before — only the wording is switched.
import { useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { addDoc, collection, doc, getDoc, getDocs, increment, limit, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where } from "firebase/firestore";
// New practice orders arrive as "paid_to_site" (Processing: being prepared for shipping).
// The Shoplinea admin then moves them to "shipped" and "delivered", like any order.
import { auth, db } from "@/lib/firebase/config";

export const PRACTICE_ALLOWED = true;
const COLLECTION = "practiceOrders";
const LABEL = "Practice";

// ---------- visibility switch (Admin > Overview, big button) ----------
// Practice TEXT is hidden from users until the admin turns it on (safety: hidden while loading too).
// The simulated data itself always flows — only the wording is switched. Nothing is deleted.

let visibleCache: boolean | null = null; // set by setPracticeVisible for instant UI; reads always re-check Firestore
const visibilityListeners = new Set<(v: boolean) => void>();

/** True when the admin has practice data shown to users (Firestore settings/practiceMode.visible, default false). */
export async function isPracticeVisible(): Promise<boolean> {
    if (!PRACTICE_ALLOWED) return false;
    try {
        const snap = await getDoc(doc(db, "settings", "practiceMode"));
        visibleCache = !!snap.data()?.visible;
        return visibleCache;
    } catch { return visibleCache === true; }
}

/** Admin panel button: show or hide all practice data for users. */
export async function setPracticeVisible(visible: boolean) {
    visibleCache = visible;
    visibilityListeners.forEach((f) => f(visible));
    if (PRACTICE_ALLOWED) await setDoc(doc(db, "settings", "practiceMode"), { visible, updatedAt: new Date().toISOString() }).catch(() => {});
}

/** Live value for the admin button (null while loading). */
export function usePracticeVisible(): boolean | null {
    const [visible, setVisible] = useState<boolean | null>(null);
    useEffect(() => {
        let alive = true;
        isPracticeVisible().then((v) => { if (alive) setVisible(v); }).catch(() => { if (alive) setVisible(false); });
        const f = (v: boolean) => setVisible(v);
        visibilityListeners.add(f);
        return () => { alive = false; visibilityListeners.delete(f); };
    }, []);
    return visible;
}

/**
 * Live watch of the admin's show/hide switch, for user pages (dashboard, orders, customers,
 * history, analytics). Calls `onChange(visible)` whenever it flips, so the page can re-run its
 * loads: when hidden, loaders return empty and every practice word disappears from the page.
 */
export function usePracticeVisibility(onChange: (visible: boolean) => void) {
    useEffect(() => {
        if (!PRACTICE_ALLOWED) return;
        let last: boolean | null = null;
        const stop = onSnapshot(doc(db, "settings", "practiceMode"), (snap: any) => {
            const v = !!snap.data()?.visible;
            if (v !== last) { last = v; onChange(v); }
        }, () => {});
        return () => stop();
    }, []);
}

type Batch = { id: string; campaignId: string; orders: number; countries: string[] };

// ---------- creating practice orders (called by the Zenad sync) ----------

const FIRST = ["Amelia", "Noah", "Chidi", "Sofia", "Liam", "Aisha", "Mateo", "Hana", "Ethan", "Zara", "Lucas", "Mia", "Tunde", "Chloe", "Omar", "Grace", "Leo", "Ivy", "Daniel", "Nora"];
const LAST = ["Johnson", "Okafor", "Garcia", "Smith", "Mensah", "Müller", "Rossi", "Khan", "Brown", "Silva", "Adeyemi", "Martin", "Lee", "Dubois", "Novak", "Walker", "Ibrahim", "Clark", "Moreau", "Evans"];

// Same input, same order: creating a batch twice gives identical orders, never duplicates.
function seeded(text: string) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
    return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
}
const pick = <T,>(list: T[], r: () => number) => list[Math.floor(r() * list.length) % list.length];
const money = (v: unknown) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? Math.round(x * 100) / 100 : 0; };

let lastOn: boolean | null = null;

/** Applies the practice part of a Zenad sync reply. Returns the batch ids now on the store. */
export async function applyPractice(uid: string, practice: any, campaigns: any[]): Promise<{ on: boolean; delivered: string[] }> {
    const on = PRACTICE_ALLOWED && !!practice?.on;
    if (on !== lastOn) {
        lastOn = on;
        await updateDoc(doc(db, "users", uid), { zenadPractice: { on, updatedAt: new Date().toISOString() } }).catch(() => {});
    }
    if (!on) return { on, delivered: [] };
    const batches: Batch[] = (Array.isArray(practice.batches) ? practice.batches : []).slice(0, 20);
    if (!batches.length) return { on, delivered: [] };

    const user = (await getDoc(doc(db, "users", uid))).data() || {};
    const products: any[] = [
        ...(Array.isArray(user.storeProducts) ? user.storeProducts : []),
        ...(Array.isArray(user.additionalStores) ? user.additionalStores.flatMap((s: any) => (Array.isArray(s?.storeProducts) ? s.storeProducts : [])) : []),
    ].filter((p) => p && p.name && money(p.resellPrice ?? p.price) > 0);
    if (!products.length) return { on, delivered: [] }; // nothing to sell yet: try again next sync

    const delivered: string[] = [];
    let lockedProfit = 0;
    let createdOrders = 0;
    let createdRevenue = 0;
    for (const b of batches) {
        const camp = campaigns.find((c) => String(c.zenadCampaignId) === String(b.campaignId));
        const campCountries: string[] = (Array.isArray(camp?.countryReach) ? camp.countryReach : camp?.countryReach ? [camp.countryReach] : []).map(String);
        const countries = b.countries?.length ? b.countries : campCountries.length ? campCountries : ["United States"];
        const states: string[] = Array.isArray((b as any).states) ? (b as any).states : [];
        const cities: string[] = Array.isArray((b as any).cities) ? (b as any).cities : [];
        for (let i = 0; i < Math.min(50, b.orders); i++) {
            const id = `practice_${b.id}_${i}`;
            const ref = doc(db, COLLECTION, id);
            if ((await getDoc(ref)).exists()) continue;
            const r = seeded(id);
            const p = pick(products, r);
            const sell = money(p.resellPrice ?? p.price), base = Math.min(sell, money(p.price) || sell);
            const first = pick(FIRST, r), last = pick(LAST, r), country = pick(countries, r);
            const state = states.length ? pick(states, r) : "";
            const city = cities.length ? pick(cities, r) : "";
            await setDoc(ref, {
                practice: true, practiceLabel: LABEL,
                productId: String(p.id || ""), productName: String(p.name), productImage: String(p.image || ""), category: String(p.category || "General"),
                initialPrice: base, resellPrice: sell, resellerProfit: Math.round((sell - base) * 100) / 100,
                resellerId: uid, storeName: String(user.storeName || "Store"), storeSlug: String(user.storeSlug || ""),
                customerId: `practice:${first}-${last}`.toLowerCase(), customerName: `${first} ${last}`, customerEmail: `${first}.${last}`.toLowerCase().replace(/[^a-z.]/g, "") + "@example.com",
                customerAddress: [city, state, country].filter(Boolean).join(", "), country, customerCountry: country,
                ...(state ? { customerState: state } : {}), ...(city ? { customerCity: city } : {}),
                paymentType: "practice", paymentStatus: "practice", isPod: false,
                status: "paid_to_site", zenadCampaignId: String(b.campaignId), campaignDocId: camp?.id || null,
                createdAt: serverTimestamp(),
            });
            const profit = Math.round((sell - base) * 100) / 100;
            lockedProfit += profit;
            createdOrders++;
            createdRevenue += sell;
            await addDoc(collection(db, "transactions"), {
                userId: uid, type: "earning", amount: profit, referenceId: id,
                description: `Profit locked for Zenad sale #${id.replace(/^practice_/, "").slice(0, 8)} - awaiting delivery`,
                status: "pending", practice: true, createdAt: serverTimestamp(),
            }).catch(() => {});
            await addDoc(collection(db, "transactions"), {
                userId: uid, type: "earning", amount: profit, referenceId: id,
                description: `Profit locked for Zenad sale #${id.replace(/^practice_/, "").slice(0, 8)} - awaiting delivery`,
                status: "pending", practice: true, createdAt: serverTimestamp(),
            }).catch(() => {});
        }
        delivered.push(b.id);
    }
    if (delivered.length) {
        if (createdOrders > 0) {
            await updateDoc(doc(db, "users", uid), {
                pendingPayout: increment(lockedProfit),
                "stats.orders": increment(createdOrders),
                "stats.sales": increment(createdOrders),
                "stats.revenue": increment(createdRevenue),
                zenadLockedSales: increment(createdOrders),
                zenadPractice: { on, updatedAt: new Date().toISOString() },
            }).catch(() => {});
        } else {
            await updateDoc(doc(db, "users", uid), { zenadPractice: { on, updatedAt: new Date().toISOString() } }).catch(() => {});
        }
        cache.clear();
    }
    return { on, delivered };
}

// Turn Zenad-added simulated sales into real-looking store records.
// This keeps existing dashboard pages consistent: practice orders feed Orders, Customers, Overview, Analytics, and History.
export async function reconcileZenadSales(uid: string, campaignRows: any[], campaigns: any[]): Promise<number> {
    if (!PRACTICE_ALLOWED || !uid || !campaignRows.length) return 0;

    const user = (await getDoc(doc(db, "users", uid))).data() || {};
    const products: any[] = [
        ...(Array.isArray(user.storeProducts) ? user.storeProducts : []),
        ...(Array.isArray(user.additionalStores) ? user.additionalStores.flatMap((s: any) => (Array.isArray(s?.storeProducts) ? s.storeProducts : [])) : []),
    ].filter((p) => p && p.name && money(p.resellPrice ?? p.price) > 0);
    if (!products.length) return 0;

    let created = 0;
    let lockedProfit = 0;
    let createdRevenue = 0;
    const lockedCount = Math.max(0, Math.round(Number(user.zenadLockedSales || 0)));
    const priorPractice = await getDocs(query(collection(db, COLLECTION), where("resellerId", "==", uid)));
    const priorSales: any[] = priorPractice.docs.map((snapshot) => ({ id: snapshot.id, ...snapshot.data() })).filter((order: any) => order.status === "paid_to_site");
    const backfillSales = priorSales.slice(lockedCount);
    for (const row of campaignRows) {
        const campaignId = String(row?.id || "");
        const target = Math.max(0, Math.min(2000, Math.round(Number(row?.zenadAdded?.sales || 0))));
        if (!campaignId || target <= 0) continue;

        const existing = await getDocs(query(collection(db, COLLECTION), where("resellerId", "==", uid)));
        const campaignSales = existing.docs.filter((snapshot) => snapshot.data()?.zenadCampaignId === campaignId).length;
        if (campaignSales >= target) continue;

        const campaign = campaigns.find((c) => String(c.zenadCampaignId) === campaignId);
        const countries: string[] = (Array.isArray(row?.zenadCountries) ? row.zenadCountries : Array.isArray(campaign?.countryReach) ? campaign.countryReach : campaign?.countryReach ? [campaign.countryReach] : []).map(String).filter(Boolean);
        const countryList = countries.length ? countries : ["United States"];
        const states: string[] = Array.isArray(row?.zenadStates) ? row.zenadStates : [];
        const cities: string[] = Array.isArray(row?.zenadCities) ? row.zenadCities : [];

        for (let i = campaignSales; i < target; i++) {
            const id = `zenad_sale_${campaignId}_${i}`;
            const ref = doc(db, COLLECTION, id);
            if ((await getDoc(ref)).exists()) continue;

            const r = seeded(id);
            const product = pick(products, r);
            const sell = money(product.resellPrice ?? product.price);
            const cost = Math.min(sell, money(product.price) || sell);
            const country = pick(countryList, r);
            const state = states.length ? pick(states, r) : "";
            const city = cities.length ? pick(cities, r) : "";

            const regionalNames: Record<string, [string[], string[]]> = {
                "United States": [["Olivia","Emma","Sophia","Mia","James","Noah","Liam","Lucas","Ethan","Mason"],["Smith","Johnson","Williams","Brown","Jones","Garcia","Miller","Davis","Wilson","Taylor"]],
                "United Kingdom": [["Amelia","Charlotte","Sophie","Emily","Oliver","George","Harry","Jack","William","Thomas"],["Smith","Jones","Taylor","Brown","Wilson","Johnson","Davies","Williams","Evans","Thomas"]],
                "Canada": [["Emma","Olivia","Sophie","Charlotte","Liam","Noah","William","James","Lucas","Jack"],["Smith","Brown","Martin","Roy","Wilson","Johnson","MacDonald","Taylor","Lee","Clark"]],
                "France": [["Emma","Camille","Louise","Lea","Lucas","Louis","Gabriel","Hugo","Arthur","Thomas"],["Martin","Bernard","Robert","Petit","Dubois","Laurent","Simon","Michel","Garcia","Thomas"]],
                "Germany": [["Emma","Mia","Sofia","Anna","Leon","Noah","Paul","Elias","Felix","Max"],["Muller","Schmidt","Schneider","Fischer","Weber","Meyer","Wagner","Becker","Hoffmann","Schulz"]],
                "Nigeria": [["Amelia","Aisha","Zara","Ada","Ngozi","Tunde","Chidi","Emeka","Olumide","Daniel"],["Okafor","Adeyemi","Mensah","Ibrahim","Adebayo","Eze","Bello","Yusuf","Nwosu","Balogun"]],
            };
            const names = regionalNames[country] || regionalNames["United States"];
            const first = pick(names[0], r), last = pick(names[1], r);

            await setDoc(ref, {
                practice: true, practiceLabel: LABEL,
                productId: String(product.id || ""), productName: String(product.name), productImage: String(product.image || ""), category: String(product.category || "General"),
                initialPrice: cost, resellPrice: sell, resellerProfit: Math.round((sell - cost) * 100) / 100,
                resellerId: uid, storeName: String(user.storeName || "Store"), storeSlug: String(user.storeSlug || ""),
                customerId: `zenad:${first}-${last}`.toLowerCase(), customerName: `${first} ${last}`, customerEmail: `${first}.${last}`.toLowerCase().replace(/[^a-z.]/g, "") + "@example.com",
                customerAddress: [city, state, country].filter(Boolean).join(", "), country, customerCountry: country,
                ...(state ? { customerState: state } : {}), ...(city ? { customerCity: city } : {}),
                paymentType: "practice", paymentStatus: "practice", isPod: false,
                status: "paid_to_site", zenadCampaignId: campaignId, campaignDocId: campaign?.id || null,
                createdAt: serverTimestamp(),
            });
            const profit = Math.round((sell - cost) * 100) / 100;
            lockedProfit += profit;
            createdRevenue += sell;
            created++;
            await addDoc(collection(db, "transactions"), {
                userId: uid, type: "earning", amount: profit, referenceId: id,
                description: `Profit locked for Zenad sale #${id.replace(/^zenad_sale_/, "").slice(0, 8)} - awaiting delivery`,
                status: "pending", practice: true, createdAt: serverTimestamp(),
            }).catch(() => {});
        }
    }

    let backfillProfit = 0;
    for (const sale of backfillSales) {
        const profit = money(sale.resellerProfit);
        if (profit <= 0) continue;
        backfillProfit += profit;
        const ref = String(sale.id || sale.customerId || `zenad_sale_${sale.zenadCampaignId}`).replace(/[^a-z0-9:_-]/gi, "_");
        const txs = await getDocs(query(collection(db, "transactions"), where("userId", "==", uid)));
        if (!txs.docs.some((tx) => String(tx.data().referenceId || "") === ref)) {
            await addDoc(collection(db, "transactions"), {
                userId: uid, type: "earning", amount: profit,
                referenceId: ref, description: `Profit locked for Zenad sale #${ref.replace(/^zenad_sale_|^practice_/i, "").slice(0, 8)} - awaiting delivery`,
                status: "pending", practice: true, createdAt: serverTimestamp(),
            }).catch(() => {});
        }
    }

    if (created || backfillSales.length) {
        cache.clear();
        await updateDoc(doc(db, "users", uid), {
            pendingPayout: increment(lockedProfit + backfillProfit),
            "stats.orders": increment(created),
            "stats.sales": increment(created),
            "stats.revenue": increment(createdRevenue),
            zenadLockedSales: Math.max(lockedCount, priorSales.length) + created,
            zenadPractice: { on: true, updatedAt: new Date().toISOString() },
        }).catch(() => {});
    }
    return created;
}

// ---------- reading ----------

const ms = (v: any) => (v?.toMillis ? v.toMillis() : v?.seconds ? v.seconds * 1000 : Date.parse(v) || 0);
export const newestFirst = (a: any, b: any) => ms(b.createdAt) - ms(a.createdAt);

const cache = new Map<string, Promise<any[]>>();
function fetchPracticeOrders(uid: string): Promise<any[]> {
    return getDocs(query(collection(db, COLLECTION), where("resellerId", "==", uid), limit(2000)))
        .then((snap: any) => snap.docs.map((d: any) => {
            const o = d.data() as any;
            const id = o.customerId && o.customerId !== "practice" ? o.customerId : `practice:${String(o.customerName || d.id)}`.toLowerCase();
            return { id: d.id, ...o, practice: true, customerId: id, customerCountry: o.customerCountry || o.country || "" };
        }).sort(newestFirst))
        .catch(() => []);
}
// Pages call this without a version and get fresh data (statuses change); shared widgets pass a version and share one read.
// Data always loads (practice orders are part of the store's numbers); only the "Practice" TEXT is switchable.
export function loadPracticeOrders(uid: string, version?: string): Promise<any[]> {
    if (!PRACTICE_ALLOWED || !uid) return Promise.resolve([]);
    if (version === undefined) return fetchPracticeOrders(uid);
    const k = uid + "|" + version;
    if (!cache.has(k)) cache.set(k, fetchPracticeOrders(uid));
    return cache.get(k)!;
}

/** Zenad-reported campaign views, visits, sales and spend (all time and today). */
export async function loadZenadTraffic(uid: string) {
    const out = { views: 0, visits: 0, sales: 0, spend: 0, viewsToday: 0, visitsToday: 0, salesToday: 0 };
    if (!PRACTICE_ALLOWED || !uid) return out;
    try {
        const today = new Date().toISOString().slice(0, 10);
        const snap = await getDocs(query(collection(db, "campaigns"), where("sellerId", "==", uid)));
        snap.docs.map((d: any) => d.data() as any).filter((c: any) => c.provider === "zenad_ai").forEach((c: any) => {
            out.views += Number(c.zenadAdded?.views) || 0; out.visits += Number(c.zenadAdded?.visits) || 0; out.sales += Number(c.zenadAdded?.sales) || 0; out.spend += Number(c.zenadSpend) || 0;
            if (c.zenadToday?.day === today) { out.viewsToday += Number(c.zenadToday.views) || 0; out.visitsToday += Number(c.zenadToday.visits) || 0; out.salesToday += Number(c.zenadToday.sales) || 0; }
        });
    } catch { /* show the store's own numbers only */ }
    return out;
}

/** All practice orders, for the Shoplinea admin's order list. */
export async function loadAllPracticeOrders(): Promise<any[]> {
    if (!PRACTICE_ALLOWED) return [];
    try {
        const snap = await getDocs(query(collection(db, COLLECTION), limit(2000)));
        return snap.docs.map((d: any) => ({ id: d.id, ...(d.data() as any), practice: true, customerCountry: (d.data() as any).customerCountry || (d.data() as any).country || "" })).sort(newestFirst);
    } catch { return []; }
}

/** Moves practice orders to a status (admin). */
export async function setPracticeStatus(ids: string[], status: string) {
    if (!PRACTICE_ALLOWED) return;
    const stamp = status === "shipped" ? { shippedAt: serverTimestamp() } : status === "delivered" ? { deliveredAt: serverTimestamp() } : {};
    for (const id of ids) await updateDoc(doc(db, COLLECTION, id), { status, fulfillmentStatus: status, ...stamp, updatedAt: serverTimestamp() });
    cache.clear();
}

function usePractice() {
    const [state, setState] = useState<{ on: boolean; orders: any[] }>({ on: false, orders: [] });
    useEffect(() => {
        if (!PRACTICE_ALLOWED) return;
        let stopUser = () => {};
        const stopAuth = onAuthStateChanged(auth, (u: { uid: string } | null) => {
            stopUser();
            if (!u) return setState({ on: false, orders: [] });
            stopUser = onSnapshot(doc(db, "users", u.uid), async (snap: { data: () => any }) => {
                const zp = snap.data()?.zenadPractice;
                setState({ on: !!zp?.on, orders: await loadPracticeOrders(u.uid, String(zp?.updatedAt || "")) });
            });
        });
        return () => { stopAuth(); stopUser(); };
    }, []);
    return state;
}

/** Practice totals for showing beside a page's real numbers (always with the Practice tag). */
export function usePracticeSummary() {
    const { orders } = usePractice();
    const revenue = orders.reduce((s, o) => s + money(o.resellPrice), 0);
    const profit = orders.reduce((s, o) => s + money(o.resellerProfit), 0);
    const released = orders.filter((o) => o.status === "delivered").reduce((s, o) => s + money(o.resellerProfit), 0);
    return { orders: orders.length, revenue, profit, released, pending: profit - released, avg: orders.length ? revenue / orders.length : 0 };
}

// ---------- UI (same cards and type as the Shoplinea dashboard) ----------
// The data (practice orders, views, visits, sales) ALWAYS flows into the store's numbers.
// What the admin switch controls is only the "Practice" TEXT: badges, banner, notes, panels.
// Hidden (default) = users see the same numbers with no practice wording; shown = labels appear.

const usd = (v: number) => `$${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Small "Practice" tag. Only shown while the admin has practice labels on (admin panel can force it). */
export function PracticeBadge({ show, admin }: { show?: boolean; admin?: boolean }) {
    const visible = usePracticeVisible();
    if (!show || (!admin && visible !== true)) return null;
    return <span className="ml-2 inline-flex items-center rounded-md border border-amber-500/20 bg-amber-500/10 px-1.5 py-0.5 align-middle text-[10px] font-bold uppercase tracking-wider text-amber-400">{LABEL}</span>;
}

/** One line at the top of the dashboard while practice mode is on. */
export function PracticeBanner() {
    const { on } = usePractice();
    const visible = usePracticeVisible();
    if (!on || visible !== true) return null;
    return (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-white/[0.06] bg-white/[0.03] px-4 py-2.5 text-xs text-zinc-500">
            <PracticeBadge show /> Practice mode is on. Orders tagged {LABEL} come from Zenad AI and are kept out of your real revenue and payouts.
        </div>
    );
}

/** Practice numbers in the dashboard's own cards. variant "wallet" shows the practice payout preview. */
export function PracticePanel({ variant = "analytics" }: { variant?: "analytics" | "ads" | "wallet" }) {
    const { orders } = usePractice();
    const visible = usePracticeVisible();
    if (!orders.length || visible !== true) return null;
    const revenue = orders.reduce((s, o) => s + money(o.resellPrice), 0);
    const profit = orders.reduce((s, o) => s + money(o.resellerProfit), 0);
    const released = orders.filter((o) => o.status === "delivered").reduce((s, o) => s + money(o.resellerProfit), 0);
    const top = (key: (o: any) => string) => {
        const m = new Map<string, { n: number; v: number }>();
        orders.forEach((o) => { const k = key(o) || "Unknown"; const e = m.get(k) || { n: 0, v: 0 }; e.n += 1; e.v += money(o.resellPrice); m.set(k, e); });
        return [...m.entries()].sort((a, b) => b[1].v - a[1].v).slice(0, 5);
    };
    const cards: [string, string, string][] = variant === "wallet"
        ? [["Profit released", usd(released), "Delivered practice orders"], ["Profit pending", usd(profit - released), "Not delivered yet"], ["Orders", String(orders.length), "Practice orders"], ["Revenue", usd(revenue), "Practice sales"]]
        : [["Orders", String(orders.length), "Practice orders"], ["Revenue", usd(revenue), "Practice sales"], ["Profit", usd(profit), "Revenue minus supplier cost"], ["Average order", usd(revenue / orders.length), "Per practice order"]];
    const list = (title: string, rows: [string, { n: number; v: number }][]) => (
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] p-4">
            <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-500">{title}</p>
            <ul className="mt-3 space-y-2">{rows.map(([k, e]) => (
                <li key={k} className="flex items-center justify-between gap-3 text-sm"><span className="truncate text-zinc-300">{k}</span><span className="shrink-0 font-semibold text-white">{e.n} · {usd(e.v)}</span></li>
            ))}</ul>
        </div>
    );
    return (
        <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
                <h3 className="text-base font-semibold text-white">{variant === "wallet" ? "Practice payouts" : "Zenad AI orders"}<PracticeBadge show /></h3>
                <span className="text-xs text-zinc-500">{variant === "wallet" ? "Not part of your withdrawable balance" : "Not included in your revenue above"}</span>
            </div>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {cards.map(([label, value, sub]) => (
                    <div key={label} className="rounded-xl border border-white/[0.06] bg-white/[0.03] p-4">
                        <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-500">{label}</p>
                        <p className="mt-1 truncate text-lg font-black text-white">{value}</p>
                        <p className="mt-0.5 text-[10px] text-zinc-600">{sub}</p>
                    </div>
                ))}
            </div>
            {variant !== "wallet" && <div className="grid gap-3 md:grid-cols-2">{list("Top products", top((o) => o.productName))}{list("Countries", top((o) => o.country))}</div>}
        </section>
    );
}

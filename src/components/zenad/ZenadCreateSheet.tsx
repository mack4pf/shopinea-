"use client";
/* eslint-disable @typescript-eslint/no-explicit-any -- JSON from the Zenad API is checked field by field below */

// Create a campaign that Zenad AI writes and runs. Budget and run time need ad credit first.
import { useEffect, useState } from "react";
import { addDoc, collection, serverTimestamp } from "firebase/firestore";
import { Check, Clock, Coins, Globe, Link2, Loader2, Lock, MapPin, Sparkles, ShoppingCart, Wallet } from "lucide-react";
import { toast } from "sonner";
import { db } from "@/lib/firebase/config";
import { cn } from "@/lib/utils";
import CountryPicker from "./CountryPicker";
import { Sheet, ZENAD_PLATFORMS, platformMeta, usd, zenadPost, zenadToShoplineaStatus } from "./zenad-shared";

const DURATIONS: { days: number | null; label: string }[] = [
    { days: 7, label: "7 days" }, { days: 14, label: "14 days" }, { days: 30, label: "30 days" }, { days: 60, label: "60 days" }, { days: null, label: "Until I pause" },
];
const BUDGETS = [10, 20, 50, 100];
const GOALS = [
    { key: "sales", label: "Sales", hint: "Get orders" },
    { key: "traffic", label: "Traffic", hint: "More store visits" },
    { key: "awareness", label: "Awareness", hint: "Get your brand seen" },
];

function Section({ n, title, hint, children, locked }: { n: number; title: string; hint?: string; children: React.ReactNode; locked?: React.ReactNode }) {
    return (
        <section className="relative rounded-2xl border border-slate-200 p-4 dark:border-slate-800 sm:p-5">
            <div className="mb-4 flex items-start gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[12px] font-bold text-white dark:bg-white dark:text-slate-900">{n}</span>
                <div>
                    <h3 className="text-[15px] font-semibold text-slate-900 dark:text-white">{title}</h3>
                    {hint && <p className="mt-0.5 text-[13px] text-slate-500 dark:text-slate-400">{hint}</p>}
                </div>
            </div>
            {children}
            {locked}
        </section>
    );
}

const inputCls = "h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none transition focus:border-slate-900 focus:ring-4 focus:ring-slate-900/5 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:focus:border-slate-400";

export default function ZenadCreateSheet({ open, onClose, uid, userData, apiKey, creditCents, buyCreditUrl, maxPlatforms, planName, onCreated }: {
    open: boolean; onClose: () => void; uid: string | null; userData: any; apiKey: string;
    creditCents: number; buyCreditUrl: string; maxPlatforms: number; planName: string;
    onCreated: (r: { docId: string; zenadCampaignId: string; status: string; name: string; platforms: string[] }) => void;
}) {
    const storeProducts: { id?: string; name: string; price?: number; resellPrice?: number; image?: string }[] = Array.isArray(userData?.storeProducts) ? userData.storeProducts : [];
    const defaultUrl: string = userData?.storeSlug ? `https://${userData.storeSlug}.shoplinea.pro` : "";
    const [target, setTarget] = useState<"store" | "products">("store");
    const [products, setProducts] = useState<string[]>([]);
    const [storeUrl, setStoreUrl] = useState(defaultUrl);
    const [goal, setGoal] = useState("sales");
    const [platforms, setPlatforms] = useState<string[]>(["facebook", "instagram"]);
    const defaultCountry = typeof userData?.country === "string" && userData.country.trim()
        ? userData.country.trim()
        : typeof userData?.storeCountry === "string" && userData.storeCountry.trim()
            ? userData.storeCountry.trim()
            : typeof userData?.billingCountry === "string" && userData.billingCountry.trim()
                ? userData.billingCountry.trim()
                : "United States";
    const defaultState = typeof userData?.state === "string" ? userData.state.trim() : typeof userData?.storeState === "string" ? userData.storeState.trim() : typeof userData?.billingState === "string" ? userData.billingState.trim() : "";
    const defaultCity = typeof userData?.city === "string" ? userData.city.trim() : typeof userData?.storeCity === "string" ? userData.storeCity.trim() : typeof userData?.billingCity === "string" ? userData.billingCity.trim() : "";
    const [countries, setCountries] = useState<string[]>([defaultCountry]);
    useEffect(() => {
        if (open && (!countries.length || countries[0] === "United States") && defaultCountry !== "United States") {
            setCountries([defaultCountry]);
        }
    }, [open, defaultCountry]);
    const [name, setName] = useState("");
    const [brief, setBrief] = useState("");
    const [dailyBudget, setDailyBudget] = useState(20);
    const [durationDays, setDurationDays] = useState<number | null>(14);
    const [submitting, setSubmitting] = useState(false);

    useEffect(() => { if (open && !storeUrl && defaultUrl) setStoreUrl(defaultUrl); }, [open, defaultUrl, storeUrl]);

    const hasCredit = creditCents > 0;
    const budgetCents = Math.round((Number(dailyBudget) || 0) * 100);
    const coversOneDay = budgetCents > 0 && creditCents >= budgetCents;
    const totalCents = durationDays ? budgetCents * durationDays : null;
    const requiredCents = totalCents ?? budgetCents;
    const coversSelectedBudget = requiredCents > 0 && creditCents >= requiredCents;

    const togglePlatform = (key: string) => setPlatforms((list) => {
        if (list.includes(key)) return list.filter((p) => p !== key);
        if (list.length >= maxPlatforms) { toast.error(`Your Zenad ${planName} plan allows ${maxPlatforms} platforms per campaign. Upgrade in Zenad for all 6.`); return list; }
        return [...list, key];
    });
    const openBuy = () => (buyCreditUrl ? window.open(buyCreditUrl, "_blank", "noopener,noreferrer") : toast.error("Open Zenad to buy ad credit."));

    const submit = async () => {
        if (!uid) return;
        if (!hasCredit) { openBuy(); return; }
        if (durationDays && !coversSelectedBudget) {
            toast.error(`Add ${usd(requiredCents - creditCents)} more ad credit to cover the full campaign budget.`);
            openBuy();
            return;
        }
        if (target === "products" && !products.length) { toast.error("Choose at least one product."); return; }
        if (!/^https?:\/\//i.test(storeUrl.trim())) { toast.error("Add the full store link, starting with https://"); return; }
        if (!platforms.length) { toast.error("Pick at least one platform."); return; }
        if (budgetCents < 100) { toast.error("The daily budget must be at least $1."); return; }
        setSubmitting(true);
        // Products for the ads (name, price, photo): the chosen ones, or for the whole store a random mix
        // sized by the daily budget (about one product per $5 a day, 3 to 10). Zenad shows their real photos.
        const pool = target === "products" ? storeProducts.filter((p) => products.includes(p.name)) : [...storeProducts].sort(() => Math.random() - 0.5);
        const count = target === "products" ? pool.length : Math.min(10, Math.max(3, Math.round(Number(dailyBudget) / 5)));
        const items = pool.slice(0, Math.min(30, count)).map((p) => ({
            name: String(p.name).slice(0, 200),
            price: Number(p.resellPrice ?? p.price) || 0,
            image: typeof p.image === "string" && p.image.startsWith("https://") ? p.image.slice(0, 1000) : "",
        }));
        try {
            const data = await zenadPost<any>("/api/zenad/campaign", {
                apiKey,
                product: { targetType: target, products: target === "products" ? products : [], items, storeName: userData?.storeName || "Shoplinea store" },
                storeUrl: storeUrl.trim(), objective: goal, platforms, countries,
                state: defaultState, city: defaultCity,
                dailyBudget: Number(dailyBudget), durationDays,
                targetType: target, targetProducts: products,
                creativeBrief: { headline: name, primaryText: brief },
            });
            const campaignName = name.trim() || `${userData?.storeName || "Store"} · ${platforms.map((p) => platformMeta(p)?.name || p).join(", ")}`;
            const status = zenadToShoplineaStatus(data.status);
            const ref = await addDoc(collection(db, "campaigns"), {
                sellerId: uid,
                targetType: target,
                campaignName,
                productName: target === "products" ? products : "Store wide",
                platform: platforms.length === 1 ? platforms[0] : platforms.some((p) => p === "facebook" || p === "instagram") ? "meta" : platforms[0],
                platforms,
                totalBudget: totalCents ? totalCents / 100 : Number(dailyBudget),
                dailyBudget: Number(dailyBudget),
                durationDays: durationDays || null,
                targetProducts: target === "products" ? products : [],
                startDate: new Date().toISOString().slice(0, 10),
                endDate: "",
                status,
                zenadStatus: data.status || "",
                zenadSpend: 0,
                views: 0, impressions: 0, visits: 0, clicks: 0, conversions: 0, spend: 0,
                destinationUrl: storeUrl.trim(),
                adContent: { headline: name, primaryText: brief, callToAction: "Shop Now" },
                provider: "zenad_ai",
                zenadCampaignId: data.campaignId,
                countryReach: countries,
                isPostpaid: false,
                createdAt: serverTimestamp(),
            });
            onCreated({ docId: ref.id, zenadCampaignId: data.campaignId, status: data.status, name: campaignName, platforms });
            setName(""); setBrief(""); setProducts([]);
            if (data.status === "review") toast.success("Zenad AI wrote your ads. Preview and approve them.");
            else if (data.status === "awaiting_credit") toast.message("Campaign saved. Zenad AI starts when your ad credit covers the required budget.");
            else toast.success("Campaign sent to Zenad AI.");
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Could not create the campaign.");
        } finally {
            setSubmitting(false);
        }
    };

    const footer = (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-sm">
                <p className="text-slate-500 dark:text-slate-400">Ad credit on Zenad</p>
                <p className="font-semibold text-slate-900 dark:text-white">{usd(creditCents)}</p>
            </div>
            {!hasCredit ? (
                <button type="button" onClick={openBuy} className="flex h-12 items-center justify-center gap-2 rounded-xl bg-amber-400 px-6 text-sm font-bold text-slate-950 hover:bg-amber-300">
                    <Wallet className="h-4 w-4" /> Buy ad credit to continue
                </button>
            ) : durationDays && !coversSelectedBudget ? (
                <button type="button" onClick={openBuy} className="flex h-12 items-center justify-center gap-2 rounded-xl bg-amber-400 px-6 text-sm font-bold text-slate-950 hover:bg-amber-300">
                    <Wallet className="h-4 w-4" /> Add {usd(requiredCents - creditCents)} to create
                </button>
            ) : (
                <button type="button" onClick={submit} disabled={submitting}
                    className="flex h-12 items-center justify-center gap-2 rounded-xl bg-slate-900 px-6 text-sm font-bold text-white hover:bg-slate-700 disabled:opacity-60 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200">
                    {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                    {submitting ? "Zenad AI is writing your ads…" : coversOneDay ? "Create ads with Zenad AI" : "Save as pending"}
                </button>
            )}
        </div>
    );

    return (
        <Sheet open={open} onClose={onClose} title="New campaign" subtitle="Zenad AI writes your ads, you approve them, then they run on the platforms you choose." footer={footer}>
            <div className="space-y-4">
                <Section n={1} title="What to promote">
                    <div className="grid grid-cols-2 gap-3">
                        {([["store", Globe, "My whole store", "Zenad picks your best products"], ["products", ShoppingCart, "Specific products", "Choose what to advertise"]] as const).map(([key, Icon, t, d]) => (
                            <button key={key} type="button" onClick={() => setTarget(key)}
                                className={cn("rounded-xl border p-3.5 text-left transition", target === key ? "border-slate-900 bg-slate-50 ring-4 ring-slate-900/5 dark:border-white dark:bg-slate-900" : "border-slate-200 hover:border-slate-300 dark:border-slate-800")}>
                                <Icon className="h-4 w-4 text-slate-700 dark:text-slate-200" />
                                <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">{t}</p>
                                <p className="text-[12px] text-slate-500 dark:text-slate-400">{d}</p>
                            </button>
                        ))}
                    </div>
                    {target === "products" && (
                        <div className="mt-3 max-h-48 space-y-1 overflow-y-auto rounded-xl border border-slate-200 p-1.5 dark:border-slate-800">
                            {storeProducts.map((p) => {
                                const on = products.includes(p.name);
                                return (
                                    <button key={p.id || p.name} type="button" onClick={() => setProducts((l) => (on ? l.filter((x) => x !== p.name) : [...l, p.name]))}
                                        className={cn("flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm", on ? "bg-slate-100 dark:bg-slate-800" : "hover:bg-slate-50 dark:hover:bg-slate-900")}>
                                        <span className={cn("flex h-5 w-5 items-center justify-center rounded-md border", on ? "border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900" : "border-slate-300 text-transparent dark:border-slate-600")}><Check className="h-3 w-3" /></span>
                                        <span className="truncate text-slate-800 dark:text-slate-200">{p.name}</span>
                                    </button>
                                );
                            })}
                            {!storeProducts.length && <p className="px-3 py-6 text-center text-[13px] text-slate-500">Add products to your store first.</p>}
                        </div>
                    )}
                    <label className="mt-4 block">
                        <span className="mb-1.5 flex items-center gap-1.5 text-[13px] font-medium text-slate-700 dark:text-slate-300"><Link2 className="h-3.5 w-3.5" /> Where buyers go</span>
                        <input value={storeUrl} onChange={(e) => setStoreUrl(e.target.value)} placeholder="https://yourstore.shoplinea.pro" className={inputCls} />
                    </label>
                </Section>

                <Section n={2} title="Goal and platforms" hint={`Your Zenad ${planName} plan allows ${maxPlatforms >= 6 ? "all 6 platforms" : `${maxPlatforms} platforms per campaign`}.`}>
                    <div className="grid grid-cols-3 gap-2">
                        {GOALS.map((g) => (
                            <button key={g.key} type="button" onClick={() => setGoal(g.key)}
                                className={cn("rounded-xl border px-3 py-2.5 text-left", goal === g.key ? "border-slate-900 bg-slate-50 ring-4 ring-slate-900/5 dark:border-white dark:bg-slate-900" : "border-slate-200 hover:border-slate-300 dark:border-slate-800")}>
                                <p className="text-sm font-semibold text-slate-900 dark:text-white">{g.label}</p>
                                <p className="text-[12px] text-slate-500 dark:text-slate-400">{g.hint}</p>
                            </button>
                        ))}
                    </div>
                    <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-6">
                        {ZENAD_PLATFORMS.map(({ key, name: pname, Logo }) => {
                            const on = platforms.includes(key);
                            return (
                                <button key={key} type="button" onClick={() => togglePlatform(key)} aria-pressed={on}
                                    className={cn("relative flex flex-col items-center gap-1.5 rounded-xl border px-2 py-3 transition", on ? "border-slate-900 bg-slate-50 ring-4 ring-slate-900/5 dark:border-white dark:bg-slate-900" : "border-slate-200 hover:border-slate-300 dark:border-slate-800")}>
                                    {on && <span className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-slate-900 text-white dark:bg-white dark:text-slate-900"><Check className="h-2.5 w-2.5" /></span>}
                                    <Logo size={26} />
                                    <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">{pname}</span>
                                </button>
                            );
                        })}
                    </div>
                    <div className="mt-4">
                        <span className="mb-1.5 flex items-center gap-1.5 text-[13px] font-medium text-slate-700 dark:text-slate-300"><MapPin className="h-3.5 w-3.5" /> Countries</span>
                        <CountryPicker value={countries} onChange={setCountries} />
                    </div>
                </Section>

                <Section n={3} title="Tell Zenad AI about it" hint="Optional. Zenad AI writes the hooks, scripts and captions from this.">
                    <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Campaign name, e.g. Summer sale" className={inputCls} />
                    <textarea value={brief} onChange={(e) => setBrief(e.target.value)} maxLength={2000} rows={3} placeholder="What you sell, any offer, who buys it."
                        className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-900 focus:ring-4 focus:ring-slate-900/5 dark:border-slate-700 dark:bg-slate-900 dark:text-white" />
                </Section>

                <Section n={4} title="Budget and run time" hint="For a fixed duration, the full budget is charged when you create the campaign. Until-paused campaigns are charged daily."
                    locked={!hasCredit ? (
                        <div className="absolute inset-0 flex flex-col items-center justify-center rounded-2xl bg-white/90 p-5 text-center backdrop-blur-[3px] dark:bg-slate-950/90">
                            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"><Lock className="h-5 w-5" /></span>
                            <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">Buy ad credit first</p>
                            <p className="mt-1 max-w-xs text-[13px] text-slate-500 dark:text-slate-400">You need ad credit on Zenad before choosing a daily budget and how long the ads run.</p>
                            <button type="button" onClick={openBuy} className="mt-3 flex items-center gap-2 rounded-xl bg-amber-400 px-4 py-2 text-[13px] font-bold text-slate-950 hover:bg-amber-300"><Wallet className="h-4 w-4" /> Buy ad credit on Zenad</button>
                        </div>
                    ) : null}>
                    <div className="grid gap-5 sm:grid-cols-2">
                        <div>
                            <span className="mb-1.5 flex items-center gap-1.5 text-[13px] font-medium text-slate-700 dark:text-slate-300"><Coins className="h-3.5 w-3.5" /> Daily budget</span>
                            <div className="flex items-center rounded-xl border border-slate-300 bg-white focus-within:border-slate-900 dark:border-slate-700 dark:bg-slate-900">
                                <span className="pl-3 text-sm text-slate-500">$</span>
                                <input type="number" min={1} max={100000} value={dailyBudget} disabled={!hasCredit} onChange={(e) => setDailyBudget(Math.max(0, Number(e.target.value)))}
                                    className="h-11 w-full border-0 bg-transparent px-2 text-sm font-semibold text-slate-900 outline-none dark:text-white" />
                                <span className="pr-3 text-[13px] text-slate-500">per day</span>
                            </div>
                            <div className="mt-2 flex flex-wrap gap-1.5">
                                {BUDGETS.map((b) => (
                                    <button key={b} type="button" disabled={!hasCredit} onClick={() => setDailyBudget(b)}
                                        className={cn("rounded-lg border px-3 py-1 text-[13px] font-semibold", dailyBudget === b ? "border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900" : "border-slate-200 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:text-slate-300")}>${b}</button>
                                ))}
                            </div>
                        </div>
                        <div>
                            <span className="mb-1.5 flex items-center gap-1.5 text-[13px] font-medium text-slate-700 dark:text-slate-300"><Clock className="h-3.5 w-3.5" /> Run for</span>
                            <div className="flex flex-wrap gap-1.5">
                                {DURATIONS.map((d) => (
                                    <button key={d.label} type="button" disabled={!hasCredit} onClick={() => setDurationDays(d.days)}
                                        className={cn("rounded-lg border px-3 py-1.5 text-[13px] font-semibold", durationDays === d.days ? "border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900" : "border-slate-200 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:text-slate-300")}>{d.label}</button>
                                ))}
                            </div>
                            <label className="mt-2 flex items-center gap-2 text-[13px] text-slate-500">
                                Or
                                <input type="number" min={1} max={365} disabled={!hasCredit} value={durationDays ?? ""} placeholder="days"
                                    onChange={(e) => { const v = Math.round(Number(e.target.value)); setDurationDays(v >= 1 ? Math.min(365, v) : null); }}
                                    className="h-8 w-20 rounded-lg border border-slate-300 bg-white px-2 text-[13px] text-slate-900 outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white" />
                                days
                            </label>
                        </div>
                    </div>
                    <dl className="mt-4 grid grid-cols-3 divide-x divide-slate-200 rounded-xl bg-slate-50 py-3 text-center dark:divide-slate-800 dark:bg-slate-900">
                        <div><dt className="text-[11px] uppercase tracking-wide text-slate-500">Per day</dt><dd className="text-sm font-bold text-slate-900 dark:text-white">{usd(budgetCents)}</dd></div>
                        <div><dt className="text-[11px] uppercase tracking-wide text-slate-500">Runs for</dt><dd className="text-sm font-bold text-slate-900 dark:text-white">{durationDays ? `${durationDays} day${durationDays === 1 ? "" : "s"}` : "Until paused"}</dd></div>
                        <div><dt className="text-[11px] uppercase tracking-wide text-slate-500">Total</dt><dd className="text-sm font-bold text-slate-900 dark:text-white">{totalCents !== null ? usd(totalCents) : "—"}</dd></div>
                    </dl>
                    <p className={cn("mt-2 text-[13px]", coversSelectedBudget ? "text-slate-500 dark:text-slate-400" : "text-amber-700 dark:text-amber-300")}>
                        {durationDays
                            ? coversSelectedBudget
                                ? `${usd(totalCents || 0)} will be charged upfront. Unused budget is returned if you pause before the campaign ends.`
                                : `This campaign needs ${usd(totalCents || 0)} upfront; your balance is ${usd(creditCents)}.`
                            : coversOneDay
                                ? `Until-paused campaigns use ${usd(budgetCents)} per day while live.`
                                : `Add at least ${usd(budgetCents)} to start this until-paused campaign.`}
                    </p>
                </Section>
            </div>
        </Sheet>
    );
}

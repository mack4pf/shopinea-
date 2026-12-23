"use client";

import { useState, useEffect } from "react";
import { auth, db } from "@/lib/firebase/config";
import { addDoc, collection, doc, getDoc, getDocs, query, serverTimestamp, updateDoc, where } from "firebase/firestore";
import { onAuthStateChanged } from "firebase/auth";
import {
    Package, Plus, Search, ExternalLink, Copy, Megaphone, ShoppingCart,
    TrendingUp, Loader2, Eye, Palette, LayoutTemplate, Save, ImageIcon, Trash2,
    Bot, Send, Crown, Clock, Globe, Download
} from "lucide-react";
import Image from "next/image";
import { toast } from "sonner";
import { ImageUpload } from "@/components/ui/image-upload";
import { getDefaultStock, STORE_LAYOUTS, STORE_TEMPLATES, STORE_THEME_COLORS } from "@/lib/catalog";
import { Modal } from "@/components/ui/modal";
import { useCurrency } from "@/hooks/useCurrency";
import { safeNumber } from "@/lib/currency";
import { makeLegacyStoreSlug, getStoreSubdomainUrl, normalizeStoreSlug } from "@/lib/site";

const slugify = (value: unknown) => String(value || "store")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "store";

const uniqueStoreSlug = (name: string, usedSlugs: string[]) => {
    const base = slugify(name);
    let slug = base;
    let index = 2;
    while (usedSlugs.includes(slug)) {
        slug = `${base}-${index}`;
        index += 1;
    }
    return slug;
};

const hydrateLegacyStoreSlugs = (data: any, userId: string) => {
    const used = new Set<string>();
    const primarySlug = normalizeStoreSlug(data?.storeSlug) || makeLegacyStoreSlug(userId, data?.storeName || data?.businessName || data?.displayName, "store");
    used.add(primarySlug);

    let changed = String(data?.storeSlug || "") !== primarySlug;
    const additionalStores = Array.isArray(data?.additionalStores) ? data.additionalStores : [];
    const nextAdditionalStores = additionalStores.map((store: any, index: number) => {
        const rawSlug = String(store?.storeSlug || "");
        let nextSlug = normalizeStoreSlug(store?.storeSlug);
        if (!nextSlug) {
            const baseName = store?.storeName || store?.id || `store-${index + 2}`;
            nextSlug = makeLegacyStoreSlug(userId, baseName, `store-${index + 2}`);
            let suffix = 2;
            while (used.has(nextSlug)) {
                nextSlug = `${makeLegacyStoreSlug(userId, baseName, `store-${index + 2}`)}-${suffix}`;
                suffix += 1;
            }
            changed = true;
        }
        if (rawSlug !== nextSlug) changed = true;
        used.add(nextSlug);
        return { ...store, storeSlug: nextSlug };
    });

    return {
        changed,
        data: {
            ...data,
            storeSlug: primarySlug,
            additionalStores: nextAdditionalStores,
            additionalStoreSlugs: nextAdditionalStores.map((store: any) => store.storeSlug).filter(Boolean),
        },
    };
};

const getPlanStoreLimit = (userData: any) => {
    const plan = String(userData?.plan || "").toLowerCase();
    const planName = String(userData?.planName || "").toLowerCase();

    if (plan === "enterprise_5000" || planName.includes("enterprise")) return 999;
    if (plan === "venture_1200" || planName.includes("scale") || planName.includes("venture")) return 10;
    if (plan === "elite_500" || planName.includes("professional")) return 3;
    return 1;
};

const getEffectiveMaxStores = (userData: any) => {
    const storedLimit = Number(userData?.maxStores || 1);
    return Math.max(Number.isFinite(storedLimit) ? storedLimit : 1, getPlanStoreLimit(userData));
};

const hasMultiStorePlan = (userData: any) => getEffectiveMaxStores(userData) > 1;

export default function ProductsPage() {
    const [user, setUser] = useState<any>(null);
    const [userData, setUserData] = useState<any>(null);
    const [orderRows, setOrderRows] = useState<any[]>([]);
    const [zenadCampaignRows, setZenadCampaignRows] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState("");
    const [customizing, setCustomizing] = useState(false);
    const [creatingStore, setCreatingStore] = useState(false);
    const [removingProductId, setRemovingProductId] = useState<string | null>(null);
    const [customStoreModalOpen, setCustomStoreModalOpen] = useState(false);
    const [customStorePrompt, setCustomStorePrompt] = useState("");
    const [customStoreSubmitting, setCustomStoreSubmitting] = useState(false);
    const [activeStoreId, setActiveStoreId] = useState(() => {
        if (typeof window === "undefined") return "primary";
        return new URLSearchParams(window.location.search).get("storeId") || "primary";
    });
    const [newStoreName, setNewStoreName] = useState("");
    const [createStoreModalOpen, setCreateStoreModalOpen] = useState(false);
    const [customStoreMessages, setCustomStoreMessages] = useState([
        {
            role: "assistant",
            content: "Hi, I am your Shoplinea AI store builder. Tell me the design, colors, sections, products, domain ideas, and feeling you want. Once you submit, our team can review it and start the custom store build.",
        },
    ]);
    const [storeDraft, setStoreDraft] = useState({ storeName: "", storeTagline: "", themeColor: "#10b981", storeTemplate: "classic", storeLayout: "grid", storeLogo: "" });

    const getCurrencySymbol = (code: string = "USD") => {
        switch (code) {
            case "EUR": return "€";
            case "GBP": return "£";
            default: return "$";
        }
    };

    const currencySymbol = getCurrencySymbol(userData?.currency);
    const currency = useCurrency(userData);

    useEffect(() => {
        const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
            if (firebaseUser) {
                setUser(firebaseUser);
                const userDoc = await getDoc(doc(db, "users", firebaseUser.uid));
                if (userDoc.exists()) {
                    const rawData = userDoc.data();
                    const { changed, data } = hydrateLegacyStoreSlugs(rawData, firebaseUser.uid);
                    if (changed) {
                        await updateDoc(doc(db, "users", firebaseUser.uid), {
                            storeSlug: data.storeSlug,
                            additionalStores: data.additionalStores,
                            additionalStoreSlugs: data.additionalStoreSlugs,
                            updatedAt: new Date().toISOString(),
                        });
                    }
                    setUserData(data);
                    try {
                        const [ordersSnap, campaignsSnap] = await Promise.all([
                            getDocs(query(collection(db, "orders"), where("resellerId", "==", firebaseUser.uid))),
                            getDocs(query(collection(db, "campaigns"), where("sellerId", "==", firebaseUser.uid))),
                        ]);
                        setOrderRows(ordersSnap.docs.map((order) => ({ id: order.id, ...order.data() })));
                        setZenadCampaignRows(campaignsSnap.docs.map((campaign) => ({ id: campaign.id, ...campaign.data() })));
                    } catch (error) {
                        console.error("Could not load product order and Zenad conversion counts:", error);
                        toast.error("Product order counts are unavailable. Refresh to retry.");
                    }
                    setStoreDraft({
                        storeName: data.storeName || "",
                        storeTagline: data.storeTagline || "",
                        themeColor: data.themeColor || "#10b981",
                        storeTemplate: data.storeTemplate || "classic",
                        storeLayout: data.storeLayout || "grid",
                        storeLogo: data.storeLogo || "",
                    });
                }
            }
            setLoading(false);
        });
        return () => unsubscribe();
    }, []);

    const copyToClipboard = (text: string) => {
        navigator.clipboard.writeText(text);
        toast.success("Link copied to clipboard.");
    };

    const downloadProductImage = async (product: any) => {
        const imageUrl = String(product?.image || "");
        if (!imageUrl) {
            toast.error("This product has no image to download.");
            return;
        }

        try {
            const response = await fetch(imageUrl, { mode: "cors" });
            if (!response.ok) throw new Error("Could not download image.");
            const blob = await response.blob();
            const objectUrl = URL.createObjectURL(blob);
            const link = document.createElement("a");
            const extension = blob.type.split("/")[1]?.replace("jpeg", "jpg") || "jpg";
            const safeName = String(product?.name || "product").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "product";
            link.href = objectUrl;
            link.download = `${safeName}.${extension}`;
            document.body.appendChild(link);
            link.click();
            link.remove();
            URL.revokeObjectURL(objectUrl);
            toast.success("Product image downloaded.");
        } catch {
            window.open(imageUrl, "_blank", "noopener,noreferrer");
            toast.info("The image opened in a new tab so you can save it.");
        }
    };

    const saveStoreCustomization = async () => {
        if (!user?.uid) return;
        setCustomizing(true);
        try {
            const updates: any = {
                storeName: storeDraft.storeName.trim() || userData?.storeName || "My Store",
                storeTagline: storeDraft.storeTagline.trim() || "Premium sourced products, fast shipping.",
                themeColor: storeDraft.themeColor,
                storeTemplate: storeDraft.storeTemplate,
                storeLayout: storeDraft.storeLayout,
                storeLogo: storeDraft.storeLogo,
                updatedAt: new Date().toISOString(),
            };
            if (activeStoreId !== "primary") {
                const additionalStores = Array.isArray(userData?.additionalStores) ? userData.additionalStores : [];
                const usedSlugs = [
                    userData?.storeSlug,
                    ...additionalStores.filter((store: any) => store.id !== activeStoreId).map((store: any) => store.storeSlug),
                ].filter(Boolean);
                const nextStores = additionalStores.map((store: any) => {
                    if (store.id !== activeStoreId) return store;
                    const storeName = updates.storeName || store.storeName || "My Store";
                    return {
                        ...store,
                        ...updates,
                        storeName,
                        storeSlug: store.storeSlug || uniqueStoreSlug(storeName, usedSlugs),
                    };
                });
                await updateDoc(doc(db, "users", user.uid), {
                    additionalStores: nextStores,
                    additionalStoreSlugs: nextStores.map((store: any) => store.storeSlug).filter(Boolean),
                    updatedAt: new Date().toISOString(),
                });
                setUserData((prev: any) => ({ ...prev, additionalStores: nextStores, additionalStoreSlugs: nextStores.map((store: any) => store.storeSlug).filter(Boolean) }));
            } else {
                await updateDoc(doc(db, "users", user.uid), updates);
                setUserData((prev: any) => ({ ...prev, ...updates }));
            }
            toast.success("Store design saved.");
        } catch (error) {
            console.error(error);
            toast.error("Could not save store design.");
        } finally {
            setCustomizing(false);
        }
    };

    const createAdditionalStore = async () => {
        if (!user?.uid) return;
        const maxStores = getEffectiveMaxStores(userData);
        const additionalStores = Array.isArray(userData?.additionalStores) ? userData.additionalStores : [];
        if (!hasMultiStorePlan(userData) || additionalStores.length + 1 >= maxStores) {
            toast.error("Upgrade your plan to create more stores.");
            return;
        }
        const requestedName = newStoreName.trim();
        if (requestedName.length < 2) {
            toast.error("Enter a name for the new store.");
            return;
        }

        setCreatingStore(true);
        try {
            const usedSlugs = [userData?.storeSlug, ...additionalStores.map((store: any) => store.storeSlug)].filter(Boolean);
            const newStore = {
                id: `store-${Date.now()}`,
                storeName: requestedName,
                storeSlug: uniqueStoreSlug(requestedName, usedSlugs),
                storeTagline: "Premium sourced products, fast shipping.",
                themeColor: userData?.themeColor || "#10b981",
                storeTemplate: userData?.storeTemplate || "classic",
                storeLayout: userData?.storeLayout || "grid",
                storeLogo: userData?.storeLogo || "",
                storeProducts: [],
                createdAt: new Date().toISOString(),
            };
            const nextStores = [...additionalStores, newStore];
            const nextSlugs = nextStores.map((store: any) => store.storeSlug);
            await updateDoc(doc(db, "users", user.uid), {
                additionalStores: nextStores,
                additionalStoreSlugs: nextSlugs,
                maxStores,
                updatedAt: new Date().toISOString(),
            });
            setUserData((prev: any) => ({ ...prev, additionalStores: nextStores, additionalStoreSlugs: nextSlugs, maxStores }));
            setActiveStoreId(newStore.id);
            setStoreDraft({
                storeName: newStore.storeName,
                storeTagline: newStore.storeTagline,
                themeColor: newStore.themeColor,
                storeTemplate: newStore.storeTemplate,
                storeLayout: newStore.storeLayout,
                storeLogo: newStore.storeLogo,
            });
            setNewStoreName("");
            setCreateStoreModalOpen(false);
            toast.success("New store created. Add products to launch it now.");
            window.location.href = `/onboarding/reseller?storeId=${encodeURIComponent(newStore.id)}`;
        } catch (error) {
            console.error(error);
            toast.error("Could not create store.");
        } finally {
            setCreatingStore(false);
        }
    };

    const removeProduct = async (product: any, productIndex: number) => {
        if (!user?.uid) return;
        const productKey = product.id || `${product.name}-${productIndex}`;
        const confirmed = window.confirm(`Remove "${product.name || "this product"}" from your store?`);
        if (!confirmed) return;

        setRemovingProductId(productKey);
        try {
            const additionalStores = Array.isArray(userData?.additionalStores) ? userData.additionalStores : [];
            const selectedStore = activeStoreId === "primary"
                ? userData
                : additionalStores.find((store: any) => store.id === activeStoreId);
            const currentProducts = Array.isArray(selectedStore?.storeProducts) ? selectedStore.storeProducts : [];
            const nextProducts = currentProducts.filter((item: any, index: number) => {
                if (product.id) return item.id !== product.id;
                return !(index === currentProducts.findIndex((candidate: any) =>
                    candidate?.name === product.name &&
                    candidate?.price === product.price &&
                    candidate?.resellPrice === product.resellPrice
                ));
            });

            if (activeStoreId === "primary") {
                await updateDoc(doc(db, "users", user.uid), {
                    storeProducts: nextProducts,
                    updatedAt: new Date().toISOString(),
                });
                setUserData((prev: any) => ({ ...prev, storeProducts: nextProducts }));
            } else {
                const nextStores = additionalStores.map((store: any) => (
                    store.id === activeStoreId ? { ...store, storeProducts: nextProducts, updatedAt: new Date().toISOString() } : store
                ));
                await updateDoc(doc(db, "users", user.uid), {
                    additionalStores: nextStores,
                    updatedAt: new Date().toISOString(),
                });
                setUserData((prev: any) => ({ ...prev, additionalStores: nextStores }));
            }
            toast.success("Product removed from your store.");
        } catch (error) {
            console.error(error);
            toast.error("Could not remove product.");
        } finally {
            setRemovingProductId(null);
        }
    };

    const selectStore = (store: any) => {
        setActiveStoreId(store.id);
        setStoreDraft({
            storeName: store.storeName || "My Store",
            storeTagline: store.storeTagline || "Premium sourced products, fast shipping.",
            themeColor: store.themeColor || "#10b981",
            storeTemplate: store.storeTemplate || "classic",
            storeLayout: store.storeLayout || "grid",
            storeLogo: store.storeLogo || "",
        });
    };

    const hasActiveSubscription = !!userData?.plan && userData?.plan !== "free";
    const hasCustomStoreAccess = hasActiveSubscription && (userData?.aiStoreBuilderEnabled || userData?.customStoreEnabled || ["elite_500", "venture_1200", "enterprise_5000"].includes(userData?.plan));

    const openCustomStoreBuilder = () => {
        if (!hasActiveSubscription) {
            toast.error("Subscribe to a plan to use the AI custom store builder.");
            window.location.href = "/dashboard/subscription";
            return;
        }
        setCustomStoreModalOpen(true);
    };

    const submitCustomStoreRequest = async () => {
        if (!user?.uid) return;
        const prompt = customStorePrompt.trim();
        if (!prompt) {
            toast.error("Tell the AI what you want for your custom store.");
            return;
        }
        if (!hasCustomStoreAccess) {
            toast.error("Upgrade your plan to unlock custom store builds.");
            window.location.href = "/dashboard/subscription";
            return;
        }

        setCustomStoreSubmitting(true);
        setCustomStoreMessages(prev => [...prev, { role: "user", content: prompt }]);
        try {
            await addDoc(collection(db, "custom_store_requests"), {
                userId: user.uid,
                userEmail: userData?.email || user.email || null,
                userName: userData?.displayName || userData?.fullName || user.displayName || "Merchant",
                storeName: storeDraft.storeName || userData?.storeName || "My Store",
                storeSlug: userData?.storeSlug || "",
                planId: userData?.plan || "free",
                planName: userData?.planName || "Free",
                prompt,
                status: "submitted",
                estimatedCompletionWindow: "3-24 hours",
                source: "products_ai_custom_store",
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
            });
            await updateDoc(doc(db, "users", user.uid), {
                lastCustomStoreRequestStatus: "submitted",
                lastCustomStoreRequestAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
            });
            setCustomStoreMessages(prev => [...prev, {
                role: "assistant",
                content: "Perfect. Shoplinea AI has accepted your custom-store brief. The store build queue usually completes custom landing pages, domain setup notes, and store layout work within 3 to 24 hours. Our team has received your exact request and will continue the setup.",
            }]);
            setCustomStorePrompt("");
            toast.success("Custom store request sent.");
        } catch (error) {
            console.error(error);
            toast.error("Could not submit custom store request.");
        } finally {
            setCustomStoreSubmitting(false);
        }
    };

    if (loading) return (
        <div className="h-[80vh] flex items-center justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
        </div>
    );

    const additionalStores = Array.isArray(userData?.additionalStores) ? userData.additionalStores : [];
    const allStores = [
        {
            id: "primary",
            storeName: userData?.storeName || "My Store",
            storeSlug: userData?.storeSlug || "",
            storeTagline: userData?.storeTagline || "",
            themeColor: userData?.themeColor || "#10b981",
            storeTemplate: userData?.storeTemplate || "classic",
            storeLayout: userData?.storeLayout || "grid",
            storeLogo: userData?.storeLogo || "",
            storeProducts: Array.isArray(userData?.storeProducts) ? userData.storeProducts : [],
        },
        ...additionalStores,
    ];
    const activeStore = allStores.find((store: any) => store.id === activeStoreId) || allStores[0];
    const activeStoreSlug = activeStore?.storeSlug || userData?.storeSlug || makeLegacyStoreSlug(user?.uid, activeStore?.storeName || userData?.storeName, "store");
    const activeSubdomainUrl = getStoreSubdomainUrl(activeStoreSlug);
    const products = Array.isArray(activeStore?.storeProducts) ? activeStore.storeProducts : [];
    const storeHost = (() => {
        try { return new URL(activeSubdomainUrl).hostname.toLowerCase(); }
        catch { return ""; }
    })();
    const activeOrders = orderRows.filter((order) => !order.storeSlug || normalizeStoreSlug(order.storeSlug) === normalizeStoreSlug(activeStoreSlug));
    const actualOrderCounts: Record<string, number> = {};
    activeOrders.forEach((order) => {
        const productId = typeof order.productId === "string" ? order.productId : "";
        if (productId) actualOrderCounts[productId] = (actualOrderCounts[productId] || 0) + 1;
    });
    const activeZenadCampaigns = zenadCampaignRows.filter((campaign) => {
        if (campaign.provider !== "zenad_ai") return false;
        if (!campaign.destinationUrl) return activeStoreId === "primary";
        try { return !storeHost || new URL(campaign.destinationUrl).hostname.toLowerCase() === storeHost; }
        catch { return false; }
    });
    const zenadSalesCounts: Record<string, number> = {};
    activeZenadCampaigns.forEach((campaign) => {
        const sales = Math.max(0, Number(campaign.zenadAdded?.sales) || 0);
        if (!sales) return;
        const targetNames = campaign.targetType === "products"
            ? (Array.isArray(campaign.productName) ? campaign.productName : [campaign.productName])
                .filter((name: unknown): name is string => typeof name === "string")
                .map((name: string) => name.trim().toLowerCase())
            : [];
        products.forEach((product: any) => {
            const productName = String(product?.name || "").trim().toLowerCase();
            if (campaign.targetType === "products" && !targetNames.includes(productName)) return;
            if (!product?.id) return;
            zenadSalesCounts[product.id] = (zenadSalesCounts[product.id] || 0) + sales;
        });
    });
    const zenadConversionTotal = activeZenadCampaigns.reduce((sum, campaign) => sum + Math.max(0, Number(campaign.zenadAdded?.sales) || 0), 0);
    const maxStores = getEffectiveMaxStores(userData);
    const canCreateStore = hasMultiStorePlan(userData) && allStores.length < maxStores;
    const addProductsHref = activeStoreId === "primary" ? "/onboarding/reseller" : `/onboarding/reseller?storeId=${encodeURIComponent(activeStoreId)}`;
    const filteredProducts = products.filter((p: any) =>
        (p?.name || "").toString().toLowerCase().includes(searchQuery.toLowerCase())
    );

    const FREE_PLAN_LIMIT = 20;
    const isFree = !userData?.plan || userData?.plan === "free";
    const atLimit = isFree && products.length >= FREE_PLAN_LIMIT;

    const totalMargin = products.reduce((acc: number, p: any) => acc + (safeNumber(p?.resellPrice) - safeNumber(p?.price)), 0);
    const totalCost = products.reduce((acc: number, p: any) => acc + safeNumber(p?.price), 0);
    const avgMargin = products.length && totalCost > 0 ? ((totalMargin / totalCost) * 100).toFixed(0) : "0";

    const statCards = [
        { label: "Products", value: products.length },
        { label: "Out of Stock", value: products.filter((p: any) => (p.stock ?? getDefaultStock(p.id || p.name)) <= 0).length },
        { label: "Orders", value: activeOrders.length },
        { label: "Zenad ad conversions", value: zenadConversionTotal },
        { label: "Avg Margin", value: `${avgMargin}%` },
    ];

    return (
        <div className="space-y-8 animate-in fade-in duration-500 pb-20">
            {/* Header */}
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-white">Products</h1>
                    <p className="text-sm text-zinc-500 mt-1">Managing products for <span className="text-white font-semibold">{activeStore?.storeName || "My Store"}</span>.</p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                    {maxStores > 1 && (
                        <button
                            onClick={() => setCreateStoreModalOpen(true)}
                            disabled={!canCreateStore}
                            className="flex items-center gap-2 px-5 py-2.5 text-sm font-black rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 transition-colors shadow-lg shadow-emerald-500/10"
                        >
                            <Plus className="w-4 h-4" />
                            Create New Store
                        </button>
                    )}
                    <button
                        onClick={() => window.open(activeSubdomainUrl, '_blank')}
                        className="flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-white/[0.06] border border-white/[0.08] text-zinc-300 hover:bg-white/[0.1] transition-colors"
                    >
                        <ExternalLink className="w-4 h-4" />
                        View Store
                    </button>
                    <button
                        onClick={() => copyToClipboard(activeSubdomainUrl)}
                        className="flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-white/[0.06] border border-white/[0.08] text-zinc-300 hover:bg-white/[0.1] transition-colors"
                    >
                        <Copy className="w-4 h-4" />
                        Copy My Store Website Link
                    </button>
                    <button
                        onClick={() => {
                            if (atLimit) {
                                window.location.href = '/dashboard/subscription';
                            } else {
                                window.location.href = addProductsHref;
                            }
                        }}
                        className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg transition-colors ${
                            atLimit 
                                ? 'bg-amber-500/10 border border-amber-500/30 text-amber-400 hover:bg-amber-500/20' 
                                : 'bg-blue-600 hover:bg-blue-700 text-white'
                        }`}
                    >
                        <Plus className="w-4 h-4" />
                        {atLimit ? 'Upgrade to Add More' : `Add Products to ${activeStore?.storeName || "Store"}`}
                    </button>
                </div>
            </div>

            {maxStores > 1 && (
                <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.07] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center shrink-0">
                            <Plus className="w-5 h-5 text-emerald-300" />
                        </div>
                        <div>
                            <h2 className="text-sm font-semibold text-white">Create and manage more stores</h2>
                            <p className="text-xs text-zinc-400 mt-1 leading-5">
                                Name a new store, switch to it here, then add fresh products directly into that store.
                            </p>
                            <p className="text-[11px] text-violet-300 mt-1">Store-wide ads can spread traffic across all stores on your plan.</p>
                        </div>
                    </div>
                    <button
                        onClick={() => setCreateStoreModalOpen(true)}
                        disabled={!canCreateStore}
                        className="h-11 px-5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-sm font-black flex items-center justify-center gap-2"
                    >
                        <Plus className="w-4 h-4" />
                        Create New Store
                    </button>
                </div>
            )}

            {/* Free Plan Limit Banner */}
            {isFree && (
                <div className={`flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 px-5 py-4 rounded-xl border ${atLimit ? 'bg-amber-500/5 border-amber-500/20' : 'bg-blue-500/5 border-blue-500/20'}`}>
                    <div className="flex items-start gap-3 flex-1">
                        <span className="text-lg mt-0.5">🔒</span>
                        <div className="flex-1">
                            <p className="text-sm text-white leading-snug">
                                <strong className="font-extrabold text-white">Free plan: you can only view and add up to 20 products to your store.</strong>{" "}
                                <a href="/dashboard/subscription" className="text-blue-400 font-bold underline underline-offset-2 hover:text-blue-300 transition-colors">Upgrade your plan</a> to get more products.
                            </p>
                            <div className="flex items-center gap-3 mt-2">
                                <div className="w-40 h-1.5 bg-white/[0.06] rounded-full overflow-hidden">
                                    <div 
                                        className={`h-full transition-all duration-500 rounded-full ${atLimit ? 'bg-amber-500' : 'bg-blue-600'}`}
                                        style={{ width: `${Math.min(100, (products.length / FREE_PLAN_LIMIT) * 100)}%` }}
                                    />
                                </div>
                                <span className={`text-xs font-bold ${atLimit ? 'text-amber-400' : 'text-zinc-400'}`}>{products.length}/{FREE_PLAN_LIMIT} used</span>
                            </div>
                        </div>
                    </div>
                    {atLimit && (
                        <button 
                            onClick={() => window.location.href = '/dashboard/subscription'}
                            className="shrink-0 px-4 py-2 text-xs font-bold rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-400 hover:bg-amber-500/20 transition-colors"
                        >
                            Upgrade Plan
                        </button>
                    )}
                </div>
            )}

            {/* Search + Stats */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="relative lg:col-span-1">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-600" />
                    <input
                        placeholder="Search products..."
                        className="w-full pl-10 pr-4 py-3 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white placeholder:text-zinc-600 outline-none focus:border-blue-500/40 transition-colors"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                    />
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5 lg:col-span-2">
                    {statCards.map((stat, i) => (
                        <div key={i} className="bg-white/[0.03] border border-white/[0.06] rounded-lg px-4 py-3 flex flex-col">
                            <span className="text-[11px] text-zinc-600 mb-1">{stat.label}</span>
                            <span className="text-lg font-semibold text-white">{stat.value}</span>
                        </div>
                    ))}
                </div>
            </div>

            <div className="bg-gradient-to-br from-violet-500/[0.10] via-blue-500/[0.06] to-emerald-500/[0.06] border border-white/[0.08] rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                <div className="flex items-start gap-4">
                    <div className="w-11 h-11 rounded-xl bg-violet-500/15 border border-violet-500/25 flex items-center justify-center shrink-0">
                        <Bot className="w-5 h-5 text-violet-300" />
                    </div>
                    <div>
                        <h2 className="text-sm font-semibold text-white">AI custom store builder</h2>
                        <p className="text-xs text-zinc-400 mt-1 max-w-2xl leading-5">
                            Describe the custom website, landing page, colors, domain, product sections, and brand feeling you want. Subscribed users can submit a build request and Shoplinea starts the custom-store workflow within 3 to 24 hours.
                        </p>
                        <div className="flex flex-wrap gap-2 mt-3">
                            {["AI to run your store", "Custom domain", "Custom landing page", "Guided request review"].map(item => (
                                <span key={item} className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.05] border border-white/[0.07] px-2.5 py-1 text-[10px] font-bold text-zinc-300">
                                    <Globe className="w-3 h-3 text-emerald-300" />
                                    {item}
                                </span>
                            ))}
                        </div>
                    </div>
                </div>
                <button
                    onClick={openCustomStoreBuilder}
                    className={`h-11 px-5 rounded-lg text-sm font-bold flex items-center justify-center gap-2 transition-colors shrink-0 ${
                        hasActiveSubscription ? "bg-violet-600 hover:bg-violet-700 text-white" : "bg-amber-500/10 border border-amber-500/30 text-amber-300 hover:bg-amber-500/20"
                    }`}
                >
                    {hasActiveSubscription ? <Bot className="w-4 h-4" /> : <Crown className="w-4 h-4" />}
                    {hasActiveSubscription ? "Start AI Store Builder" : "Subscribe to Unlock"}
                </button>
            </div>

            <div className="bg-white/[0.03] border border-white/[0.06] rounded-xl p-5 space-y-5">
                <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-lg bg-blue-500/10 border border-blue-500/20 flex items-center justify-center">
                            <Palette className="w-4 h-4 text-blue-400" />
                        </div>
                        <div>
                            <h2 className="text-sm font-semibold text-white">Store customization</h2>
                            <p className="text-xs text-zinc-500">Choose your logo, color, page style, product layout, name, and tagline.</p>
                        </div>
                    </div>
                    <button
                        onClick={saveStoreCustomization}
                        disabled={customizing}
                        className="flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 disabled:opacity-60 transition-colors"
                    >
                        {customizing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                        Save
                    </button>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-[220px_minmax(0,1fr)] gap-5">
                    <div className="space-y-2">
                        <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-500 flex items-center gap-1.5">
                            <ImageIcon className="w-3 h-3" /> Brand logo
                        </p>
                        <ImageUpload
                            value={storeDraft.storeLogo}
                            onChange={(url) => setStoreDraft(prev => ({ ...prev, storeLogo: url }))}
                            folder="/shoplinea/brands"
                            label="Upload brand logo"
                            helperText="PNG, JPG, WebP, or transparent logo."
                            compact
                        />
                    </div>
                    <div className="space-y-4">
                        <input
                            value={storeDraft.storeName}
                            onChange={(e) => setStoreDraft(prev => ({ ...prev, storeName: e.target.value }))}
                            placeholder="Store name"
                            className="h-11 w-full px-4 bg-zinc-950/50 border border-white/[0.08] rounded-lg text-sm text-white outline-none focus:border-blue-500/40"
                        />
                        <input
                            value={storeDraft.storeTagline}
                            onChange={(e) => setStoreDraft(prev => ({ ...prev, storeTagline: e.target.value }))}
                            placeholder="Store tagline"
                            className="h-11 w-full px-4 bg-zinc-950/50 border border-white/[0.08] rounded-lg text-sm text-white outline-none focus:border-blue-500/40"
                        />
                    </div>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="space-y-2">
                        <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-500">Theme color</p>
                        <div className="flex flex-wrap gap-2">
                            {STORE_THEME_COLORS.map(color => (
                                <button
                                    key={color}
                                    onClick={() => setStoreDraft(prev => ({ ...prev, themeColor: color }))}
                                    className={`w-9 h-9 rounded-lg border transition-all ${storeDraft.themeColor === color ? 'border-white scale-105' : 'border-white/10'}`}
                                    style={{ backgroundColor: color }}
                                    aria-label={`Choose ${color}`}
                                />
                            ))}
                        </div>
                    </div>
                    <div className="space-y-2">
                        <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-500">Page style</p>
                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                            {STORE_TEMPLATES.map(template => (
                                <button
                                    key={template.id}
                                    onClick={() => setStoreDraft(prev => ({ ...prev, storeTemplate: template.id }))}
                                    className={`flex items-center justify-center gap-1.5 h-9 rounded-lg border text-[11px] font-bold transition-colors ${storeDraft.storeTemplate === template.id ? 'bg-blue-600 border-blue-500 text-white' : 'bg-white/[0.04] border-white/[0.08] text-zinc-400 hover:text-white'}`}
                                >
                                    <LayoutTemplate className="w-3 h-3" />
                                    {template.name}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
                <div className="space-y-2">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-500">Product layout</p>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                        {STORE_LAYOUTS.map(layout => (
                            <button
                                key={layout.id}
                                onClick={() => setStoreDraft(prev => ({ ...prev, storeLayout: layout.id }))}
                                className={`flex items-center justify-center gap-1.5 h-10 rounded-lg border text-xs font-bold transition-colors ${storeDraft.storeLayout === layout.id ? 'bg-emerald-600 border-emerald-500 text-white' : 'bg-white/[0.04] border-white/[0.08] text-zinc-400 hover:text-white'}`}
                            >
                                <LayoutTemplate className="w-3.5 h-3.5" />
                                {layout.name}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            {maxStores > 1 && (
                <div className="bg-white/[0.03] border border-white/[0.06] rounded-xl p-5 space-y-4">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <div>
                            <h2 className="text-sm font-semibold text-white">Multiple stores</h2>
                            <p className="text-xs text-zinc-500 mt-1">
                                {allStores.length}/{maxStores} stores used on your {userData?.planName || "current"} plan.
                            </p>
                            <p className="text-[11px] text-violet-300 mt-1">
                                Store-wide ads can spread traffic across all stores on your plan.
                            </p>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] gap-2 lg:w-[420px]">
                            <input
                                value={newStoreName}
                                onChange={(event) => setNewStoreName(event.target.value)}
                                placeholder="New store name"
                                className="h-10 w-full px-3 bg-zinc-950/60 border border-white/[0.08] rounded-lg text-sm text-white placeholder:text-zinc-600 outline-none focus:border-blue-500/40"
                            />
                            <button
                                onClick={createAdditionalStore}
                                disabled={creatingStore || !canCreateStore}
                                className="flex items-center justify-center gap-2 px-4 h-10 text-xs font-bold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 transition-colors"
                            >
                                {creatingStore ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                                Create Store
                            </button>
                        </div>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                        {allStores.map((store: any) => {
                            const isActiveStore = store.id === activeStore?.id;
                            const productCount = Array.isArray(store.storeProducts) ? store.storeProducts.length : 0;
                            return (
                                <div
                                    key={store.id}
                                    className={`rounded-xl border p-4 transition-colors ${isActiveStore ? "border-blue-500/40 bg-blue-500/[0.08]" : "border-white/[0.07] bg-zinc-950/40"}`}
                                >
                                    <div className="flex items-start justify-between gap-3">
                                        <button type="button" onClick={() => selectStore(store)} className="min-w-0 text-left">
                                            <p className="text-sm font-semibold text-white truncate">{store.storeName || "My Store"}</p>
                                            <p className="text-[10px] text-zinc-500 mt-0.5">{productCount} products</p>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => window.open(getStoreSubdomainUrl(store.storeSlug || makeLegacyStoreSlug(user?.uid, store.storeName || store.id, store.id)), "_blank")}
                                            className="h-8 w-8 rounded-lg bg-white/[0.05] border border-white/[0.08] text-zinc-400 hover:text-white flex items-center justify-center"
                                            aria-label={`Open ${store.storeName || "store"}`}
                                        >
                                            <ExternalLink className="w-3.5 h-3.5" />
                                        </button>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => selectStore(store)}
                                        className={`mt-3 h-8 w-full rounded-lg text-[11px] font-bold transition-colors ${isActiveStore ? "bg-blue-600 text-white" : "bg-white/[0.05] text-zinc-300 hover:bg-white/[0.08]"}`}
                                    >
                                        {isActiveStore ? "Editing this store" : "Edit this store"}
                                    </button>
                                    {isActiveStore && (
                                        <button
                                            type="button"
                                            onClick={() => { window.location.href = activeStoreId === "primary" ? "/onboarding/reseller" : `/onboarding/reseller?storeId=${encodeURIComponent(activeStoreId)}`; }}
                                            className="mt-2 h-8 w-full rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-[11px] font-bold text-emerald-300 hover:bg-emerald-500/15"
                                        >
                                            Add products here
                                        </button>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Product Grid */}
            {filteredProducts.length === 0 ? (
                <div className="text-center py-20 bg-white/[0.02] rounded-xl border border-dashed border-white/[0.08]">
                    <Package className="w-12 h-12 text-zinc-800 mx-auto mb-4" />
                    <h2 className="text-lg font-semibold text-white mb-2">No products yet</h2>
                    <p className="text-sm text-zinc-500 mb-6 max-w-sm mx-auto">Add products to {activeStore?.storeName || "this store"} to start selling.</p>
                    <button
                        onClick={() => window.location.href = addProductsHref}
                        className="px-5 py-2.5 text-sm font-medium rounded-lg bg-white/[0.06] border border-white/[0.08] text-zinc-300 hover:bg-white/[0.1] transition-colors"
                    >
                        Add Products
                    </button>
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                    {filteredProducts.filter((p: any) => typeof p === 'object' && p !== null).map((product: any, idx: number) => {
                        const productName = (product?.name || "Product").toString();
                        const productId = product?.id?.toString() || "";
                        const productCost = safeNumber(product?.price);
                        const productResellPrice = safeNumber(product?.resellPrice, productCost);
                        const profit = productResellPrice - productCost;
                        const marginPct = productCost > 0 ? ((profit / productCost) * 100).toFixed(0) : "0";
                        const stock = Number(product?.stock ?? getDefaultStock(productId || productName));
                        const productKey = productId || `${productName}-${idx}`;

                        return (
                            <div key={product.id || idx} className="bg-white/[0.03] border border-white/[0.06] rounded-xl overflow-hidden hover:border-white/[0.12] transition-all group">
                                {/* Image */}
                                <div className="aspect-[4/3] bg-zinc-900 relative overflow-hidden">
                                    {product.image ? (
                                        <Image
                                            src={product.image}
                                            alt={productName}
                                            fill
                                            className="object-cover group-hover:scale-105 transition-transform duration-500"
                                        />
                                    ) : (
                                        <div className="absolute inset-0 flex items-center justify-center">
                                            <Package className="w-16 h-16 text-zinc-800" />
                                        </div>
                                    )}
                                    {/* Badges */}
                                    <div className="absolute top-3 left-3 flex items-center gap-2">
                                        <span className={`px-2.5 py-1 bg-black/60 backdrop-blur-md rounded-md text-[11px] font-medium flex items-center gap-1.5 ${stock > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                            <span className={`w-1.5 h-1.5 rounded-full ${stock > 0 ? 'bg-emerald-400' : 'bg-rose-400'}`} />
                                            {stock > 0 ? `${stock} in stock` : 'Out of stock'}
                                        </span>
                                    </div>
                                    <div className="absolute top-3 right-3">
                                        <button
                                            onClick={() => copyToClipboard(`${activeSubdomainUrl}/product/${productId}`)}
                                            className="w-8 h-8 bg-black/40 backdrop-blur-md rounded-lg flex items-center justify-center text-zinc-400 hover:text-white transition-colors"
                                        >
                                            <Copy className="w-3.5 h-3.5" />
                                        </button>
                                    </div>
                                    {product.category && (
                                        <div className="absolute bottom-3 left-3">
                                            <span className="px-2.5 py-1 bg-blue-600/80 backdrop-blur-md rounded-md text-[10px] font-medium text-white">
                                                {product.category}
                                            </span>
                                        </div>
                                    )}
                                </div>

                                {/* Details */}
                                <div className="p-5 space-y-4">
                                    <div>
                                        <h3 className="text-sm font-semibold text-white truncate">{productName}</h3>
                                        <p className="text-xs text-zinc-600 mt-0.5">SKU: {productId.slice(-8).toUpperCase() || idx}</p>
                                        <p className="mt-1 flex items-center gap-1 text-[11px] text-zinc-500">
                                            <ShoppingCart className="h-3 w-3" />
                                            {actualOrderCounts[productId] || 0} orders
                                            {(zenadSalesCounts[productId] || 0) > 0 && ` · ${zenadSalesCounts[productId].toLocaleString()} Zenad ad conversions`}
                                        </p>
                                    </div>

                                    {/* Pricing */}
                                    <div className="grid grid-cols-2 gap-3">
                                        <div className="bg-white/[0.04] rounded-lg px-3 py-2.5">
                                            <p className="text-[10px] text-zinc-600 mb-0.5">Cost</p>
                                            <p className="text-sm font-semibold text-zinc-300">{currency.money(productCost)}</p>
                                        </div>
                                        <div className="bg-blue-500/8 border border-blue-500/10 rounded-lg px-3 py-2.5">
                                            <p className="text-[10px] text-blue-400 mb-0.5">Selling Price</p>
                                            <p className="text-sm font-semibold text-white">{currency.money(productResellPrice)}</p>
                                        </div>
                                    </div>

                                    {/* Profit bar */}
                                    <div className="flex items-center justify-between py-3 border-t border-white/[0.04]">
                                        <div className="flex items-center gap-2">
                                            <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />
                                            <span className="text-xs text-zinc-500">Profit</span>
                                        </div>
                                        <div className="flex items-center gap-3">
                                            <span className="text-sm font-semibold text-emerald-400">{currency.money(profit)}</span>
                                            <span className="text-[10px] font-medium text-emerald-500/60 bg-emerald-500/10 px-1.5 py-0.5 rounded">{marginPct}%</span>
                                        </div>
                                    </div>

                                    {/* Actions */}
                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                        <button className="flex items-center justify-center gap-1.5 py-2.5 rounded-lg bg-white/[0.04] text-xs font-medium text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.08] transition-colors">
                                            <Megaphone className="w-3.5 h-3.5" /> Promote
                                        </button>
                                        <button
                                            onClick={() => downloadProductImage(product)}
                                            disabled={!product.image}
                                            className="flex items-center justify-center gap-1.5 py-2.5 rounded-lg bg-emerald-500/10 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                                        >
                                            <Download className="w-3.5 h-3.5" /> Download
                                        </button>
                                        <button
                                            onClick={() => window.open(activeSubdomainUrl, '_blank')}
                                            className="flex items-center justify-center gap-1.5 py-2.5 rounded-lg bg-white/[0.04] text-xs font-medium text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.08] transition-colors"
                                        >
                                            <Eye className="w-3.5 h-3.5" /> Preview
                                        </button>
                                        <button
                                            onClick={() => removeProduct(product, idx)}
                                            disabled={removingProductId === productKey}
                                            className="flex items-center justify-center gap-1.5 py-2.5 rounded-lg bg-rose-500/10 text-xs font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-60 transition-colors"
                                        >
                                            {removingProductId === productKey ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                                            Remove
                                        </button>
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            <Modal isOpen={createStoreModalOpen} onClose={() => setCreateStoreModalOpen(false)} title="Create New Store" panelClassName="sm:max-w-lg">
                <div className="space-y-4">
                    <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.07] p-4">
                        <p className="text-sm font-semibold text-white">Name your new store</p>
                        <p className="text-xs text-zinc-400 mt-1 leading-5">
                            After it is created, this page switches to the new store so you can add products into it immediately.
                        </p>
                        <p className="text-[11px] text-violet-300 mt-2">Store-wide ads can spread across every store on your plan.</p>
                    </div>
                    <input
                        value={newStoreName}
                        onChange={(event) => setNewStoreName(event.target.value)}
                        placeholder="Example: Rine Wellness Store"
                        className="h-12 w-full rounded-xl border border-white/[0.08] bg-zinc-950 px-4 text-sm text-white placeholder:text-zinc-600 outline-none focus:border-emerald-500/50"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <button
                            onClick={() => setCreateStoreModalOpen(false)}
                            className="h-11 rounded-lg border border-white/[0.08] bg-white/[0.04] text-sm font-bold text-zinc-300 hover:bg-white/[0.08]"
                        >
                            Cancel
                        </button>
                        <button
                            onClick={createAdditionalStore}
                            disabled={creatingStore || !canCreateStore}
                            className="h-11 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-sm font-black text-slate-950 flex items-center justify-center gap-2"
                        >
                            {creatingStore ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                            Create Store
                        </button>
                    </div>
                </div>
            </Modal>

            <Modal isOpen={customStoreModalOpen} onClose={() => setCustomStoreModalOpen(false)} title="AI Custom Store Builder" panelClassName="sm:max-w-2xl">
                <div className="space-y-4">
                    <div className="rounded-xl bg-blue-500/[0.07] border border-blue-500/15 p-4 flex items-start gap-3">
                        <Clock className="w-4 h-4 text-blue-300 mt-0.5 shrink-0" />
                        <p className="text-xs text-blue-100 leading-5">
                            Custom store requests are available to subscribed users. Your brief is saved for review, and the custom-store landing page workflow takes 3 to 24 hours.
                        </p>
                    </div>
                    <div className="h-72 overflow-y-auto rounded-xl bg-zinc-950/60 border border-white/[0.06] p-4 space-y-3">
                        {customStoreMessages.map((message, index) => (
                            <div key={index} className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}>
                                <div className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-6 ${
                                    message.role === "user"
                                        ? "bg-violet-600 text-white"
                                        : "bg-white/[0.06] border border-white/[0.08] text-zinc-200"
                                }`}>
                                    {message.content}
                                </div>
                            </div>
                        ))}
                    </div>
                    <textarea
                        value={customStorePrompt}
                        onChange={(e) => setCustomStorePrompt(e.target.value)}
                        placeholder="Example: Build me a luxury electronics store with black and emerald colors, a hero section, custom domain idea, product categories, trust badges, fast-shipping message, and a landing page that feels premium."
                        className="w-full h-32 rounded-xl bg-zinc-950/70 border border-white/[0.08] p-4 text-sm text-white placeholder:text-zinc-600 outline-none focus:border-violet-500/50 resize-none"
                    />
                    <div className="flex flex-col sm:flex-row gap-3">
                        <button
                            onClick={() => setCustomStoreModalOpen(false)}
                            className="h-11 flex-1 rounded-lg border border-white/[0.08] bg-white/[0.04] text-sm font-bold text-zinc-300 hover:bg-white/[0.08]"
                        >
                            Close
                        </button>
                        <button
                            onClick={submitCustomStoreRequest}
                            disabled={customStoreSubmitting}
                            className="h-11 flex-1 rounded-lg bg-violet-600 hover:bg-violet-700 disabled:opacity-60 text-sm font-bold text-white flex items-center justify-center gap-2"
                        >
                            {customStoreSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                            Send to AI Builder
                        </button>
                    </div>
                </div>
            </Modal>
        </div>
    );
}

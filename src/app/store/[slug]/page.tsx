"use client";

import { useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { db } from "@/lib/firebase/config";
import { collection, query, where, getDocs, limit, doc, updateDoc, increment, getDoc } from "firebase/firestore";
import {
    ShoppingBag,
    ShieldCheck,
    CheckCircle2,
    Truck,
    Search,
    Loader2,
    Eye,
    LogOut,
    Package,
    SearchX,
    MessageCircle,
    ShoppingCart,
    Flame,
    BadgePercent,
    HeartHandshake,
    X,
    Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import InquiryModal from "@/components/modals/InquiryModal";
import CheckoutModal from "@/components/modals/CheckoutModal";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { auth } from "@/lib/firebase/config";
import Link from "next/link";
import Image from "next/image";
import { cn } from "@/lib/utils";
import { getDefaultStock } from "@/lib/catalog";
import { useCurrency } from "@/hooks/useCurrency";
import { getStoreSubdomainUrl, makeLegacyStoreSlug, normalizeStoreSlug } from "@/lib/site";
import { toast } from "sonner";

const TEMPLATE_STYLES: Record<string, { page: string; hero: string; card: string; section: string; label: string }> = {
    classic: {
        page: "bg-[#f4f7fb] text-slate-900",
        hero: "bg-gradient-to-r from-slate-900 via-slate-800 to-emerald-900",
        card: "rounded-2xl",
        section: "The Collection",
        label: "Professional Experience",
    },
    spotlight: {
        page: "bg-slate-950 text-white",
        hero: "bg-slate-900",
        card: "rounded-xl",
        section: "Featured Drops",
        label: "Spotlight Store",
    },
    minimal: {
        page: "bg-white text-slate-950",
        hero: "bg-slate-100",
        card: "rounded-lg",
        section: "Catalog",
        label: "Minimal Store",
    },
    boutique: {
        page: "bg-rose-50 text-slate-950",
        hero: "bg-gradient-to-r from-rose-950 via-stone-900 to-slate-900",
        card: "rounded-3xl",
        section: "Curated Picks",
        label: "Boutique Edit",
    },
    bold: {
        page: "bg-zinc-950 text-white",
        hero: "bg-gradient-to-r from-zinc-950 via-zinc-900 to-orange-950",
        card: "rounded-md",
        section: "Hot Inventory",
        label: "Bold Storefront",
    },
    luxury: {
        page: "bg-[#f7f3ea] text-stone-900",
        hero: "bg-gradient-to-r from-stone-950 via-neutral-900 to-amber-950",
        card: "rounded-none",
        section: "Signature Collection",
        label: "The Atelier",
    },
    noir: {
        page: "bg-black text-white",
        hero: "bg-gradient-to-r from-neutral-950 via-black to-neutral-900",
        card: "rounded-lg",
        section: "The Noir Edit",
        label: "Exclusive Access",
    },
    pastel: {
        page: "bg-gradient-to-b from-violet-50 via-pink-50 to-sky-50 text-slate-900",
        hero: "bg-gradient-to-r from-violet-900 via-fuchsia-900 to-pink-900",
        card: "rounded-[2rem]",
        section: "New Arrivals",
        label: "Soft Studio",
    },
    monochrome: {
        page: "bg-white text-black",
        hero: "bg-black",
        card: "rounded-none",
        section: "The Lookbook",
        label: "Monochrome",
    },
    tech: {
        page: "bg-[#060c1a] text-white",
        hero: "bg-gradient-to-r from-blue-950 via-indigo-950 to-cyan-950",
        card: "rounded-2xl",
        section: "Explore the Range",
        label: "Next-Gen Store",
    },
    beauty: {
        page: "bg-[#fff5f8] text-slate-950",
        hero: "bg-gradient-to-r from-rose-900 via-pink-900 to-fuchsia-950",
        card: "rounded-[1.75rem]",
        section: "Beauty Essentials",
        label: "Beauty Studio",
    },
    jewelry: {
        page: "bg-[#fbf8f1] text-stone-950",
        hero: "bg-gradient-to-r from-stone-950 via-amber-950 to-neutral-950",
        card: "rounded-none",
        section: "Fine Jewelry Edit",
        label: "Jewelry House",
    },
    wellness: {
        page: "bg-[#f3faf7] text-slate-950",
        hero: "bg-gradient-to-r from-emerald-950 via-teal-950 to-cyan-950",
        card: "rounded-3xl",
        section: "Wellness Collection",
        label: "Wellness Market",
    },
};

const STORE_PRODUCT_GRID: Record<string, string> = {
    grid: "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6",
    featured: "grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-7",
    compact: "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4",
    editorial: "grid grid-cols-1 lg:grid-cols-2 gap-8",
};

type CartProduct = {
    id: string;
    name?: string;
    productName?: string;
    image?: string;
    price?: number;
    resellPrice?: number;
};

export default function StorePage() {
    const { slug } = useParams();
    const router = useRouter();
    const cartStorageKey = `shoplinea-cart:${normalizeStoreSlug(Array.isArray(slug) ? slug[0] : slug) || "store"}`;
    const [storeUser, setStoreUser] = useState<any>(null);
    const [user, setUser] = useState<any>(null);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState("");
    const [selectedCategory, setSelectedCategory] = useState("All");
    const [orderCounts, setOrderCounts] = useState<Record<string, number>>({});
    const [zenadSalesCounts, setZenadSalesCounts] = useState<Record<string, number>>({});
    const [productViewsMap, setProductViewsMap] = useState<Record<string, number>>({});

    // Modal State
    const [inquiryProduct, setInquiryProduct] = useState<any>(null);
    const [checkoutProduct, setCheckoutProduct] = useState<any>(null);
    const [cartItems, setCartItems] = useState<CartProduct[]>(() => {
        if (typeof window === "undefined") return [];
        try {
            const saved = window.localStorage.getItem(cartStorageKey);
            return saved ? JSON.parse(saved) : [];
        } catch {
            return [];
        }
    });
    const [cartOpen, setCartOpen] = useState(false);
    const currency = useCurrency(storeUser);

    useEffect(() => {
        if (typeof window === "undefined") return;
        window.localStorage.setItem(cartStorageKey, JSON.stringify(cartItems));
    }, [cartItems, cartStorageKey]);

    const addToCart = (product: CartProduct) => {
        if (cartItems.some(item => item.id === product.id)) {
            setCartOpen(true);
            toast.info("This product is already in your cart");
            return;
        }
        setCartItems(current => [...current, product]);
        toast.success("Added to cart");
    };

    const removeFromCart = (productId: string) => {
        setCartItems(current => current.filter(item => item.id !== productId));
    };

    const checkoutFromCart = (product: CartProduct) => {
        setCheckoutProduct(product);
        setCartOpen(false);
    };

    useEffect(() => {
        const unsubscribeAuth = onAuthStateChanged(auth, (u) => setUser(u));
        return () => unsubscribeAuth();
    }, []);

    useEffect(() => {
        const fetchStore = async () => {
            try {
                const requestedSlug = normalizeStoreSlug(Array.isArray(slug) ? slug[0] : slug);
                let q = query(
                    collection(db, "users"),
                    where("storeSlug", "==", requestedSlug),
                    limit(1)
                );
                let querySnapshot = await getDocs(q);
                let additionalStore: any = null;

                if (querySnapshot.empty) {
                    q = query(
                        collection(db, "users"),
                        where("additionalStoreSlugs", "array-contains", requestedSlug),
                        limit(1)
                    );
                    querySnapshot = await getDocs(q);
                    if (!querySnapshot.empty) {
                        const extraStores = querySnapshot.docs[0].data().additionalStores || [];
                        additionalStore = extraStores.find((store: any) => normalizeStoreSlug(store.storeSlug || store.storeName || store.id) === requestedSlug);
                    }
                }

                if (querySnapshot.empty && requestedSlug) {
                    const userDoc = await getDoc(doc(db, "users", requestedSlug));
                    if (userDoc.exists()) {
                        querySnapshot = { empty: false, docs: [userDoc] } as any;
                    }
                }

                if (querySnapshot.empty) {
                    const recentUsers = await getDocs(query(collection(db, "users"), limit(250)));
                    const matchedDoc = recentUsers.docs.find((candidate) => {
                        const data = candidate.data();
                        const primaryMatches = [
                            data.storeSlug,
                            makeLegacyStoreSlug(candidate.id, data.storeName || data.businessName || data.displayName),
                            data.storeName,
                            data.businessName,
                            data.displayName,
                            candidate.id,
                        ].some((value) => normalizeStoreSlug(value) === requestedSlug);
                        if (primaryMatches) return true;
                        const extraStores = Array.isArray(data.additionalStores) ? data.additionalStores : [];
                        return extraStores.some((store: any) => [
                            store.storeSlug,
                            makeLegacyStoreSlug(candidate.id, store.storeName || store.id, store.id),
                            store.storeName,
                            store.id,
                        ].some((value) => normalizeStoreSlug(value) === requestedSlug));
                    });

                    if (matchedDoc) {
                        const extraStores = matchedDoc.data().additionalStores || [];
                        additionalStore = extraStores.find((store: any) => [
                            store.storeSlug,
                            makeLegacyStoreSlug(matchedDoc.id, store.storeName || store.id, store.id),
                            store.storeName,
                            store.id,
                        ].some((value) => normalizeStoreSlug(value) === requestedSlug)) || null;
                        querySnapshot = { empty: false, docs: [matchedDoc] } as any;
                    }
                }

                if (!querySnapshot.empty) {
                    const uDoc = querySnapshot.docs[0];
                    const ownerData = uDoc.data();
                    // Account-level data is shared, but storefront presentation must not
                    // leak from the primary store into an additional store.
                    const isolatedStoreDefaults = {
                        storeName: "",
                        storeTagline: "",
                        storeHeroTitle: "",
                        storeHeroSubtitle: "",
                        storePrimaryCta: "",
                        storeAnnouncement: "",
                        storePromoText: "",
                        storeShippingText: "",
                        storeReturnText: "",
                        storeSupportText: "",
                        storeDeliveryEstimate: "",
                        storeHeroImage: "",
                        storeLogo: "",
                        storeProducts: [],
                        productViews: {},
                        themeColor: "#10b981",
                        storeTemplate: "classic",
                        storeLayout: "grid",
                        showSearch: true,
                        showTopSellers: true,
                        showViews: true,
                        showSales: true,
                        showStock: true,
                        showHeroProducts: true,
                        showTrustBadges: true,
                        showCategoryPills: true,
                        showPoweredBy: true,
                    };
                    const uData = additionalStore
                        ? { uid: uDoc.id, ...ownerData, ...isolatedStoreDefaults, ...additionalStore, additionalStoreId: additionalStore.id }
                        : { uid: uDoc.id, ...ownerData } as any;
                    setStoreUser(uData);

                    // Record a real visit — once per browser session per store, so
                    // navigating between product pages doesn't inflate the count.
                    const visitedKey = `storeVisit:${uDoc.id}:${requestedSlug}`;
                    const alreadyCounted = typeof window !== "undefined" && sessionStorage.getItem(visitedKey);
                    const todayKey = new Date().toISOString().slice(0, 10);
                    const visitUpdates: Record<string, any> = {
                        "stats.views": increment(1),
                        storeViews: increment(1),
                        impressions: increment(1),
                        [`dailyStoreViews.${todayKey}`]: increment(1),
                    };
                    if (!alreadyCounted) {
                        visitUpdates.storeVisits = increment(1);
                        visitUpdates[`dailyStoreVisits.${todayKey}`] = increment(1);
                        if (typeof window !== "undefined") sessionStorage.setItem(visitedKey, "1");
                    }
                    if (additionalStore) {
                        const extraStores = Array.isArray(ownerData.additionalStores) ? ownerData.additionalStores : [];
                        visitUpdates.additionalStores = extraStores.map((store: any) => {
                            const storeMatchesRequest = [
                                store.storeSlug,
                                makeLegacyStoreSlug(uDoc.id, store.storeName || store.id, store.id),
                                store.storeName,
                                store.id,
                            ].some((value) => normalizeStoreSlug(value) === requestedSlug);
                            if (store.id !== additionalStore.id && !storeMatchesRequest) return store;
                            return {
                                ...store,
                                storeViews: Number(store.storeViews || store.impressions || 0) + 1,
                                impressions: Number(store.impressions || store.storeViews || 0) + 1,
                                dailyStoreViews: {
                                    ...(store.dailyStoreViews || {}),
                                    [todayKey]: Number(store.dailyStoreViews?.[todayKey] || 0) + 1,
                                },
                                ...(!alreadyCounted ? {
                                    storeVisits: Number(store.storeVisits || 0) + 1,
                                    dailyStoreVisits: {
                                        ...(store.dailyStoreVisits || {}),
                                        [todayKey]: Number(store.dailyStoreVisits?.[todayKey] || 0) + 1,
                                    },
                                } : {}),
                                updatedAt: new Date().toISOString(),
                            };
                        });
                    }
                    await updateDoc(doc(db, "users", uDoc.id), visitUpdates);

                    // Fetch order counts per product
                    const ordersSnap = await getDocs(query(collection(db, "orders"), where("resellerId", "==", uDoc.id)));
                    const counts: Record<string, number> = {};
                    ordersSnap.docs.forEach(d => {
                        const order = d.data();
                        if (order.storeSlug && normalizeStoreSlug(order.storeSlug) !== requestedSlug) return;
                        const pid = order.productId;
                        if (pid) counts[pid] = (counts[pid] || 0) + 1;
                    });
                    setOrderCounts(counts);

                    const campaignsSnap = await getDocs(query(collection(db, "campaigns"), where("sellerId", "==", uDoc.id)));
                    const zenadCounts: Record<string, number> = {};
                    const products: any[] = Array.isArray(uData.storeProducts) ? uData.storeProducts : [];
                    const storeHost = (() => {
                        try { return new URL(getStoreSubdomainUrl(uData.storeSlug)).hostname.toLowerCase(); }
                        catch { return ""; }
                    })();
                    campaignsSnap.docs.forEach((campaignDoc) => {
                        const campaign = campaignDoc.data();
                        const sales = Number(campaign.zenadAdded?.sales) || 0;
                        if (campaign.provider !== "zenad_ai" || sales <= 0) return;
                        if (typeof campaign.destinationUrl === "string" && campaign.destinationUrl) {
                            try {
                                if (storeHost && new URL(campaign.destinationUrl).hostname.toLowerCase() !== storeHost) return;
                            } catch {
                                return;
                            }
                        } else if (uData.additionalStoreId) {
                            return;
                        }
                        const targetedNames = campaign.targetType === "products"
                            ? (Array.isArray(campaign.productName) ? campaign.productName : [campaign.productName])
                                .filter((name: unknown): name is string => typeof name === "string")
                                .map((name: string) => name.trim().toLowerCase())
                            : [];
                        products.forEach((product) => {
                            const productName = String(product?.name || product?.productName || "").trim().toLowerCase();
                            const isTargeted = campaign.targetType !== "products" || targetedNames.includes(productName);
                            if (!isTargeted || !product?.id) return;
                            zenadCounts[product.id] = (zenadCounts[product.id] || 0) + sales;
                        });
                    });
                    setZenadSalesCounts(zenadCounts);

                    // Read per-product view counts
                    const pvMap: Record<string, number> = uData.productViews || {};
                    setProductViewsMap(pvMap);
                }
            } catch (error) {
                console.error("Error fetching store:", error);
            } finally {
                setLoading(false);
            }
        };

        if (slug) fetchStore();
    }, [slug]);

    if (loading) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-[#f4f7fb]">
                <div className="flex flex-col items-center gap-5">
                    <div className="relative h-20 w-20">
                        <div className="absolute inset-0 rounded-3xl bg-blue-500/10 animate-ping" />
                        <div className="relative flex h-20 w-20 items-center justify-center rounded-3xl border border-slate-200 bg-white shadow-xl shadow-slate-200/70">
                            <Image src="/images/shoplinea-logo.png" alt="Shoplinea" width={48} height={48} className="object-contain" priority />
                        </div>
                    </div>
                    <div className="grid w-72 gap-2">
                        <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                            <div className="h-full w-1/2 rounded-full bg-blue-500 animate-pulse" />
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    if (!storeUser) {
        return (
            <div className="min-h-screen flex flex-col items-center justify-center bg-[#09090b] p-6 text-center text-white">
                <div className="w-20 h-20 bg-zinc-900 rounded-2xl flex items-center justify-center mb-6 border border-white/[0.06]">
                    <ShoppingBag className="w-10 h-10 text-zinc-600" />
                </div>
                <h1 className="text-2xl font-bold">Store Not Found</h1>
                <p className="text-zinc-500 mt-2 font-medium">This storefront might have been moved or taken offline.</p>
                <Button className="mt-8 rounded-xl bg-blue-600 hover:bg-blue-700 px-8 h-12 font-bold" onClick={() => router.push("/")}>Return Home</Button>
            </div>
        );
    }

    const products = Array.isArray(storeUser.storeProducts) ? storeUser.storeProducts : [];
    const accentColor = storeUser.themeColor || "#10b981";
    const template = TEMPLATE_STYLES[storeUser.storeTemplate || "classic"] || TEMPLATE_STYLES.classic;
    const storeLayout = storeUser.storeLayout || "grid";
    const tagline = storeUser.storeTagline || "Discover high-quality products from verified global suppliers.";
    const heroTitle = storeUser.storeHeroTitle || `${storeUser.storeName} brings premium, trusted products to your customers.`;
    const heroSubtitle = storeUser.storeHeroSubtitle || tagline;
    const primaryCta = storeUser.storePrimaryCta || "Shop Now";
    const announcement = storeUser.storeAnnouncement || "";
    const promoText = storeUser.storePromoText || "";
    const shippingText = storeUser.storeShippingText || "Priority Express Shipping";
    const returnText = storeUser.storeReturnText || "Order support";
    const supportText = storeUser.storeSupportText || "Secure assistance";
    const deliveryEstimate = storeUser.storeDeliveryEstimate || "3-7 business days";
    const customHeroImage = storeUser.storeHeroImage || "";
    const showSearch = storeUser.showSearch !== false;
    const showTopSellers = storeUser.showTopSellers !== false;
    const showViews = storeUser.showViews !== false;
    const showSales = storeUser.showSales !== false;
    const showStock = storeUser.showStock !== false;
    const showHeroProducts = storeUser.showHeroProducts !== false;
    const showTrustBadges = storeUser.showTrustBadges !== false;
    const showCategoryPills = storeUser.showCategoryPills !== false;
    const showPoweredBy = storeUser.showPoweredBy !== false;
    // Top products for hero: those with an image, up to 4
    const heroProducts = products.filter((p: any) => p?.image).slice(0, 4);
    const categoryNames = products
        .map((p: any) => String(p?.category || "").trim())
        .filter((category: string) => Boolean(category));
    const categories: string[] = ["All", ...Array.from(new Set<string>(categoryNames)).slice(0, 12)];
    const filteredProducts = products.filter((p: any) => {
        if (!p) return false;
        const productLabel = (p.name || p.productName || "").toString().toLowerCase();
        const productCategory = (p.category || "").toString();
        return productLabel.includes(searchQuery.toLowerCase()) && (selectedCategory === "All" || productCategory === selectedCategory);
    });

    const salesCountFor = (product: any) => (orderCounts[product?.id] || 0) + (zenadSalesCounts[product?.id] || 0);

    // Top sellers: products with the most recorded orders and Zenad conversions
    const topSellers = [...products]
        .filter((p: any) => p && salesCountFor(p) > 0)
        .sort((a: any, b: any) => salesCountFor(b) - salesCountFor(a))
        .slice(0, 4);

    const handleProductView = async (product: any) => {
        if (!product?.id || !storeUser?.uid) return;
        // Increment local state immediately
        setProductViewsMap(prev => ({ ...prev, [product.id]: (prev[product.id] || 0) + 1 }));
        try {
            await updateDoc(doc(db, "users", storeUser.uid), {
                [`productViews.${product.id}`]: increment(1)
            });
        } catch { /* silent */ }
    };

    return (
        <div className={cn("min-h-screen selection:bg-emerald-200/70", template.page)}>
            {announcement && (
                <div className="bg-slate-950 px-4 py-2 text-center text-[11px] font-bold uppercase tracking-[0.18em] text-white">
                    {announcement}
                </div>
            )}
            {/* Header */}
            <header className="sticky top-0 z-50 bg-white/90 backdrop-blur-md border-b border-slate-200 py-3">
                <div className="container mx-auto px-6 h-16 flex items-center justify-between">
                    <div className="flex items-center gap-4">
                        <div className="w-10 h-10 rounded-xl flex items-center justify-center text-white font-bold text-lg shadow-xl overflow-hidden bg-white border border-slate-200"
                            style={{ backgroundColor: storeUser.storeLogo ? "#ffffff" : accentColor }}>
                            {storeUser.storeLogo ? (
                                <Image src={storeUser.storeLogo} alt={`${storeUser.storeName || "Store"} logo`} width={40} height={40} className="h-full w-full object-contain p-1" />
                            ) : (
                                storeUser.storeName?.[0] || "S"
                            )}
                        </div>
                        <div>
                            <h1 className="text-lg font-bold tracking-tight text-slate-900 leading-none">{storeUser.storeName}</h1>
                            <div className="flex items-center gap-1.5 mt-1">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                <span className="text-[9px] font-bold uppercase tracking-widest text-emerald-700">Verified Storefront</span>
                            </div>
                        </div>
                    </div>

                    {showSearch && (
                    <div className="hidden md:flex flex-1 max-w-md mx-12">
                        <div className="relative w-full group">
                            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 group-focus-within:text-slate-700 transition-colors" />
                            <input
                                type="text"
                                placeholder="Search collection..."
                                className="w-full h-10 pl-11 rounded-lg bg-white border border-slate-200 text-sm font-medium placeholder:text-slate-400 focus:outline-none focus:border-emerald-500/60 transition-all"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                            />
                        </div>
                    </div>
                    )}

                    <div className="flex items-center gap-3">
                        <button
                            type="button"
                            onClick={() => setCartOpen(true)}
                            aria-label={`Open cart with ${cartItems.length} items`}
                            className="relative flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-100"
                        >
                            <ShoppingCart className="h-4 w-4" />
                            {cartItems.length > 0 && (
                                <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-slate-950 px-1 text-[10px] font-black text-white">
                                    {cartItems.length}
                                </span>
                            )}
                        </button>
                        <Link href="/buyer-orders">
                            <Button variant="ghost" className="rounded-lg h-10 px-4 gap-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 text-xs font-bold uppercase tracking-tight">
                                <Package className="w-4 h-4" />
                                <span className="hidden sm:inline">Track Order</span>
                            </Button>
                        </Link>
                        {user && (
                            <Button
                                onClick={() => signOut(auth)}
                                variant="ghost"
                                className="rounded-lg h-10 w-10 p-0 flex items-center justify-center text-slate-500 hover:text-rose-600 hover:bg-rose-100 transition-colors"
                            >
                                <LogOut className="w-4 h-4" />
                            </Button>
                        )}
                        <a href="#collection">
                            <Button className="rounded-lg font-bold h-10 px-5 text-white hover:opacity-90 transition-all text-xs" style={{ backgroundColor: accentColor }}>
                                Shop
                            </Button>
                        </a>
                    </div>
                </div>
            </header>

            <main className="container mx-auto px-6 py-10 max-w-7xl space-y-16">
                {promoText && (
                    <section className="flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-950 shadow-sm md:flex-row md:items-center md:justify-between">
                        <div className="flex items-center gap-3">
                            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100">
                                <BadgePercent className="h-5 w-5" />
                            </div>
                            <p className="text-sm font-bold">{promoText}</p>
                        </div>
                        <a href="#collection" className="text-xs font-black uppercase tracking-widest text-amber-700">View deals</a>
                    </section>
                )}
                {/* Hero Banner */}
                <section className={cn("relative rounded-[2rem] overflow-hidden border border-slate-700/50 min-h-[460px] flex items-center", template.hero)}>
                    {/* Background product image collage */}
                    {(customHeroImage || heroProducts.length > 0) && (
                        <div className="absolute inset-0 overflow-hidden opacity-30">
                            {customHeroImage ? (
                                <Image src={customHeroImage} alt={`${storeUser.storeName || "Store"} hero`} fill className="object-cover" priority />
                            ) : (
                                <div className="flex h-full w-full">
                                    {heroProducts.map((p: any, i: number) => (
                                        <div key={i} className="flex-1 relative min-w-0">
                                            <Image
                                                src={p.image}
                                                alt={p.name || "product"}
                                                fill
                                                className="object-cover"
                                            />
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-r from-slate-950/95 via-slate-900/75 to-slate-900/35 z-[1]" />

                    <div className="relative z-10 flex flex-col lg:flex-row items-center gap-12 w-full px-8 sm:px-16 py-16">
                        {/* Left: Text */}
                        <div className="flex-1 space-y-6 max-w-2xl animate-in fade-in slide-in-from-bottom-4 duration-700">
                            <div className="inline-flex items-center gap-2 px-3 py-1 bg-white/[0.07] rounded-full border border-white/[0.18] text-[10px] font-bold uppercase tracking-widest text-slate-200">
                                {storeUser.storeLogo && (
                                    <span className="h-5 w-5 overflow-hidden rounded-md bg-white">
                                        <Image src={storeUser.storeLogo} alt="" width={20} height={20} className="h-full w-full object-contain" />
                                    </span>
                                )}
                                {template.label}
                            </div>
                            <h2 className="text-4xl sm:text-6xl font-bold tracking-tight leading-[1.04] text-white">
                                {heroTitle}
                            </h2>
                            <p className="text-slate-200/85 font-medium text-lg leading-relaxed">
                                {heroSubtitle}
                            </p>
                            <div className="flex flex-wrap items-center gap-3">
                                <a href="#collection" className="inline-flex items-center gap-2 px-6 py-3 text-white font-bold rounded-xl transition-colors text-sm shadow-lg"
                                    style={{ backgroundColor: accentColor }}>
                                    <ShoppingBag className="w-4 h-4" /> {primaryCta}
                                </a>
                                <div className="flex items-center gap-1.5 text-slate-300 text-xs font-bold">
                                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                                    Secure checkout
                                </div>
                                <div className="flex items-center gap-1.5 text-slate-300 text-xs font-bold">
                                    <Truck className="w-4 h-4 text-sky-300" />
                                    {deliveryEstimate}
                                </div>
                            </div>
                        </div>

                        {/* Right: Product Showcase Grid */}
                        {showHeroProducts && heroProducts.length > 0 && (
                            <div className={`shrink-0 grid gap-3 ${heroProducts.length >= 4 ? 'grid-cols-2' : 'grid-cols-1'}`} style={{ width: heroProducts.length >= 4 ? 340 : 200 }}>
                                {heroProducts.slice(0, 4).map((p: any, i: number) => (
                                    <div key={i} className="relative aspect-square rounded-2xl overflow-hidden border border-white/10 shadow-2xl group cursor-pointer" onClick={() => setInquiryProduct(p)}>
                                        <Image
                                            src={p.image}
                                            alt={p.name || "Product"}
                                            fill
                                            className="object-cover group-hover:scale-110 transition-transform duration-500"
                                        />
                                        <div className="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent" />
                                        <div className="absolute bottom-0 left-0 right-0 p-3">
                                            <p className="text-white text-[10px] font-bold line-clamp-1 leading-tight">{p.name}</p>
                                            <p className="text-emerald-300 text-[9px] font-bold mt-0.5">{currency.money(p.resellPrice || p.price || 0)}</p>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </section>

                {showTrustBadges && (
                <section className="grid gap-3 md:grid-cols-5">
                    {[
                        { label: "Verified merchant", value: "Identity reviewed", icon: CheckCircle2 },
                        { label: "Secure checkout", value: "Payment protected", icon: ShieldCheck },
                        { label: "Buyer protection", value: returnText, icon: HeartHandshake },
                        { label: "Tracked delivery", value: shippingText, icon: Truck },
                        { label: "Buyer support", value: supportText, icon: MessageCircle },
                    ].map((item) => (
                        <div key={item.label} className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                                <item.icon className="h-5 w-5" />
                            </div>
                            <div>
                                <p className="text-sm font-bold text-slate-900">{item.label}</p>
                                <p className="line-clamp-1 text-[11px] font-bold uppercase tracking-widest text-slate-400">{item.value}</p>
                            </div>
                        </div>
                    ))}
                </section>
                )}

                {showCategoryPills && categories.length > 1 && (
                    <section className="flex flex-wrap gap-2">
                        {categories.map((category) => (
                            <button
                                key={category}
                                type="button"
                                onClick={() => setSelectedCategory(category)}
                                className={cn(
                                    "rounded-full border px-4 py-2 text-xs font-black uppercase tracking-widest transition-all",
                                    selectedCategory === category ? "text-white shadow-lg" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                                )}
                                style={selectedCategory === category ? { backgroundColor: accentColor, borderColor: accentColor } : undefined}
                            >
                                {category}
                            </button>
                        ))}
                    </section>
                )}

                {/* Products Section */}
                <div id="collection" className="space-y-12">
                    {/* Top Sellers strip */}
                    {showTopSellers && topSellers.length > 0 && (
                        <div className="space-y-6">
                            <div className="flex items-center gap-3">
                                <div className="w-8 h-8 rounded-lg bg-amber-500/10 border border-amber-400/20 flex items-center justify-center">
                                    <Flame className="w-4 h-4 text-amber-500" />
                                </div>
                                <div>
                                    <h3 className="text-lg font-bold text-slate-900">Top Sellers</h3>
                                    <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest">Most purchased in this store</p>
                                </div>
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                                {topSellers.map((product: any, i: number) => (
                                    <div
                                        key={product.id}
                                        className="relative group bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm cursor-pointer hover:shadow-md hover:border-amber-300 transition-all"
                                        onClick={() => { handleProductView(product); setInquiryProduct(product); }}
                                    >
                                        {i === 0 && (
                                            <div className="absolute top-2 left-2 z-10 flex items-center gap-1 px-2 py-0.5 bg-amber-500 text-white text-[9px] font-bold rounded-full uppercase tracking-wider shadow">
                                                <Flame className="w-2.5 h-2.5" /> #1 Best Seller
                                            </div>
                                        )}
                                        <div className="relative aspect-square overflow-hidden bg-slate-100">
                                            {product.image && (
                                                <Image src={product.image} alt={product.name || ""} fill className="object-cover group-hover:scale-105 transition-transform duration-500" />
                                            )}
                                        </div>
                                        <div className="p-3">
                                            <p className="text-xs font-bold text-slate-800 line-clamp-1 mb-1">{product.name}</p>
                                            <div className="flex items-center justify-between">
                                                <span className="text-sm font-bold text-slate-900">{currency.money(product.resellPrice || product.price || 0)}</span>
                                                {showSales && (
                                                    <span className="flex items-center gap-1 text-[9px] font-bold bg-white/90 border rounded-full px-2 py-0.5"
                                                        style={{ color: accentColor, borderColor: accentColor + '33' }}>
                                                        <ShoppingCart className="w-2.5 h-2.5" /> {salesCountFor(product).toLocaleString()} sold
                                                    </span>
                                                )}
                                            </div>
                                            {showSales && (zenadSalesCounts[product.id] || 0) > 0 && (
                                                <p className="mt-1 text-[9px] text-violet-600">Includes {zenadSalesCounts[product.id].toLocaleString()} Zenad ad conversions</p>
                                            )}
                                            {showViews && (productViewsMap[product.id] || 0) > 0 && (
                                                <div className="flex items-center gap-1 mt-1.5 text-[9px] text-zinc-400 font-medium">
                                                    <Eye className="w-2.5 h-2.5" /> {(productViewsMap[product.id] || 0).toLocaleString()} views
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                    <div className="flex items-end justify-between border-b border-slate-200 pb-6">
                        <div>
                            <h3 className="text-2xl font-bold">{template.section}</h3>
                            <p className="text-xs font-bold text-zinc-600 uppercase tracking-widest mt-1">
                                {filteredProducts.length} items available
                            </p>
                        </div>
                        <div className="flex items-center gap-2 text-zinc-600 text-[10px] font-bold uppercase tracking-[0.1em]">
                            <Truck className="w-3 h-3" /> {shippingText}
                        </div>
                    </div>

                    <div className={STORE_PRODUCT_GRID[storeLayout] || STORE_PRODUCT_GRID.grid}>
                        {filteredProducts.length === 0 ? (
                            <div className="col-span-full py-40 flex flex-col items-center text-center space-y-4 bg-zinc-900/40 rounded-3xl border border-white/[0.04]">
                                <SearchX className="w-12 h-12 text-zinc-800" />
                                <div className="space-y-1">
                                    <h4 className="text-white font-bold">No items found</h4>
                                    <p className="text-zinc-600 text-sm font-medium">We couldn't find any products matching your search.</p>
                                </div>
                                <Button variant="outline" onClick={() => setSearchQuery("")} className="rounded-xl border-white/[0.1] hover:bg-white/[0.04] text-xs font-bold">Clear Search</Button>
                            </div>
                        ) : (
                            filteredProducts.map((product: any) => (
                                <ProductCard 
                                    key={product.id} 
                                    product={product}
                                    salesCount={salesCountFor(product)}
                                    zenadSalesCount={zenadSalesCounts[product.id] || 0}
                                    viewCount={productViewsMap[product.id] || 0}
                                    cardRadius={template.card}
                                    layout={storeLayout}
                                    formattedPrice={currency.money(product.resellPrice ?? product.price ?? 0)}
                                    showViews={showViews}
                                    showSales={showSales}
                                    showStock={showStock}
                                    onInquiry={() => { handleProductView(product); setInquiryProduct(product); }}
                                    onBuyNow={() => { handleProductView(product); setCheckoutProduct(product); }}
                                    onAddToCart={() => addToCart(product)}
                                    inCart={cartItems.some(item => item.id === product.id)}
                                />
                            ))
                        )}
                    </div>
                </div>

                {/* Features Footer */}
                <section className="grid grid-cols-1 md:grid-cols-3 gap-8 py-20 border-t border-slate-200">
                    {[
                        { title: "Secure Checkout", desc: "Every order follows Shoplinea payment review, status updates, and protected checkout handling.", icon: ShieldCheck },
                        { title: "Verified Seller", desc: "Storefronts show active inventory, seller identity signals, tracked orders, and fulfillment history.", icon: CheckCircle2 },
                        { title: "Tracked Delivery", desc: "Buyers can follow courier, tracking number, estimated delivery, notes, and support from their order page.", icon: Truck }
                    ].map((f, i) => (
                        <div key={i} className="flex flex-col items-center text-center gap-4 p-8 bg-white rounded-3xl border border-slate-200 hover:bg-slate-50 transition-colors shadow-sm">
                            <div className="w-12 h-12 rounded-xl bg-emerald-100 border border-emerald-200 flex items-center justify-center mb-2">
                                <f.icon className="w-6 h-6 text-emerald-700" />
                            </div>
                            <h4 className="text-lg font-bold text-slate-900 tracking-tight">{f.title}</h4>
                            <p className="text-sm text-slate-600 font-medium leading-relaxed">{f.desc}</p>
                        </div>
                    ))}
                </section>
            </main>

            {cartOpen && (
                <div className="fixed inset-0 z-[90]">
                    <button aria-label="Close cart" onClick={() => setCartOpen(false)} className="absolute inset-0 bg-slate-950/45 backdrop-blur-sm" />
                    <aside className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col bg-white shadow-2xl">
                        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
                            <div>
                                <h2 className="text-lg font-black text-slate-950">Your cart</h2>
                                <p className="text-xs font-semibold text-slate-500">{cartItems.length} {cartItems.length === 1 ? "item" : "items"} from {storeUser.storeName}</p>
                            </div>
                            <button type="button" onClick={() => setCartOpen(false)} className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200" aria-label="Close cart">
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        <div className="flex-1 overflow-y-auto px-5 py-4">
                            {cartItems.length === 0 ? (
                                <div className="flex h-full flex-col items-center justify-center text-center">
                                    <div className="flex h-14 w-14 items-center justify-center rounded-full bg-slate-100 text-slate-400"><ShoppingCart className="h-6 w-6" /></div>
                                    <h3 className="mt-4 text-base font-black text-slate-950">Your cart is empty</h3>
                                    <p className="mt-1 text-sm text-slate-500">Add products to keep them here while you browse.</p>
                                    <Button onClick={() => setCartOpen(false)} className="mt-5 h-10 rounded-lg bg-slate-950 px-5 text-xs font-bold text-white">Continue shopping</Button>
                                </div>
                            ) : (
                                <div className="divide-y divide-slate-100">
                                    {cartItems.map(item => (
                                        <div key={item.id} className="grid grid-cols-[72px_1fr_auto] gap-3 py-4">
                                            <div className="relative h-[72px] overflow-hidden rounded-lg bg-slate-100">
                                                {item.image ? <Image src={item.image} alt={item.name || "Cart product"} fill className="object-cover" /> : <ShoppingBag className="absolute inset-0 m-auto h-6 w-6 text-slate-300" />}
                                            </div>
                                            <div className="min-w-0">
                                                <p className="line-clamp-2 text-sm font-black leading-5 text-slate-900">{item.name || item.productName || "Product"}</p>
                                                <p className="mt-1 text-sm font-bold text-slate-700">{currency.money(item.resellPrice ?? item.price ?? 0)}</p>
                                                <button type="button" onClick={() => checkoutFromCart(item)} className="mt-2 text-xs font-black text-sky-700 hover:text-sky-900">Checkout this item</button>
                                            </div>
                                            <button type="button" onClick={() => removeFromCart(item.id)} className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label={`Remove ${item.name || "product"} from cart`}>
                                                <Trash2 className="h-4 w-4" />
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        {cartItems.length > 0 && (
                            <div className="border-t border-slate-200 bg-slate-50 px-5 py-4">
                                <div className="flex items-center justify-between text-sm"><span className="font-semibold text-slate-500">Cart total</span><span className="text-lg font-black text-slate-950">{currency.money(cartItems.reduce((sum, item) => sum + Number(item.resellPrice ?? item.price ?? 0), 0))}</span></div>
                                <p className="mt-1 text-xs leading-5 text-slate-500">Checkout is completed securely one product at a time.</p>
                                <Button onClick={() => checkoutFromCart(cartItems[0])} className="mt-3 h-11 w-full rounded-lg bg-slate-950 text-sm font-black text-white hover:bg-slate-800">
                                    Checkout first item
                                </Button>
                            </div>
                        )}
                    </aside>
                </div>
            )}

            {/* Modals */}
            <InquiryModal
                isOpen={!!inquiryProduct}
                onClose={() => setInquiryProduct(null)}
                product={inquiryProduct}
                storeUser={storeUser}
                onProceedToCheckout={() => {
                    setCheckoutProduct(inquiryProduct);
                    setInquiryProduct(null);
                }}
            />

            <CheckoutModal
                isOpen={!!checkoutProduct}
                onClose={() => setCheckoutProduct(null)}
                product={checkoutProduct}
                storeUser={storeUser}
                storeSlug={String(slug || storeUser.storeSlug || "")}
            />

            <footer className="border-t border-slate-200 p-12 text-center text-slate-500 text-[10px] font-bold uppercase tracking-[0.3em]">
                <div className="mx-auto flex max-w-5xl flex-col items-center gap-4">
                    <p>&copy; 2026 {storeUser.storeName}. {showPoweredBy ? "Powered by Shoplinea." : storeUser.storeFooterNote || "All rights reserved."}</p>
                    {storeUser.storeFooterNote && showPoweredBy && <p className="max-w-2xl tracking-[0.12em]">{storeUser.storeFooterNote}</p>}
                    <div className="flex flex-wrap items-center justify-center gap-4 tracking-[0.2em]">
                        {storeUser.storeEmail && <a href={`mailto:${storeUser.storeEmail}`} className="hover:text-slate-900 transition-colors">Email</a>}
                        {storeUser.storePhone && <a href={`tel:${storeUser.storePhone}`} className="hover:text-slate-900 transition-colors">Call</a>}
                        {storeUser.storeInstagram && <a href={storeUser.storeInstagram} target="_blank" rel="noreferrer" className="hover:text-slate-900 transition-colors">Instagram</a>}
                        {storeUser.storeTiktok && <a href={storeUser.storeTiktok} target="_blank" rel="noreferrer" className="hover:text-slate-900 transition-colors">TikTok</a>}
                        {storeUser.storeWhatsapp && <a href={storeUser.storeWhatsapp} target="_blank" rel="noreferrer" className="hover:text-slate-900 transition-colors">WhatsApp</a>}
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-4 tracking-[0.2em]">
                        <Link href="/terms" className="hover:text-slate-900 transition-colors">Terms</Link>
                        <Link href="/privacy" className="hover:text-slate-900 transition-colors">Privacy</Link>
                        <Link href="/support" className="hover:text-slate-900 transition-colors">Support</Link>
                        <Link href="/buyer-orders" className="hover:text-slate-900 transition-colors">Track Orders</Link>
                    </div>
                </div>
            </footer>
        </div>
    );
}

function ProductCard({ product, onInquiry, onBuyNow, onAddToCart, inCart = false, salesCount = 0, zenadSalesCount = 0, viewCount = 0, cardRadius = "rounded-2xl", layout = "grid", formattedPrice, showViews = true, showSales = true, showStock = true }: { product: any; onInquiry: () => void; onBuyNow: () => void; onAddToCart: () => void; inCart?: boolean; salesCount?: number; zenadSalesCount?: number; viewCount?: number; cardRadius?: string; layout?: string; formattedPrice: string; showViews?: boolean; showSales?: boolean; showStock?: boolean }) {
    const [imageLoaded, setImageLoaded] = useState(false);
    const stock = Number(product.stock ?? getDefaultStock(product.id || product.name));
    const inStock = stock > 0;
    const isCompact = layout === "compact";
    const isEditorial = layout === "editorial";

    return (
        <div className={cn("group bg-white border border-slate-200 overflow-hidden hover:bg-slate-50 hover:border-slate-300 transition-all duration-300 shadow-sm", isEditorial ? "grid md:grid-cols-[42%_1fr]" : "flex flex-col", cardRadius)}>
            <div className={cn("relative overflow-hidden bg-slate-100 cursor-pointer", isCompact ? "aspect-square" : isEditorial ? "aspect-[4/3] md:aspect-auto" : "aspect-[4/5]")} onClick={onInquiry}>
                {product.image ? (
                    <Image 
                        src={product.image} 
                        alt={product.name || product.productName || "Product image"} 
                        fill 
                        className={cn(
                            "object-cover transition-transform duration-700 group-hover:scale-105",
                            imageLoaded ? "opacity-100" : "opacity-0"
                        )}
                        onLoadingComplete={() => setImageLoaded(true)}
                    />
                ) : (
                    <div className="absolute inset-0 flex items-center justify-center opacity-20">
                        <ShoppingBag className="w-16 h-16" />
                    </div>
                )}
                
                {/* Views + Sales badge */}
                <div className="absolute top-4 left-4 z-10 flex flex-col gap-1.5">
                    {showStock && (
                        <div className={`px-2.5 py-1 bg-white/90 backdrop-blur-md rounded-full border border-slate-200 text-[9px] font-bold uppercase tracking-wider flex items-center gap-1.5 ${inStock ? 'text-emerald-700' : 'text-rose-700'}`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${inStock ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                            {inStock ? `${stock} in stock` : 'Out of stock'}
                        </div>
                    )}
                    {showViews && viewCount > 0 && (
                        <div className="px-2.5 py-1 bg-white/90 backdrop-blur-md rounded-full border border-slate-200 text-[9px] font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                            <Eye className="w-3 h-3 text-emerald-600" />
                            {viewCount.toLocaleString()} views
                        </div>
                    )}
                    {showSales && salesCount > 0 && (
                        <div className="px-2.5 py-1 bg-amber-500/90 backdrop-blur-md rounded-full text-[9px] font-bold uppercase tracking-wider text-white flex items-center gap-1.5">
                            <Flame className="w-3 h-3" />
                            {salesCount.toLocaleString()} sold
                        </div>
                    )}
                    {showSales && zenadSalesCount > 0 && (
                        <div className="rounded-full bg-white/90 px-2.5 py-1 text-[9px] font-semibold text-violet-700">
                            Includes {zenadSalesCount.toLocaleString()} Zenad ad conversions
                        </div>
                    )}
                </div>

                <div className="absolute bottom-4 left-4 right-4 translate-y-20 opacity-0 group-hover:translate-y-0 group-hover:opacity-100 transition-all duration-300 ease-out z-20">
                    <Button
                        onClick={(e) => { e.stopPropagation(); onBuyNow(); }}
                        disabled={!inStock}
                        className="w-full h-12 brand-gradient text-white font-bold rounded-xl shadow-2xl hover:opacity-90 text-xs disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                        {inStock ? 'Buy Now' : 'Out of Stock'}
                    </Button>
                </div>
            </div>
            
            <div className={cn("flex flex-col flex-1", isCompact ? "p-4" : "p-6")}>
                <div className="flex-1 space-y-2 cursor-pointer" onClick={onInquiry}>
                   <h4 className={cn("font-bold text-slate-900 line-clamp-2 leading-tight group-hover:text-emerald-700 transition-colors", isCompact ? "text-xs" : "text-sm")}>{product.name || product.productName || "Untitled product"}</h4>
                   <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">{product.category || 'Lifestyle'}</p>
                   {isEditorial && (
                    <p className="text-sm text-slate-500 line-clamp-3">{product.description}</p>
                   )}
                </div>
                
                <div className="flex justify-between items-end mt-6 pt-4 border-t border-slate-200">
                    <div>
                        <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500 leading-none mb-1">Price</p>
                        <p className={cn("font-bold tracking-tight text-slate-900", isCompact ? "text-lg" : "text-2xl")}>{formattedPrice}</p>
                    </div>
                    <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-700">
                        {product.lowStock ? "Low stock" : product.bestMargin ? "Best margin" : product.recommendedForAds ? "Ad ready" : "Verified"}
                    </span>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2">
                    <Button
                        onClick={onBuyNow}
                        disabled={!inStock}
                        className="h-10 rounded-lg bg-slate-950 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
                    >
                        Buy Now
                    </Button>
                    <Button
                        onClick={onAddToCart}
                        disabled={!inStock || inCart}
                        variant="outline"
                        className="h-10 rounded-lg border-slate-300 text-xs font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-60"
                    >
                        <ShoppingCart className="mr-1.5 h-3.5 w-3.5" />
                        {inCart ? "In cart" : "Add to cart"}
                    </Button>
                </div>
                <button type="button" onClick={onInquiry} className="mt-2 h-8 text-xs font-bold text-slate-500 hover:text-slate-950">View details or ask a question</button>
            </div>
        </div>
    );
}

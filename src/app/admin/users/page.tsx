"use client";

import {
    Users,
    Search,
    Filter,
    MoreVertical,
    Mail,
    Crown,
    ShieldCheck,
    Loader2,
    DollarSign,
    TrendingUp,
    Shield,
    Trash2,
    Edit,
    Megaphone,
    Wallet,
    Eye,
    Zap,
    Clock,
    ShieldAlert,
    Box,
    CheckCircle2,
    XCircle,
    ArrowUpRight,
    Play,
    MapPin,
    Plus,
    X,
    BarChart3,
    Package,
    LockKeyhole,
    UnlockKeyhole,
    KeyRound,
    Bot,
    Globe,
    Target,
    Activity
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button, cn } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { onAuthStateChanged } from "firebase/auth";
import { Modal } from "@/components/ui/modal";
import { where, addDoc, serverTimestamp, getDoc, collection, doc, getDocs, increment, orderBy, onSnapshot, query, runTransaction, updateDoc } from "firebase/firestore";
import { db, auth } from "@/lib/firebase/config";
import { useState, useEffect } from "react";
import { SUBSCRIPTION_PLANS, getPlanExpiryDate, getSubscriptionPlan } from "@/lib/plans";
import { formatNumber, formatPercent } from "@/lib/currency";
import { getStoreSubdomainUrl } from "@/lib/site";
import { DEFAULT_WITHDRAWAL_DAY, normalizeWithdrawalDay } from "@/lib/withdrawal-policy";

const ADMIN_PAYMENT_PLANS = SUBSCRIPTION_PLANS;

const DEFAULT_WITHDRAWAL_MIN_LIMIT = 500;
const money = (value: number) => `$${Number(value || 0).toLocaleString()}`;
const supplierCostFor = (user: any) => Math.max(0, Number(user?.totalSales || 0) - Number(user?.totalProfit || 0));
const todayAnalyticsKey = () => new Date().toISOString().slice(0, 10);
const numberValue = (value: unknown) => {
    const next = Number(value || 0);
    return Number.isFinite(next) ? next : 0;
};
const todayStoreVisitsFor = (user: any) => numberValue(user?.dailyStoreVisits?.[todayAnalyticsKey()]);
const totalStoreVisitsFor = (user: any) => numberValue(user?.storeVisits || user?.stats?.visits);
const totalOrdersFor = (user: any) => numberValue(user?.totalOrders || user?.stats?.orders || user?.stats?.sales);
const runningAdCountFor = (user: any) => numberValue(user?.adStats?.active);
const reviewingAdCountFor = (user: any) => numberValue(user?.adStats?.reviewing);
const totalAdCountFor = (user: any) => numberValue(user?.adStats?.total);
const calculatedConversionRateFor = (user: any) => {
    const visits = totalStoreVisitsFor(user);
    const orders = totalOrdersFor(user);
    return visits > 0 && orders > 0 ? (orders / visits) * 100 : 0;
};
const visibleConversionRateFor = (user: any) => {
    const override = Number(user?.conversionRateOverride);
    return Number.isFinite(override) && override >= 0 ? override : calculatedConversionRateFor(user);
};
const emptyPaymentOverrides = () => ({
    bankName: "",
    bankAccount: "",
    bankSwift: "",
    paypalEmail: "",
    cashappTag: "",
    btcAddress: "",
    ethAddress: "",
    usdtAddress: "",
    extraCryptosText: "",
});
const paymentOverridesToForm = (overrides: any = {}) => ({
    bankName: overrides.bankName || "",
    bankAccount: overrides.bankAccount || "",
    bankSwift: overrides.bankSwift || "",
    paypalEmail: overrides.paypalEmail || "",
    cashappTag: overrides.cashappTag || "",
    btcAddress: overrides.btcAddress || "",
    ethAddress: overrides.ethAddress || "",
    usdtAddress: overrides.usdtAddress || "",
    extraCryptosText: Array.isArray(overrides.extraCryptos)
        ? overrides.extraCryptos.map((coin: any) => [coin.id || coin.ticker || coin.name || "", coin.address || "", coin.network || ""].join("|")).join("\n")
        : "",
});
const parseExtraCryptos = (text: string) => text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
        const [id = "", address = "", network = ""] = line.split("|").map(part => part.trim());
        return {
            id: id.toLowerCase(),
            ticker: id.toUpperCase(),
            name: id.toUpperCase(),
            address,
            network,
            enabled: true,
        };
    })
    .filter(coin => coin.id && coin.address);

// ─── City API helper ──────────────────────────────────────────────────────────
const allStoresFor = (user: any) => {
    const primaryProducts = Array.isArray(user?.storeProducts) ? user.storeProducts : [];
    const additionalStores = Array.isArray(user?.additionalStores) ? user.additionalStores : [];

    return [
        {
            id: "primary",
            storeName: user?.storeName || "Primary store",
            storeSlug: user?.storeSlug || "",
            storeViews: numberValue(user?.storeViews || user?.impressions || user?.stats?.views),
            storeVisits: numberValue(user?.storeVisits || user?.storeViews || user?.impressions || user?.stats?.views),
            products: primaryProducts,
        },
        ...additionalStores.map((store: any) => ({
            id: store?.id || store?.storeSlug || "store",
            storeName: store?.storeName || "Additional store",
            storeSlug: store?.storeSlug || "",
            storeViews: numberValue(store?.storeViews || store?.impressions),
            storeVisits: numberValue(store?.storeVisits),
            products: Array.isArray(store?.storeProducts) ? store.storeProducts : [],
        })),
    ];
};

const allStoreProductsFor = (user: any) => allStoresFor(user).flatMap((store: any) => {
    const products = Array.isArray(store?.products) ? store.products : [];
    return products.map((product: any, index: number) => ({
        ...product,
        _storeId: store?.id || "store",
        _storeName: store?.storeName || "Additional store",
        _selectionId: `${store?.id || "store"}:${product?.id || product?.name || index}`,
    }));
});
const formatTimelineDate = (value: any) => {
    const date = value?.toDate ? value.toDate() : value ? new Date(value) : null;
    return date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString() : "Recent";
};
const buildActivityTimelineFor = (user: any, orders: any[] = []) => {
    const stores = allStoresFor(user);
    const products = allStoreProductsFor(user);
    const timeline = [
        { title: "Account created", detail: user?.email || user?.displayName || "User joined Shoplinea", date: formatTimelineDate(user?.createdAt), tone: "blue" },
        ...(user?.plan || user?.planName ? [{ title: "Plan activated", detail: user?.planName || user?.plan, date: formatTimelineDate(user?.subscriptionActivatedAt || user?.updatedAt), tone: "emerald" }] : []),
        ...(stores.length > 0 ? [{ title: "Store created", detail: `${stores.length} store(s): ${stores.map((store: any) => store.storeName).join(", ")}`, date: formatTimelineDate(user?.updatedAt), tone: "violet" }] : []),
        ...(products.length > 0 ? [{ title: "Products added", detail: `${products.length} product(s) across stores`, date: formatTimelineDate(user?.updatedAt), tone: "amber" }] : []),
        ...(Number(user?.walletBalance || user?.adWalletBalance || 0) > 0 ? [{ title: "Payment submitted", detail: `Wallet activity ${money(Number(user?.walletBalance || user?.adWalletBalance || 0))}`, date: formatTimelineDate(user?.updatedAt), tone: "emerald" }] : []),
        ...(Array.isArray(user?.supportTickets) && user.supportTickets.length > 0 ? [{ title: "Support message", detail: `${user.supportTickets.length} support conversation(s)`, date: formatTimelineDate(user?.lastSupportAt || user?.updatedAt), tone: "rose" }] : []),
        ...(orders.length > 0 ? [{ title: "Order received", detail: `${orders.length} order(s), latest #${String(orders[0]?.id || "").slice(0, 8)}`, date: formatTimelineDate(orders[0]?.createdAt), tone: "blue" }] : []),
    ];
    return timeline.slice(0, 8);
};

const cityCache: Record<string, string[]> = {};
async function fetchCitiesForCountry(country: string): Promise<string[]> {
    const key = country.trim().toLowerCase();
    if (cityCache[key]) return cityCache[key];
    try {
        const res = await fetch("https://countriesnow.space/api/v0.1/countries/cities", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ country: country.trim() }),
        });
        const json = await res.json();
        if (!json.error && Array.isArray(json.data) && json.data.length > 0) {
            cityCache[key] = json.data;
            return json.data;
        }
    } catch { /* fall through */ }
    return [];
}

export default function UserMatrixPage() {
    const [users, setUsers] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState("");
    const [isAdmin, setIsAdmin] = useState<boolean | null>(null);

    // Individual User Management
    const [selectedUser, setSelectedUser] = useState<any>(null);
    const [userOrders, setUserOrders] = useState<any[]>([]);
    const [userTransactions, setUserTransactions] = useState<any[]>([]);
    const [userProducts, setUserProducts] = useState<any[]>([]);
    const [loadingDetails, setLoadingDetails] = useState(false);
    const [boostingSales, setBoostingSales] = useState(false);
    const [transactionProcessingId, setTransactionProcessingId] = useState<string | null>(null);
    const [manualPaymentType, setManualPaymentType] = useState("deposit");
    const [manualPaymentAmount, setManualPaymentAmount] = useState("");
    const [manualPaymentMethod, setManualPaymentMethod] = useState("Account credit");
    const [manualPaymentReference, setManualPaymentReference] = useState("");
    const [manualPaymentNote, setManualPaymentNote] = useState("");
    const [manualPaymentPlanId, setManualPaymentPlanId] = useState(ADMIN_PAYMENT_PLANS[0].id);
    const [manualPaymentSaving, setManualPaymentSaving] = useState(false);
    const [deductionBalanceType, setDeductionBalanceType] = useState<"payoutBalance" | "walletBalance" | "adWalletBalance">("payoutBalance");
    const [deductionAmount, setDeductionAmount] = useState("");
    const [deductionReason, setDeductionReason] = useState("");
    const [deductionReference, setDeductionReference] = useState("");
    const [deductionSaving, setDeductionSaving] = useState(false);
    const [quickPlanId, setQuickPlanId] = useState(ADMIN_PAYMENT_PLANS[0].id);
    const [activatingPlan, setActivatingPlan] = useState(false);
    const [userCustomStoreRequests, setUserCustomStoreRequests] = useState<any[]>([]);
    const [lockSavingField, setLockSavingField] = useState<string | null>(null);
    const [withdrawalMinInput, setWithdrawalMinInput] = useState("");
    const [withdrawalDayInput, setWithdrawalDayInput] = useState("");
    const [savingWithdrawalDay, setSavingWithdrawalDay] = useState(false);
    const [withdrawalCodeInput, setWithdrawalCodeInput] = useState("");
    const [savingWithdrawalMin, setSavingWithdrawalMin] = useState(false);
    const [savingWithdrawalCode, setSavingWithdrawalCode] = useState(false);
    const [conversionRateInput, setConversionRateInput] = useState("");
    const [savingConversionRate, setSavingConversionRate] = useState(false);
    const [paymentOverrides, setPaymentOverrides] = useState(emptyPaymentOverrides());
    const [savingPaymentOverrides, setSavingPaymentOverrides] = useState(false);

    // Role Management
    const [roleSaving, setRoleSaving] = useState(false);
    const [roleSwitchTarget, setRoleSwitchTarget] = useState<string | null>(null);
    const [roleChangeInput, setRoleChangeInput] = useState("reseller");
    const changeUserRole = async (userId: string, nextRole: string) => {
        if (roleSaving) return;
        const roleLabel = nextRole === "reseller" ? "reseller" : "supplier";
        if (!confirm(`Are you sure you want to change this user's role to ${roleLabel.toUpperCase()}? Their dashboard will update the next time they sign in.`)) return;
        setRoleSaving(true);
        setRoleSwitchTarget(userId);
        try {
            const updates: Record<string, any> = {
                role: nextRole,
                updatedAt: new Date().toISOString(),
            };
            // Clear supplier-specific application state when switching away from supplier.
            if (nextRole === "reseller") {
                updates.status = "";
                // Make sure the converted user gets a usable storefront slug.
                const userDoc = await getDoc(doc(db, "users", userId));
                const current = userDoc.exists() ? userDoc.data() : {};
                if (!current?.storeSlug) {
                    const { makeLegacyStoreSlug } = await import("@/lib/site");
                    updates.storeSlug = makeLegacyStoreSlug(userId, current?.storeName || current?.displayName, "store");
                }
            }
            await updateDoc(doc(db, "users", userId), updates);
            const updated = { ...selectedUser, ...updates };
            setSelectedUser((prev: any) => prev && prev.id === userId ? { ...prev, ...updates } : prev);
            setUsers(prev => prev.map(user => user.id === userId ? { ...user, ...updates } : user));
            toast.success(`User is now a ${roleLabel}.`);
        } catch (err) {
            console.error(err);
            toast.error("Failed to update user role.");
        } finally {
            setRoleSaving(false);
            setRoleSwitchTarget(null);
        }
    };

    // Sales Simulator
    const [simLocations, setSimLocations] = useState<{ country: string; count: string }[]>([{ country: "United States", count: "10" }]);
    const [selectedSimProducts, setSelectedSimProducts] = useState<string[]>([]);
    const [salesTargetStoreId, setSalesTargetStoreId] = useState("all");
    const [simOrderDate, setSimOrderDate] = useState<"today" | "yesterday">("today");
    const addSimLocation = () => setSimLocations(prev => [...prev, { country: "", count: "5" }]);
    const removeSimLocation = (i: number) => setSimLocations(prev => prev.filter((_, idx) => idx !== i));
    const updateSimLocation = (i: number, field: 'country' | 'count', val: string) =>
        setSimLocations(prev => prev.map((l, idx) => idx === i ? { ...l, [field]: val } : l));

    // Store Booster
    const [storeBoostViews, setStoreBoostViews] = useState("5000");
    const [storeBoostVisits, setStoreBoostVisits] = useState("1500");
    const [boostTargetStoreId, setBoostTargetStoreId] = useState("all");
    const [boostingStore, setBoostingStore] = useState(false);
    const [growthSaving, setGrowthSaving] = useState(false);
    const [growthRunning, setGrowthRunning] = useState(false);
    const [growthAutomation, setGrowthAutomation] = useState({
        enabled: false,
        frequency: "hourly",
        targetStoreId: "all",
        viewsMin: "200",
        viewsMax: "500",
        visitsMin: "38",
        visitsMax: "50",
        salesMin: "2",
        salesMax: "5",
        country: "United States",
    });

    // Email Module
    const [adminTemplate, setAdminTemplate] = useState("custom");
    const [adminSubject, setAdminSubject] = useState("");
    const [adminBody, setAdminBody] = useState("");
    const [adminSending, setAdminSending] = useState(false);

    const fetchUsers = async () => {
        try {
            const q = query(collection(db, "users"), orderBy("createdAt", "desc"));
            const snap = await getDocs(q);
            const usersList = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
            setUsers(usersList);
            setLoading(false);

            const [ordersSnap, campaignsSnap] = await Promise.all([
                getDocs(collection(db, "orders")),
                getDocs(collection(db, "campaigns")),
            ]);
            const salesByUser: Record<string, { totalSales: number; totalProfit: number; totalOrders: number }> = {};
            const adsByUser: Record<string, { total: number; active: number; reviewing: number; completed: number }> = {};
            const zenadByUser: Record<string, { views: number; visits: number; sales: number }> = {};

            ordersSnap.docs.forEach(orderDoc => {
                const order = orderDoc.data();
                const userId = order.resellerId;
                if (!userId) return;
                if (!salesByUser[userId]) salesByUser[userId] = { totalSales: 0, totalProfit: 0, totalOrders: 0 };
                salesByUser[userId].totalSales += Number(order.resellPrice || order.totalAmount || 0);
                salesByUser[userId].totalProfit += Number(order.resellerProfit || 0);
                salesByUser[userId].totalOrders += 1;
            });
            campaignsSnap.docs.forEach(campaignDoc => {
                const campaign = campaignDoc.data();
                const userId = campaign.sellerId || campaign.userId;
                if (!userId) return;
                if (!adsByUser[userId]) adsByUser[userId] = { total: 0, active: 0, reviewing: 0, completed: 0 };
                const status = String(campaign.status || "").toLowerCase();
                adsByUser[userId].total += 1;
                if (status === "active") adsByUser[userId].active += 1;
                if (status === "reviewing" || status === "scheduled") adsByUser[userId].reviewing += 1;
                if (status === "completed") adsByUser[userId].completed += 1;
                if (campaign.provider === "zenad_ai") {
                    if (!zenadByUser[userId]) zenadByUser[userId] = { views: 0, visits: 0, sales: 0 };
                    zenadByUser[userId].views += numberValue(campaign.zenadAdded?.views);
                    zenadByUser[userId].visits += numberValue(campaign.zenadAdded?.visits);
                    zenadByUser[userId].sales += numberValue(campaign.zenadAdded?.sales);
                }
            });

            setUsers(usersList.map(user => ({
                ...user,
                totalSales: salesByUser[user.id]?.totalSales || 0,
                totalProfit: salesByUser[user.id]?.totalProfit || 0,
                totalOrders: salesByUser[user.id]?.totalOrders || 0,
                adStats: adsByUser[user.id] || { total: 0, active: 0, reviewing: 0, completed: 0 },
                zenadMetrics: zenadByUser[user.id] || { views: 0, visits: 0, sales: 0 },
            })));
        } catch (err) {
            console.error(err);
            toast.error("Failed to fetch user database.");
            setLoading(false);
        } finally {
            setLoading(false);
        }
    };

    const fetchUserDetails = async (user: any) => {
        setLoadingDetails(true);
        setSelectedUser(user);
        setDeductionBalanceType("walletBalance");
        setDeductionAmount("");
        setDeductionReason("");
        setWithdrawalMinInput(String(Number(user.withdrawalMinLimit ?? DEFAULT_WITHDRAWAL_MIN_LIMIT)));
        setWithdrawalDayInput(user.withdrawalDay == null ? "" : String(normalizeWithdrawalDay(user.withdrawalDay)));
        setWithdrawalCodeInput(String(user.withdrawalCode || ""));
        setConversionRateInput(user.conversionRateOverride === undefined || user.conversionRateOverride === null ? "" : String(user.conversionRateOverride));
        setPaymentOverrides(paymentOverridesToForm(user.paymentAddressOverrides));
        // Pre-select all store products for the simulator
        setSalesTargetStoreId("all");
        setBoostTargetStoreId("all");
        setGrowthAutomation({
            enabled: !!user.growthAutomation?.enabled,
            frequency: user.growthAutomation?.frequency || "hourly",
            targetStoreId: user.growthAutomation?.targetStoreId || "all",
            viewsMin: String(user.growthAutomation?.viewsMin ?? 200),
            viewsMax: String(user.growthAutomation?.viewsMax ?? 500),
            visitsMin: String(user.growthAutomation?.visitsMin ?? 38),
            visitsMax: String(user.growthAutomation?.visitsMax ?? 50),
            salesMin: String(user.growthAutomation?.salesMin ?? 2),
            salesMax: String(user.growthAutomation?.salesMax ?? 5),
            country: user.growthAutomation?.country || "United States",
        });
        setSelectedSimProducts(allStoreProductsFor(user).map((p: any) => p._selectionId));
        setSimLocations([{ country: "United States", count: "10" }]);
        setSimOrderDate("today");
        try {
            // Fetch Pending Transactions
            const transSnap = await getDocs(query(
                collection(db, "transactions"),
                where("userId", "==", user.id),
                where("status", "==", "pending")
            ));
            setUserTransactions(transSnap.docs.map(d => ({ id: d.id, ...d.data() })));

            // Fetch User Orders (Products in store/history)
            const ordersSnap = await getDocs(query(
                collection(db, "orders"),
                where("resellerId", "==", user.id),
                orderBy("createdAt", "desc")
            ));
            const orders = ordersSnap.docs.map(d => ({ id: d.id, ...d.data() }));
            const campaignsSnap = await getDocs(query(
                collection(db, "campaigns"),
                where("sellerId", "==", user.id),
                orderBy("createdAt", "desc")
            ));
            const campaigns = campaignsSnap.docs.map(d => ({ id: d.id, ...d.data() } as {
                id: string;
                provider?: unknown;
                status?: unknown;
                zenadAdded?: unknown;
                [key: string]: unknown;
            }));
            const adStats = campaigns.reduce((summary, campaign: any) => {
                const status = String(campaign.status || "").toLowerCase();
                summary.total += 1;
                if (status === "active") summary.active += 1;
                if (status === "reviewing" || status === "scheduled") summary.reviewing += 1;
                if (status === "completed") summary.completed += 1;
                return summary;
            }, { total: 0, active: 0, reviewing: 0, completed: 0 });
            const salesSummary = orders.reduce((summary, order: any) => ({
                totalSales: summary.totalSales + Number(order.resellPrice || order.totalAmount || 0),
                totalProfit: summary.totalProfit + Number(order.resellerProfit || 0),
                totalOrders: summary.totalOrders + 1,
            }), { totalSales: 0, totalProfit: 0, totalOrders: 0 });
            const zenadMetrics = campaigns.reduce((summary, campaign) => {
                if (campaign.provider !== "zenad_ai") return summary;
                const added = campaign.zenadAdded && typeof campaign.zenadAdded === "object"
                    ? campaign.zenadAdded as Record<string, unknown>
                    : {};
                summary.views += numberValue(added.views);
                summary.visits += numberValue(added.visits);
                summary.sales += numberValue(added.sales);
                return summary;
            }, { views: 0, visits: 0, sales: 0 });
            setUserOrders(orders);
            setSelectedUser((prev: any) => prev ? { ...prev, ...salesSummary, adStats, zenadMetrics, adCampaigns: campaigns.slice(0, 5) } : prev);

            // Extract unique products from orders for "View Products"
            const products = ordersSnap.docs.map(d => ({ id: d.data().productId, name: d.data().productName }));
            const uniqueProducts = Array.from(new Set(products.map(p => p.id)))
                .map(id => products.find(p => p.id === id));
            setUserProducts(uniqueProducts);

            const customStoreSnap = await getDocs(query(
                collection(db, "custom_store_requests"),
                where("userId", "==", user.id),
                orderBy("createdAt", "desc")
            ));
            setUserCustomStoreRequests(customStoreSnap.docs.map(d => ({ id: d.id, ...d.data() })));

        } catch (err) {
            console.error(err);
            toast.error("Failed to fetch merchant details.");
        } finally {
            setLoadingDetails(false);
        }
    };

    // 100 first names × 100 last names = 10,000 unique buyer identities
    const FIRST_NAMES = [
        "Liam","Emma","Noah","Olivia","James","Sophia","Oliver","Ava","Ethan","Isabella",
        "Lucas","Mia","Mason","Charlotte","Logan","Amelia","Aiden","Harper","Jack","Evelyn",
        "Carter","Abigail","Sebastian","Emily","Owen","Ella","Caleb","Elizabeth","Ryan","Camila",
        "Nathan","Luna","Wyatt","Sofia","Luke","Avery","Isaiah","Mila","Gabriel","Aria",
        "Benjamin","Scarlett","Elijah","Penelope","Julian","Layla","Adrian","Chloe","Levi","Victoria",
        "Aaron","Madison","Charles","Eleanor","Thomas","Grace","Jaxon","Nora","Kai","Riley",
        "Hunter","Zoey","Dominic","Hannah","Jordan","Lily","Ian","Aubrey","Carson","Lillian",
        "Axel","Addison","Adam","Ellie","Miles","Stella","Asher","Natalie","Xavier","Zoe",
        "Mateo","Leah","Nolan","Hazel","Ezra","Violet","Leo","Aurora","Micah","Savannah",
        "Max","Audrey","Finn","Brooklyn","Tobias","Bella","Remi","Claire","Zach","Skylar"
    ];
    const LAST_NAMES = [
        "Smith","Johnson","Williams","Brown","Jones","Garcia","Miller","Davis","Wilson","Taylor",
        "Anderson","Thomas","Jackson","White","Harris","Martin","Thompson","Moore","Young","Allen",
        "King","Wright","Scott","Torres","Nguyen","Hill","Flores","Green","Adams","Nelson",
        "Baker","Hall","Rivera","Campbell","Mitchell","Carter","Roberts","Gomez","Phillips","Evans",
        "Turner","Diaz","Parker","Cruz","Edwards","Collins","Reyes","Stewart","Morris","Morales",
        "Murphy","Cook","Rogers","Gutierrez","Ortiz","Morgan","Cooper","Peterson","Bailey","Reed",
        "Kelly","Howard","Ramos","Kim","Cox","Ward","Richardson","Watson","Brooks","Chavez",
        "Wood","James","Bennett","Gray","Mendoza","Ruiz","Hughes","Price","Alvarez","Castillo",
        "Sanders","Patel","Myers","Long","Ross","Foster","Jimenez","Powell","Jenkins","Perry",
        "Russell","Sullivan","Bell","Coleman","Butler","Henderson","Barnes","Gonzalez","Fisher","Simmons"
    ];

    const handleBoostSales = async () => {
        const storeProds = allStoreProductsFor(selectedUser).filter((p: any) =>
            selectedSimProducts.includes(p._selectionId) &&
            (salesTargetStoreId === "all" || p._storeId === salesTargetStoreId)
        );
        if (!selectedUser || storeProds.length === 0) {
            toast.error("Select at least one product to simulate orders for.");
            return;
        }

        const validLocations = simLocations
            .map(loc => ({ country: loc.country.trim(), count: Math.max(0, Math.trunc(Number(loc.count || "0"))) }))
            .filter(loc => loc.country && loc.count > 0);

        if (validLocations.length === 0) {
            toast.error("Add at least one location with an order count.");
            return;
        }

        setBoostingSales(true);
        try {
            // Pre-fetch cities for all locations.
            const locCities: Record<string, string[]> = {};
            await Promise.all(validLocations.map(async loc => {
                locCities[loc.country] = await fetchCitiesForCountry(loc.country);
            }));

            const usedNames = new Set<string>();
            const getUniqueName = (): string => {
                for (let attempt = 0; attempt < 500; attempt++) {
                    const first = FIRST_NAMES[Math.floor(Math.random() * FIRST_NAMES.length)];
                    const last = LAST_NAMES[Math.floor(Math.random() * LAST_NAMES.length)];
                    const name = `${first} ${last}`;
                    if (!usedNames.has(name)) { usedNames.add(name); return name; }
                }
                const fallbackName = `${FIRST_NAMES[Math.floor(Math.random() * FIRST_NAMES.length)]} ${LAST_NAMES[Math.floor(Math.random() * LAST_NAMES.length)]} ${Math.floor(Math.random() * 99)}`;
                usedNames.add(fallbackName);
                return fallbackName;
            };
            const getOrderDate = () => {
                const start = new Date();
                if (simOrderDate === "yesterday") start.setDate(start.getDate() - 1);
                start.setHours(0, 0, 0, 0);
                const end = simOrderDate === "today" ? new Date() : new Date(start.getTime() + 86399000);
                const span = Math.max(1, end.getTime() - start.getTime());
                return new Date(start.getTime() + Math.floor(Math.random() * span));
            };
            const makeBuyer = (orderNumber: number) => {
                const name = getUniqueName();
                const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, ".").replace(/^\.+|\.+$/g, "");
                return {
                    id: `sim-${selectedUser.id}-${Date.now()}-${orderNumber}`,
                    name,
                    email: `${slug}.${orderNumber}@buyer.shoplinea.local`,
                };
            };

            const orderPromises: Promise<any>[] = [];
            let totalPayout = 0;

            for (const loc of validLocations) {
                const cities = locCities[loc.country] || [];
                for (let i = 0; i < loc.count; i++) {
                    const product = storeProds[Math.floor(Math.random() * storeProds.length)];
                    const profit = (product.resellPrice || 0) - (product.price || 0);
                    const payout = profit > 0 ? profit : (product.price || 0) * 0.3;
                    const orderNumber = orderPromises.length + 1;
                    const buyer = makeBuyer(orderNumber);
                    const createdAt = getOrderDate();
                    const randomCity = cities.length > 0 ? cities[Math.floor(Math.random() * cities.length)] : null;

                    orderPromises.push(addDoc(collection(db, "orders"), {
                        resellerId: selectedUser.id,
                        customerId: buyer.id,
                        customerName: buyer.name,
                        customerEmail: buyer.email,
                        customerCountry: loc.country,
                        ...(randomCity ? { customerCity: randomCity } : {}),
                        productId: product.id,
                        productName: product.name,
                        storeId: product._storeId,
                        storeName: product._storeName,
                        resellPrice: product.resellPrice || product.price || 0,
                        resellerProfit: payout,
                        status: 'shipped',
                        createdAt
                    }));

                    totalPayout += payout;
                }
            }

            await Promise.all(orderPromises);
            if (totalPayout > 0) {
                await updateDoc(doc(db, "users", selectedUser.id), {
                    pendingPayout: increment(totalPayout)
                });
            }

            toast.success(`Injected ${orderPromises.length} orders across ${validLocations.length} location(s)!`);
            fetchUserDetails(selectedUser);
        } catch (err) {
            console.error(err);
            toast.error("Simulation failed.");
        } finally {
            setBoostingSales(false);
        }
    };

    const handleBoostStore = async () => {
        if (!selectedUser) return;
        setBoostingStore(true);
        try {
            const views = Number(storeBoostViews) || 0;
            const visits = Number(storeBoostVisits) || 0;
            const dateKey = todayAnalyticsKey();
            const updates: Record<string, any> = {};
            const additionalStores = Array.isArray(selectedUser.additionalStores) ? selectedUser.additionalStores : [];
            const targetAllStores = boostTargetStoreId === "all";
            const selectedAdditionalStores = additionalStores.filter((store: any) =>
                targetAllStores || store?.id === boostTargetStoreId || store?.storeSlug === boostTargetStoreId
            );
            const accountStoreMultiplier = targetAllStores ? 1 + additionalStores.length : 1;
            const accountViews = views * accountStoreMultiplier;
            const accountVisits = visits * accountStoreMultiplier;
            if (views) {
                updates.storeViews = increment(accountViews);
                updates.impressions = increment(accountViews);
                updates["stats.views"] = increment(accountViews);
                updates[`dailyStoreViews.${dateKey}`] = increment(accountViews);
            }
            if (visits) {
                updates.storeVisits = increment(accountVisits);
                updates[`dailyStoreVisits.${dateKey}`] = increment(accountVisits);
            }
            if (additionalStores.length > 0 && (views > 0 || visits > 0)) {
                updates.additionalStores = additionalStores.map((store: any) => ({
                    ...store,
                    ...((boostTargetStoreId === "all" || store?.id === boostTargetStoreId || store?.storeSlug === boostTargetStoreId) ? {
                        storeViews: numberValue(store?.storeViews) + views,
                        impressions: numberValue(store?.impressions) + views,
                        storeVisits: numberValue(store?.storeVisits) + visits,
                    } : {}),
                    dailyStoreViews: {
                        ...(store?.dailyStoreViews || {}),
                        [dateKey]: numberValue(store?.dailyStoreViews?.[dateKey]) + ((boostTargetStoreId === "all" || store?.id === boostTargetStoreId || store?.storeSlug === boostTargetStoreId) ? views : 0),
                    },
                    dailyStoreVisits: {
                        ...(store?.dailyStoreVisits || {}),
                        [dateKey]: numberValue(store?.dailyStoreVisits?.[dateKey]) + ((boostTargetStoreId === "all" || store?.id === boostTargetStoreId || store?.storeSlug === boostTargetStoreId) ? visits : 0),
                    },
                    updatedAt: new Date().toISOString(),
                }));
            }
            // Distribute views across products from the primary store and all additional stores.
            const prods: any[] = allStoreProductsFor(selectedUser).filter((product: any) =>
                boostTargetStoreId === "all" || product._storeId === boostTargetStoreId
            );
            if (prods.length > 0 && views > 0) {
                // Random weights so distribution looks natural
                const weights = prods.map(() => Math.random());
                const weightSum = weights.reduce((s, w) => s + w, 0);
                let distributed = 0;
                prods.forEach((p: any, i: number) => {
                    if (!p?.id) return;
                    const share = i === prods.length - 1
                        ? views - distributed  // last one gets remainder
                        : Math.round((weights[i] / weightSum) * views);
                    updates[`productViews.${p.id}`] = increment(share);
                    distributed += share;
                });
            }
            await updateDoc(doc(db, "users", selectedUser.id), updates);
            const refreshedUser = await getDoc(doc(db, "users", selectedUser.id));
            if (refreshedUser.exists()) {
                const nextUser = { id: selectedUser.id, ...refreshedUser.data() };
                setSelectedUser(nextUser);
                setUsers(prev => prev.map(user => user.id === selectedUser.id ? { ...user, ...nextUser } : user));
            }
            const storeCount = targetAllStores ? 1 + additionalStores.length : Math.max(1, selectedAdditionalStores.length || 1);
            toast.success(`Injected ${views.toLocaleString()} views + ${visits.toLocaleString()} visits across ${storeCount} store(s) and ${prods.length} product(s)!`);
        } catch (err) {
            console.error(err);
            toast.error("Store boost failed.");
        } finally {
            setBoostingStore(false);
        }
    };

    const saveGrowthAutomation = async () => {
        if (!selectedUser) return;
        setGrowthSaving(true);
        try {
            const payload = {
                enabled: !!growthAutomation.enabled,
                frequency: growthAutomation.frequency,
                targetStoreId: growthAutomation.targetStoreId,
                viewsMin: Math.max(0, Number(growthAutomation.viewsMin) || 0),
                viewsMax: Math.max(0, Number(growthAutomation.viewsMax) || 0),
                visitsMin: Math.max(0, Number(growthAutomation.visitsMin) || 0),
                visitsMax: Math.max(0, Number(growthAutomation.visitsMax) || 0),
                salesMin: Math.max(0, Number(growthAutomation.salesMin) || 0),
                salesMax: Math.max(0, Number(growthAutomation.salesMax) || 0),
                country: growthAutomation.country.trim() || "United States",
                updatedAt: new Date().toISOString(),
            };
            await updateDoc(doc(db, "users", selectedUser.id), {
                growthAutomation: payload,
                updatedAt: new Date().toISOString(),
            });
            const nextUser = { ...selectedUser, growthAutomation: payload };
            setSelectedUser(nextUser);
            setUsers(prev => prev.map(user => user.id === selectedUser.id ? { ...user, growthAutomation: payload } : user));
            toast.success("Growth automation settings saved.");
        } catch (error) {
            console.error(error);
            toast.error("Could not save growth automation.");
        } finally {
            setGrowthSaving(false);
        }
    };

    const runGrowthAutomationStep = async () => {
        if (!selectedUser) return;
        setGrowthRunning(true);
        try {
            await saveGrowthAutomation();
            const response = await fetch("/api/admin/growth-automation", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ userId: selectedUser.id, force: true }),
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data?.error || "Automation run failed.");
            await fetchUserDetails(selectedUser);
            toast.success(`Growth automation ran for ${data.processed || 0} user(s).`);
        } catch (error) {
            console.error(error);
            toast.error(error instanceof Error ? error.message : "Automation run failed.");
        } finally {
            setGrowthRunning(false);
        }
    };

    const handleSendCustomEmail = async () => {
        if (!selectedUser || !selectedUser.email) {
            toast.error("User does not have a valid email.");
            return;
        }
        if (!adminSubject || !adminBody) {
            toast.error("Please fill in both subject and body.");
            return;
        }
        setAdminSending(true);
        try {
            const res = await fetch("/api/send-email", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    type: "custom",
                    to: selectedUser.email,
                    from: "Shoplinea Support <support@shoplinea.shop>",
                    data: {
                        subject: adminSubject,
                        html: adminBody
                    }
                })
            });
            if (res.ok) {
                toast.success("Official Notification dispatched successfully.");
                setAdminSubject("");
                setAdminBody("");
            } else {
                toast.error("Failed to route mail to user.");
            }
        } catch (err) {
            console.error(err);
            toast.error("Mail network failure.");
        } finally {
            setAdminSending(false);
        }
    };

    const sendTransactionStatusEmail = async (user: any, subject: string, body: string) => {
        if (!user?.email) return;
        await fetch("/api/send-email", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                type: "custom",
                to: user.email,
                data: { subject, html: body }
            })
        });
    };

    const buildManualPaymentDescription = (type: string, planName?: string) => {
        if (type === "ad_deposit") return "Ad wallet payment received";
        if (type === "subscription_payment") return `Subscription payment received${planName ? ` for ${planName}` : ""}`;
        if (type === "earning") return "Earnings balance credited";
        return "Wallet payment received";
    };

    const resetManualPaymentForm = () => {
        setManualPaymentAmount("");
        setManualPaymentReference("");
        setManualPaymentNote("");
        setManualPaymentMethod("Account credit");
        setManualPaymentType("deposit");
        setManualPaymentPlanId(ADMIN_PAYMENT_PLANS[0].id);
    };

    const handleRecordManualPayment = async () => {
        if (!selectedUser) return;
        const amount = Number(manualPaymentAmount);
        if (!Number.isFinite(amount) || amount <= 0) {
            toast.error("Enter a valid payment amount.");
            return;
        }

        setManualPaymentSaving(true);
        try {
            const selectedPlan = ADMIN_PAYMENT_PLANS.find(plan => plan.id === manualPaymentPlanId) || ADMIN_PAYMENT_PLANS[0];
            const type = manualPaymentType;
            const userUpdates: Record<string, unknown> = { updatedAt: serverTimestamp() };

            if (type === "deposit") {
                userUpdates.walletBalance = increment(amount);
            } else if (type === "ad_deposit") {
                userUpdates.adWalletBalance = increment(amount);
            } else if (type === "earning") {
                userUpdates.payoutBalance = increment(amount);
            } else if (type === "subscription_payment") {
                userUpdates.plan = selectedPlan.id;
                userUpdates.planName = selectedPlan.name;
                userUpdates.aiCredits = increment(selectedPlan.aiCredits);
                userUpdates.adWalletBalance = increment(selectedPlan.adCredits);
                userUpdates.adsCreditBalance = increment(selectedPlan.adCredits);
                userUpdates.monthlyAdsCredit = selectedPlan.adCredits;
                userUpdates.maxStores = selectedPlan.maxStores;
                userUpdates.multipleStoresEnabled = selectedPlan.maxStores > 1;
                userUpdates.planStartDate = serverTimestamp();
                userUpdates.planExpiryDate = getPlanExpiryDate(selectedPlan.id);
            }

            await updateDoc(doc(db, "users", selectedUser.id), userUpdates);

            const description = buildManualPaymentDescription(type, selectedPlan.name);
            await addDoc(collection(db, "transactions"), {
                userId: selectedUser.id,
                userEmail: selectedUser.email || null,
                type,
                amount,
                status: "completed",
                method: manualPaymentMethod.trim() || "Account credit",
                reference: manualPaymentReference.trim() || `ADMIN-${Date.now()}`,
                description,
                note: manualPaymentNote.trim(),
                source: "admin_manual",
                createdBy: auth.currentUser?.uid || "admin",
                ...(type === "subscription_payment" ? {
                    planId: selectedPlan.id,
                    planName: selectedPlan.name,
                    aiCredits: selectedPlan.aiCredits,
                    adCredits: selectedPlan.adCredits,
                    maxStores: selectedPlan.maxStores,
                } : {}),
                createdAt: serverTimestamp(),
                approvedAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
            });

            await addDoc(collection(db, "notifications"), {
                userId: selectedUser.id,
                type: "payout",
                title: "Payment received",
                description: `${description}: $${amount.toLocaleString()}. Your balance has been updated.`,
                read: false,
                createdAt: serverTimestamp(),
            });

            await sendTransactionStatusEmail(
                selectedUser,
                "Payment Received - Balance Updated",
                `<p>Hello ${selectedUser.displayName || selectedUser.fullName || "Merchant"},</p>
                <p>We have received and recorded your payment.</p>
                <p><strong>Payment:</strong> ${description}</p>
                <p><strong>Amount:</strong> $${amount.toLocaleString()}</p>
                <p><strong>Status:</strong> Completed</p>
                <p>Your Shoplinea balance and payment history have been updated.</p>`
            );

            toast.success("Payment recorded, balance updated, and user notified.");
            resetManualPaymentForm();
            await fetchUsers();
            await fetchUserDetails(selectedUser);
        } catch (err) {
            console.error(err);
            toast.error("Failed to record payment.");
        } finally {
            setManualPaymentSaving(false);
        }
    };

    const handleDeductFunds = async () => {
        if (!selectedUser || deductionSaving) return;
        const amount = Number(deductionAmount);
        const reason = deductionReason.trim();
        const payoutDetails = deductionReference.trim();
        if (!selectedUser.email) {
            toast.error("This user has no email address, so the debit cannot be submitted.");
            return;
        }
        if (!Number.isFinite(amount) || amount <= 0 || Math.round(amount * 100) / 100 !== amount) {
            toast.error("Enter a valid amount with no more than two decimal places.");
            return;
        }
        if (!reason) {
            toast.error("Enter a reason for this deduction.");
            return;
        }

        const balanceLabels = {
            payoutBalance: "Available Payout Balance",
            walletBalance: "Buying Wallet",
            adWalletBalance: "Ads Budget",
        } as const;
        const balanceLabel = balanceLabels[deductionBalanceType];
        const currentBalance = numberValue(selectedUser[deductionBalanceType]);
        const balanceAfterPreview = Math.round((currentBalance - amount) * 100) / 100;
        if (!window.confirm(`Debit $${amount.toLocaleString()} from this user's ${balanceLabel}?\n\nReason: ${reason}${payoutDetails ? `\nPayout/reference details: ${payoutDetails}` : ""}\n\nCurrent balance: $${currentBalance.toLocaleString()}\nBalance after debit: $${balanceAfterPreview.toLocaleString()}`)) return;

        setDeductionSaving(true);
        try {
            const userRef = doc(db, "users", selectedUser.id);
            const transactionRef = doc(collection(db, "transactions"));
            const notificationRef = doc(collection(db, "notifications"));
            const adminUid = auth.currentUser?.uid;
            if (!adminUid) throw new Error("Your admin session has expired. Sign in again.");
            let remainingBalance = 0;

            await runTransaction(db, async (firestoreTransaction) => {
                const userSnapshot = await firestoreTransaction.get(userRef);
                if (!userSnapshot.exists()) throw new Error("This user account no longer exists.");

                const balanceBefore = numberValue(userSnapshot.data()[deductionBalanceType]);
                if (balanceBefore < amount) {
                    throw new Error(`Insufficient ${balanceLabel} balance. Current balance: $${balanceBefore.toLocaleString()}.`);
                }

                remainingBalance = Math.round((balanceBefore - amount) * 100) / 100;
                firestoreTransaction.update(userRef, {
                    [deductionBalanceType]: remainingBalance,
                    updatedAt: serverTimestamp(),
                });
                firestoreTransaction.set(transactionRef, {
                    userId: selectedUser.id,
                    userEmail: selectedUser.email || null,
                    type: "admin_deduction",
                    amount,
                    status: "completed",
                    method: "Account balance adjustment",
                    reference: `DEBIT-${transactionRef.id}`,
                    description: `Account debit from ${balanceLabel}: ${reason}${payoutDetails ? ` · Reference/details: ${payoutDetails}` : ""}`,
                    note: reason,
                    payoutDetails: payoutDetails || null,
                    balanceType: deductionBalanceType,
                    balanceLabel,
                    balanceBefore,
                    balanceAfter: remainingBalance,
                    source: "admin_deduction",
                    createdBy: adminUid,
                    createdAt: serverTimestamp(),
                    updatedAt: serverTimestamp(),
                });
                firestoreTransaction.set(notificationRef, {
                    userId: selectedUser.id,
                    type: "account_debit",
                    title: "Account balance debited",
                    description: `$${amount.toLocaleString()} was debited from your ${balanceLabel}. Reason: ${reason}${payoutDetails ? ` Details: ${payoutDetails}` : ""}`,
                    read: false,
                    createdAt: serverTimestamp(),
                });
            });

            setSelectedUser({ ...selectedUser, [deductionBalanceType]: remainingBalance });
            setUsers((previous) => previous.map((user) => user.id === selectedUser.id
                ? { ...user, [deductionBalanceType]: remainingBalance }
                : user));
            setDeductionAmount("");
            setDeductionReason("");
            setDeductionReference("");

            try {
                const emailResponse = await fetch("/api/send-email", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        type: "account-debit",
                        to: selectedUser.email,
                        data: {
                            userName: selectedUser.displayName || selectedUser.fullName || "Merchant",
                            amount,
                            accountLabel: balanceLabel,
                            reason,
                            payoutDetails,
                            reference: `DEBIT-${transactionRef.id}`,
                            balanceBefore: currentBalance,
                            balanceAfter: remainingBalance,
                        },
                    }),
                });
                if (!emailResponse.ok) throw new Error("Debit email request failed.");
                toast.success(`${money(amount)} debited from ${balanceLabel}; the user was notified by email.`);
            } catch (emailError) {
                console.error("Balance was debited, but the notification email failed:", emailError);
                toast.error(`${money(amount)} was debited and recorded, but the user email could not be sent.`);
            }
        } catch (error) {
            console.error("Admin balance deduction failed:", error);
            const message = error instanceof Error ? error.message : "Could not deduct funds.";
            const code = error && typeof error === "object" && "code" in error ? String(error.code).toLowerCase() : "";
            if (code === "resource-exhausted" || code === "quota-exceeded" || code === "auth/quota-exceeded" || /quota exceeded/i.test(message)) {
                toast.error("Firestore has reached this project's quota, so the debit was not saved. No balance was changed. Ask the Firebase project owner to check Firestore usage and billing, then retry.");
            } else {
                toast.error(message);
            }
        } finally {
            setDeductionSaving(false);
        }
    };

    const activateSubscriptionForSelectedUser = async () => {
        if (!selectedUser) return;
        const selectedPlan = getSubscriptionPlan(quickPlanId);
        if (!confirm(`Activate ${selectedPlan.name} for ${selectedUser.email || selectedUser.displayName || "this user"}?`)) return;

        setActivatingPlan(true);
        try {
            await updateDoc(doc(db, "users", selectedUser.id), {
                plan: selectedPlan.id,
                planName: selectedPlan.name,
                aiCredits: increment(selectedPlan.aiCredits),
                adWalletBalance: increment(selectedPlan.adCredits),
                adsCreditBalance: increment(selectedPlan.adCredits),
                monthlyAdsCredit: selectedPlan.adCredits,
                maxStores: selectedPlan.maxStores,
                multipleStoresEnabled: selectedPlan.maxStores > 1,
                customDomainEnabled: selectedPlan.id !== "pro_300",
                aiStoreBuilderEnabled: selectedPlan.id !== "pro_300",
                customStoreEnabled: ["venture_1200", "enterprise_5000"].includes(selectedPlan.id),
                planStartDate: serverTimestamp(),
                planExpiryDate: getPlanExpiryDate(selectedPlan.id),
                updatedAt: serverTimestamp(),
            });

            await addDoc(collection(db, "transactions"), {
                userId: selectedUser.id,
                userEmail: selectedUser.email || null,
                type: "subscription_activation",
                amount: selectedPlan.price,
                status: "completed",
                method: "Account activation",
                reference: `ADMIN-ACTIVATE-${Date.now()}`,
                description: `${selectedPlan.name} subscription activated`,
                source: "admin_subscription_activation",
                createdBy: auth.currentUser?.uid || "admin",
                planId: selectedPlan.id,
                planName: selectedPlan.name,
                aiCredits: selectedPlan.aiCredits,
                adCredits: selectedPlan.adCredits,
                maxStores: selectedPlan.maxStores,
                createdAt: serverTimestamp(),
                approvedAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
            });

            await addDoc(collection(db, "notifications"), {
                userId: selectedUser.id,
                type: "subscription",
                title: `${selectedPlan.name} activated`,
                description: `Your ${selectedPlan.name} subscription is active. AI store tools and plan benefits are now available.`,
                read: false,
                createdAt: serverTimestamp(),
            });

            toast.success(`${selectedPlan.name} activated.`);
            await fetchUsers();
            await fetchUserDetails({ ...selectedUser, plan: selectedPlan.id, planName: selectedPlan.name });
        } catch (err) {
            console.error(err);
            toast.error("Could not activate subscription.");
        } finally {
            setActivatingPlan(false);
        }
    };

    const handleApproveTransaction = async (transaction: any) => {
        if (!selectedUser) return;
        setTransactionProcessingId(transaction.id);
        try {
            const amount = Number(transaction.amount || 0);
            const creditAmount = transaction.type === "ad_deposit"
                ? Number(transaction.totalCredits || amount + (transaction.bonus || 0))
                : amount;

            if (transaction.type === "deposit") {
                await updateDoc(doc(db, "users", selectedUser.id), {
                    walletBalance: increment(creditAmount)
                });
            } else if (transaction.type === "ad_deposit") {
                await updateDoc(doc(db, "users", selectedUser.id), {
                    adWalletBalance: increment(creditAmount)
                });
            } else {
                toast.error("This transaction type is managed from another admin page.");
                return;
            }

            await updateDoc(doc(db, "transactions", transaction.id), {
                status: "completed",
                approvedAt: serverTimestamp(),
                updatedAt: serverTimestamp()
            });

            await sendTransactionStatusEmail(
                selectedUser,
                transaction.type === "ad_deposit" ? "Ad Wallet Deposit Approved" : "Wallet Deposit Approved",
                `<p>Hello ${selectedUser.displayName || selectedUser.fullName || "Merchant"},</p>
                <p>Your ${transaction.type === "ad_deposit" ? "ad wallet" : "wallet"} deposit has been approved.</p>
                <p><strong>Amount credited:</strong> $${creditAmount.toLocaleString()}</p>
                <p><strong>Status:</strong> Completed</p>`
            );

            toast.success("Transaction approved & email sent.");
            await fetchUsers();
            await fetchUserDetails(selectedUser);
        } catch (err) {
            console.error(err);
            toast.error("Failed to approve transaction.");
        } finally {
            setTransactionProcessingId(null);
        }
    };

    const handleRejectTransaction = async (transaction: any) => {
        if (!selectedUser) return;
        const reason = window.prompt("Enter the rejection reason. This will be emailed to the user:");
        const cleanReason = reason?.trim();
        if (!cleanReason) {
            toast.error("A rejection reason is required.");
            return;
        }

        setTransactionProcessingId(`reject-${transaction.id}`);
        try {
            await updateDoc(doc(db, "transactions", transaction.id), {
                status: "declined",
                declineReason: cleanReason,
                declinedAt: serverTimestamp(),
                updatedAt: serverTimestamp()
            });

            await sendTransactionStatusEmail(
                selectedUser,
                transaction.type === "ad_deposit" ? "Ad Wallet Deposit Rejected" : "Wallet Deposit Rejected",
                `<p>Hello ${selectedUser.displayName || selectedUser.fullName || "Merchant"},</p>
                <p>Your ${transaction.type === "ad_deposit" ? "ad wallet" : "wallet"} deposit request for <strong>$${Number(transaction.amount || 0).toLocaleString()}</strong> was rejected.</p>
                <p><strong>Reason:</strong> ${cleanReason}</p>
                <p>Please submit a new receipt after correcting the issue.</p>`
            );

            toast.success("Transaction rejected & email sent.");
            await fetchUserDetails(selectedUser);
        } catch (err) {
            console.error(err);
            toast.error("Failed to reject transaction.");
        } finally {
            setTransactionProcessingId(null);
        }
    };

    useEffect(() => {
        let unsubscribeCampaigns: (() => void) | null = null;
        const unsub = onAuthStateChanged(auth, async (u) => {
            unsubscribeCampaigns?.();
            unsubscribeCampaigns = null;
            if (u) {
                const { getDoc, doc } = await import("firebase/firestore");
                const userDoc = await getDoc(doc(db, "users", u.uid));
                if (userDoc.exists() && userDoc.data()?.isAdmin) {
                    setIsAdmin(true);
                    fetchUsers();
                    unsubscribeCampaigns = onSnapshot(
                        query(collection(db, "campaigns"), where("provider", "==", "zenad_ai")),
                        (snapshot) => {
                            const metricsByUser: Record<string, { views: number; visits: number; sales: number }> = {};
                            snapshot.docs.forEach((campaignDoc) => {
                                const campaign = campaignDoc.data();
                                const userId = typeof campaign.sellerId === "string" ? campaign.sellerId : "";
                                if (!userId) return;
                                const metrics = metricsByUser[userId] || { views: 0, visits: 0, sales: 0 };
                                metrics.views += numberValue(campaign.zenadAdded?.views);
                                metrics.visits += numberValue(campaign.zenadAdded?.visits);
                                metrics.sales += numberValue(campaign.zenadAdded?.sales);
                                metricsByUser[userId] = metrics;
                            });
                            const emptyMetrics = { views: 0, visits: 0, sales: 0 };
                            setUsers((current) => current.map((user) => ({
                                ...user,
                                zenadMetrics: metricsByUser[user.id] || emptyMetrics,
                            })));
                            setSelectedUser((current: Record<string, unknown> | null) => {
                                if (!current) return current;
                                const userId = typeof current.id === "string" ? current.id : "";
                                return { ...current, zenadMetrics: metricsByUser[userId] || emptyMetrics };
                            });
                        },
                        (error) => {
                            console.error("Live Zenad user metrics update failed:", error);
                            toast.error("Live Zenad user metrics are unavailable. Refresh to retry.");
                        },
                    );
                } else {
                    setIsAdmin(false);
                    if (typeof window !== 'undefined') window.location.href = '/admin/login';
                }
            } else {
                if (typeof window !== 'undefined') window.location.href = '/admin/login';
            }
        });
        return () => {
            unsub();
            unsubscribeCampaigns?.();
        };
    }, []);

    const toggleAdminStatus = async (userId: string, currentStatus: boolean) => {
        if (!confirm(`Are you sure you want to ${currentStatus ? 'REVOKE' : 'GRANT'} Admin access?`)) return;
        try {
            await updateDoc(doc(db, "users", userId), { isAdmin: !currentStatus });
            toast.success("Privileges updated successfully.");
            fetchUsers();
        } catch (err) {
            toast.error("Failed to update user privileges.");
        }
    };

    const deleteUserRecord = async (userId: string) => {
        if (!confirm("CRITICAL ACTION: Permanently delete this user record and all associated assets? This cannot be undone.")) return;
        toast.error("Feature restricted. Please contact central ops for database deletions.");
    };

    const toggleUserLock = async (field: string, label: string, currentStatus: boolean) => {
        if (!selectedUser) return;
        setLockSavingField(field);
        try {
            await updateDoc(doc(db, "users", selectedUser.id), {
                [field]: !currentStatus,
                updatedAt: serverTimestamp(),
            });
            const updatedUser = { ...selectedUser, [field]: !currentStatus };
            setSelectedUser(updatedUser);
            setUsers(prev => prev.map(user => user.id === selectedUser.id ? { ...user, [field]: !currentStatus } : user));
            toast.success(`${label} ${!currentStatus ? "locked" : "unlocked"}.`);
        } catch (err) {
            console.error(err);
            toast.error(`Failed to update ${label.toLowerCase()} lock.`);
        } finally {
            setLockSavingField(null);
        }
    };

    const saveWithdrawalMinLimit = async () => {
        if (!selectedUser) return;
        const nextLimit = Number(withdrawalMinInput);
        if (!Number.isFinite(nextLimit) || nextLimit < 0) {
            toast.error("Enter a valid withdrawal minimum.");
            return;
        }

        setSavingWithdrawalMin(true);
        try {
            await updateDoc(doc(db, "users", selectedUser.id), {
                withdrawalMinLimit: nextLimit,
                updatedAt: serverTimestamp(),
            });
            setSelectedUser((prev: any) => prev ? { ...prev, withdrawalMinLimit: nextLimit } : prev);
            setUsers(prev => prev.map(user => user.id === selectedUser.id ? { ...user, withdrawalMinLimit: nextLimit } : user));
            toast.success(`Withdrawal minimum set to ${money(nextLimit)}.`);
        } catch (err) {
            console.error(err);
            toast.error("Failed to update withdrawal minimum.");
        } finally {
            setSavingWithdrawalMin(false);
        }
    };

    const saveWithdrawalDay = async () => {
        if (!selectedUser) return;
        const nextDay = withdrawalDayInput === "" ? null : Number(withdrawalDayInput);
        if (nextDay !== null && (!Number.isInteger(nextDay) || nextDay < 1 || nextDay > 31)) {
            toast.error("Choose a withdrawal day from 1 to 31, or use the global schedule.");
            return;
        }

        setSavingWithdrawalDay(true);
        try {
            await updateDoc(doc(db, "users", selectedUser.id), {
                withdrawalDay: nextDay,
                withdrawalDayUpdatedAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
            });
            setSelectedUser({ ...selectedUser, withdrawalDay: nextDay });
            setUsers((previous) => previous.map((user) => user.id === selectedUser.id
                ? { ...user, withdrawalDay: nextDay }
                : user));
            toast.success(nextDay === null
                ? "This user now follows the global withdrawal date."
                : `This user's withdrawal date is set to day ${nextDay}.`);
        } catch (error) {
            console.error("Could not save per-user withdrawal schedule:", error);
            toast.error("Failed to update this user's withdrawal date.");
        } finally {
            setSavingWithdrawalDay(false);
        }
    };

    const generateWithdrawalCode = () => {
        const code = `WD-${Math.random().toString(36).slice(2, 6).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
        setWithdrawalCodeInput(code);
        return code;
    };

    const saveWithdrawalCode = async () => {
        if (!selectedUser) return;
        const nextCode = withdrawalCodeInput.trim().toUpperCase();
        if (nextCode.length < 6) {
            toast.error("Enter a withdrawal code with at least 6 characters.");
            return;
        }

        setSavingWithdrawalCode(true);
        try {
            await updateDoc(doc(db, "users", selectedUser.id), {
                withdrawalCode: nextCode,
                withdrawalCodeUpdatedAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
            });
            setSelectedUser((prev: any) => prev ? { ...prev, withdrawalCode: nextCode } : prev);
            setUsers(prev => prev.map(user => user.id === selectedUser.id ? { ...user, withdrawalCode: nextCode } : user));
            toast.success("Withdrawal verification code saved.");
        } catch (err) {
            console.error(err);
            toast.error("Failed to save withdrawal code.");
        } finally {
            setSavingWithdrawalCode(false);
        }
    };

    const saveConversionRateOverride = async () => {
        if (!selectedUser) return;
        const trimmed = conversionRateInput.trim();
        const updates: any = {
            updatedAt: serverTimestamp(),
        };
        let nextValue: number | null = null;

        if (trimmed) {
            const parsed = Number(trimmed);
            if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
                toast.error("Enter a conversion rate from 0 to 100.");
                return;
            }
            nextValue = parsed;
            updates.conversionRateOverride = parsed;
            updates.conversionRateEditedAt = serverTimestamp();
        } else {
            updates.conversionRateOverride = null;
            updates.conversionRateEditedAt = serverTimestamp();
        }

        setSavingConversionRate(true);
        try {
            await updateDoc(doc(db, "users", selectedUser.id), updates);
            setSelectedUser((prev: any) => prev ? { ...prev, conversionRateOverride: nextValue } : prev);
            setUsers(prev => prev.map(user => user.id === selectedUser.id ? { ...user, conversionRateOverride: nextValue } : user));
            toast.success(nextValue === null ? "Conversion rate returned to automatic calculation." : `Conversion rate set to ${formatPercent(nextValue)}.`);
        } catch (err) {
            console.error(err);
            toast.error("Failed to update conversion rate.");
        } finally {
            setSavingConversionRate(false);
        }
    };

    const savePaymentAddressOverrides = async () => {
        if (!selectedUser) return;
        const payload = {
            bankName: paymentOverrides.bankName.trim(),
            bankAccount: paymentOverrides.bankAccount.trim(),
            bankSwift: paymentOverrides.bankSwift.trim(),
            paypalEmail: paymentOverrides.paypalEmail.trim(),
            cashappTag: paymentOverrides.cashappTag.trim(),
            btcAddress: paymentOverrides.btcAddress.trim(),
            ethAddress: paymentOverrides.ethAddress.trim(),
            usdtAddress: paymentOverrides.usdtAddress.trim(),
            extraCryptos: parseExtraCryptos(paymentOverrides.extraCryptosText),
            updatedAt: new Date().toISOString(),
        };
        const hasAny = Object.entries(payload).some(([key, value]) => {
            if (key === "updatedAt") return false;
            if (Array.isArray(value)) return value.length > 0;
            return String(value || "").trim() !== "";
        });

        setSavingPaymentOverrides(true);
        try {
            await updateDoc(doc(db, "users", selectedUser.id), {
                paymentAddressOverrides: hasAny ? payload : null,
                updatedAt: serverTimestamp(),
            });
            const nextUser = { ...selectedUser, paymentAddressOverrides: hasAny ? payload : null };
            setSelectedUser(nextUser);
            setUsers(prev => prev.map(user => user.id === selectedUser.id ? { ...user, paymentAddressOverrides: hasAny ? payload : null } : user));
            toast.success(hasAny ? "User payment addresses saved." : "User payment address overrides cleared.");
        } catch (err) {
            console.error(err);
            toast.error("Failed to save user payment addresses.");
        } finally {
            setSavingPaymentOverrides(false);
        }
    };

    const filtered = users.filter(u =>
        u.displayName?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        u.email?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        u.id.toLowerCase().includes(searchQuery.toLowerCase())
    );
    const selectedUserStores = selectedUser ? allStoresFor(selectedUser) : [];
    const selectedUserProducts = selectedUser ? allStoreProductsFor(selectedUser) : [];
    const salesTargetProducts = selectedUserProducts.filter((product: any) =>
        salesTargetStoreId === "all" || product._storeId === salesTargetStoreId
    );

    if (loading) return (
        <div className="min-h-screen bg-zinc-950 p-6">
            <div className="mx-auto max-w-7xl space-y-6">
                <div className="flex items-center justify-between">
                    <div className="space-y-3">
                        <div className="h-7 w-40 rounded-lg bg-white/[0.08] animate-pulse" />
                        <div className="h-4 w-72 rounded bg-white/[0.04] animate-pulse" />
                    </div>
                    <div className="h-10 w-72 rounded-lg bg-white/[0.04] animate-pulse" />
                </div>
                <div className="overflow-hidden rounded-xl border border-white/[0.06] bg-white/[0.03]">
                    {Array.from({ length: 8 }).map((_, index) => (
                        <div key={index} className="grid grid-cols-5 gap-4 border-b border-white/[0.04] p-5 last:border-b-0">
                            <div className="col-span-2 h-4 rounded bg-white/[0.06] animate-pulse" />
                            <div className="h-4 rounded bg-white/[0.04] animate-pulse" />
                            <div className="h-4 rounded bg-white/[0.04] animate-pulse" />
                            <div className="h-4 rounded bg-white/[0.04] animate-pulse" />
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );

    return (
        <div className="max-w-7xl mx-auto space-y-6 md:space-y-8 animate-in fade-in duration-500 pb-20">
            <div className="flex flex-col md:flex-row justify-between items-start gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-white">Users</h1>
                    <p className="text-sm text-zinc-500 mt-1">Manage accounts, roles, and permissions across the platform.</p>
                </div>

                <div className="relative w-full md:w-72">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                    <Input
                        placeholder="Search users..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="pl-10 bg-white/[0.04] border-white/[0.08] h-10 rounded-lg text-white text-sm placeholder:text-zinc-600"
                    />
                </div>
            </div>

            <div className="bg-white/[0.03] border border-white/[0.06] rounded-xl overflow-hidden">
                <div className="md:hidden divide-y divide-white/[0.06]">
                    {filtered.length === 0 ? (
                        <div className="px-5 py-12 text-center">
                            <p className="text-sm text-zinc-600">No users found</p>
                        </div>
                    ) : filtered.map((u) => (
                        <div key={u.id} className="p-4 space-y-4">
                            <div className="flex items-start gap-3">
                                <div className="w-11 h-11 rounded-xl bg-white/[0.04] border border-white/[0.06] flex items-center justify-center shrink-0 overflow-hidden">
                                    {u.photoURL ? (
                                        <img src={u.photoURL} alt="" className="w-full h-full object-cover" />
                                    ) : (
                                        <span className="text-xs font-semibold text-zinc-400">{(u.displayName?.slice(0, 2) || u.email?.slice(0, 2) || '??').toUpperCase()}</span>
                                    )}
                                </div>
                                <div className="min-w-0 flex-1">
                                    <p className="text-sm font-semibold text-white truncate">{u.displayName || 'Anonymous'}</p>
                                    <p className="text-xs text-zinc-500 truncate">{u.email}</p>
                                    <div className="flex flex-wrap gap-1.5 mt-2">
                                        {u.isAdmin && <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-500/10 text-blue-400 text-[10px] font-medium rounded border border-blue-500/20"><Shield className="w-2.5 h-2.5" /> Admin</span>}
                                        {(u.walletLocked || u.adWalletLocked || u.payoutLocked || u.depositsLocked || u.withdrawalsLocked) && <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-rose-500/10 text-rose-300 text-[10px] font-medium rounded border border-rose-500/20"><LockKeyhole className="w-2.5 h-2.5" /> Locked</span>}
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-white/[0.04] text-zinc-400 text-[10px] font-medium rounded border border-white/[0.06]">{u.kycStatus || 'Unverified'}</span>
                                    </div>
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                                <div className="p-3 rounded-lg bg-white/[0.03] border border-white/[0.05]">
                                    <p className="text-[10px] text-zinc-600">Total Sales</p>
                                    <p className="text-sm font-semibold text-emerald-400">{money(u.totalSales || 0)}</p>
                                    <p className="text-[10px] text-zinc-600">{(u.totalOrders || 0).toLocaleString()} orders</p>
                                </div>
                                <div className="p-3 rounded-lg bg-white/[0.03] border border-white/[0.05]">
                                    <p className="text-[10px] text-zinc-600">Sales Funds</p>
                                    <p className="text-sm font-semibold text-blue-400">{money(u.totalProfit || 0)}</p>
                                    <p className="text-[10px] text-zinc-600">after supplier cost</p>
                                </div>
                                <div className="p-3 rounded-lg bg-white/[0.03] border border-white/[0.05]">
                                    <p className="text-[10px] text-zinc-600">Available Funds</p>
                                    <p className="text-sm font-semibold text-emerald-400">{money(u.payoutBalance || 0)}</p>
                                </div>
                                <div className="p-3 rounded-lg bg-white/[0.03] border border-white/[0.05]">
                                    <p className="text-[10px] text-zinc-600">Locked Funds</p>
                                    <p className="text-sm font-semibold text-amber-400">{money(u.pendingPayout || 0)}</p>
                                </div>
                                <div className="p-3 rounded-lg bg-white/[0.03] border border-white/[0.05]">
                                    <p className="text-[10px] text-zinc-600">Supplier Cost</p>
                                    <p className="text-sm font-semibold text-zinc-300">{money(supplierCostFor(u))}</p>
                                </div>
                                <div className="p-3 rounded-lg bg-white/[0.03] border border-white/[0.05]">
                                    <p className="text-[10px] text-zinc-600">Wallet / Ads</p>
                                    <p className="text-xs font-semibold text-white">{money(u.walletBalance || 0)}</p>
                                    <p className="text-xs font-semibold text-blue-400">{money(u.adWalletBalance || 0)}</p>
                                </div>
                                <div className="p-3 rounded-lg bg-white/[0.03] border border-white/[0.05]">
                                    <p className="text-[10px] text-zinc-600">Store Visits</p>
                                    <p className="text-xs font-semibold text-violet-300">Today {todayStoreVisitsFor(u).toLocaleString()}</p>
                                    <p className="text-xs font-semibold text-sky-300">Total {totalStoreVisitsFor(u).toLocaleString()}</p>
                                </div>
                                <div className="p-3 rounded-lg bg-white/[0.03] border border-white/[0.05]">
                                    <p className="text-[10px] text-zinc-600">Running Ads</p>
                                    <p className="text-xs font-semibold text-emerald-300">Active {formatNumber(runningAdCountFor(u))}</p>
                                    <p className="text-xs font-semibold text-amber-300">Reviewing {formatNumber(reviewingAdCountFor(u))}</p>
                                </div>
                            </div>
                            <div className="flex gap-2">
                                <button onClick={() => fetchUserDetails(u)} className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg transition-colors">View</button>
                                <button onClick={() => toggleAdminStatus(u.id, !!u.isAdmin)} className="w-10 h-10 flex items-center justify-center bg-white/[0.04] border border-white/[0.06] rounded-lg text-zinc-500 hover:text-blue-400 transition-colors"><Shield className="w-4 h-4" /></button>
                                <button onClick={() => deleteUserRecord(u.id)} className="w-10 h-10 flex items-center justify-center bg-white/[0.04] border border-white/[0.06] rounded-lg text-zinc-500 hover:text-rose-400 transition-colors"><Trash2 className="w-4 h-4" /></button>
                            </div>
                        </div>
                    ))}
                </div>
                <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left">
                        <thead className="border-b border-white/[0.06]">
                            <tr className="text-xs font-semibold text-zinc-500">
                                <th className="px-5 py-4">User</th>
                                <th className="px-4 py-4">Status</th>
                                <th className="px-4 py-4">Sales</th>
                                <th className="px-4 py-4">Store Visits</th>
                                <th className="px-4 py-4">Ads</th>
                                <th className="px-4 py-4">Balances</th>
                                <th className="px-4 py-4">Plan</th>
                                <th className="px-5 py-4 text-right">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.04]">
                            {filtered.length === 0 ? (
                                <tr>
                                    <td colSpan={8} className="px-5 py-16 text-center">
                                        <p className="text-sm text-zinc-600">No users found</p>
                                    </td>
                                </tr>
                            ) : (
                                filtered.map((u) => (
                                    <tr key={u.id} className="hover:bg-white/[0.02] transition-colors group">
                                        <td className="px-5 py-4">
                                            <div className="flex items-center gap-3">
                                                <div className="w-9 h-9 rounded-lg bg-white/[0.04] border border-white/[0.06] flex items-center justify-center shrink-0 overflow-hidden">
                                                    {u.photoURL ? (
                                                        <img src={u.photoURL} alt="" className="w-full h-full object-cover" />
                                                    ) : (
                                                        <span className="text-xs font-semibold text-zinc-400">{(u.displayName?.slice(0, 2) || u.email?.slice(0, 2) || '??').toUpperCase()}</span>
                                                    )}
                                                </div>
                                                <div>
                                                    <p className="text-sm font-medium text-white">{u.displayName || 'Anonymous'}</p>
                                                    <p className="text-xs text-zinc-500">{u.email}</p>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="px-4 py-4">
                                            <div className="flex flex-col gap-1">
                                                {u.isAdmin && (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-500/10 text-blue-400 text-[10px] font-medium rounded w-fit border border-blue-500/20">
                                                        <Shield className="w-2.5 h-2.5" /> Admin
                                                    </span>
                                                )}
                                                {(u.walletLocked || u.adWalletLocked || u.payoutLocked || u.depositsLocked || u.withdrawalsLocked) && (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-rose-500/10 text-rose-300 text-[10px] font-medium rounded w-fit border border-rose-500/20">
                                                        <LockKeyhole className="w-2.5 h-2.5" /> Locked
                                                    </span>
                                                )}
                                                <span className={cn(
                                                    "inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium rounded w-fit border",
                                                    u.kycStatus === 'verified'
                                                        ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                                                        : u.kycStatus === 'pending'
                                                            ? 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                                                            : 'bg-white/[0.04] text-zinc-500 border-white/[0.06]'
                                                )}>
                                                    <ShieldCheck className="w-2.5 h-2.5" /> {u.kycStatus || 'Unverified'}
                                                </span>
                                            </div>
                                        </td>
                                        <td className="px-4 py-4">
                                            <div className="space-y-0.5">
                                                <p className="text-xs font-semibold text-emerald-400">Sales: {money(u.totalSales || 0)}</p>
                                                <p className="text-[10px] text-blue-400">Sales funds: {money(u.totalProfit || 0)}</p>
                                                {u.zenadMetrics?.sales > 0 && <p className="text-[10px] text-violet-300">Zenad conversions: {formatNumber(u.zenadMetrics.sales)}</p>}
                                                <p className="text-[10px] text-zinc-500">Supplier cost: {money(supplierCostFor(u))}</p>
                                                <p className="text-[10px] text-zinc-500">{(u.totalOrders || 0).toLocaleString()} orders</p>
                                            </div>
                                        </td>
                                        <td className="px-4 py-4">
                                            <div className="space-y-0.5">
                                                <div className="flex items-center gap-1.5">
                                                    <Eye className="w-3 h-3 text-violet-400" />
                                                    <p className="text-xs text-violet-300">Today {todayStoreVisitsFor(u).toLocaleString()}</p>
                                                </div>
                                                <p className="text-[10px] text-sky-300">Total {totalStoreVisitsFor(u).toLocaleString()}</p>
                                            </div>
                                        </td>
                                        <td className="px-4 py-4">
                                            <div className="space-y-0.5">
                                                <div className="flex items-center gap-1.5">
                                                    <Megaphone className="w-3 h-3 text-emerald-400" />
                                                    <p className="text-xs text-emerald-300">Active {formatNumber(runningAdCountFor(u))}</p>
                                                </div>
                                                <p className="text-[10px] text-amber-300">Reviewing {formatNumber(reviewingAdCountFor(u))}</p>
                                                <p className="text-[10px] text-zinc-500">Total {formatNumber(totalAdCountFor(u))}</p>
                                            </div>
                                        </td>
                                        <td className="px-4 py-4">
                                            <div className="space-y-0.5">
                                                <div className="flex items-center gap-1.5">
                                                    <DollarSign className="w-3 h-3 text-emerald-500" />
                                                    <p className="text-xs text-emerald-400">Available {money(u.payoutBalance || 0)}</p>
                                                </div>
                                                <div className="flex items-center gap-1.5">
                                                    <LockKeyhole className="w-3 h-3 text-amber-500" />
                                                    <p className="text-xs text-amber-400">Locked {money(u.pendingPayout || 0)}</p>
                                                </div>
                                                <div className="flex items-center gap-1.5">
                                                    <Wallet className="w-3 h-3 text-zinc-600" />
                                                    <p className="text-xs text-white">Wallet {money(u.walletBalance || 0)}</p>
                                                </div>
                                                <div className="flex items-center gap-1.5">
                                                    <Megaphone className="w-3 h-3 text-zinc-600" />
                                                    <p className="text-xs text-blue-400">Ads {money(u.adWalletBalance || 0)}</p>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="px-4 py-4">
                                            <div className="flex items-center gap-1.5 px-2.5 py-1 bg-white/[0.04] border border-white/[0.06] rounded-lg w-fit">
                                                <Crown className={cn("w-3 h-3", u.plan ? 'text-amber-400' : 'text-zinc-600')} />
                                                <span className="text-xs text-zinc-300">{u.planName || 'Free'}</span>
                                            </div>
                                        </td>
                                        <td className="px-5 py-4 text-right">
                                            <div className="flex items-center justify-end gap-2 opacity-100 md:opacity-0 group-hover:opacity-100 transition-opacity">
                                                <button
                                                    onClick={() => fetchUserDetails(u)}
                                                    className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-lg transition-colors"
                                                >
                                                    View
                                                </button>
                                                <button
                                                    onClick={() => toggleAdminStatus(u.id, !!u.isAdmin)}
                                                    className="w-8 h-8 flex items-center justify-center bg-white/[0.04] border border-white/[0.06] rounded-lg hover:bg-blue-500/10 hover:border-blue-500/20 text-zinc-500 hover:text-blue-400 transition-colors"
                                                >
                                                    <Shield className="w-3.5 h-3.5" />
                                                </button>
                                                <button
                                                    onClick={() => deleteUserRecord(u.id)}
                                                    className="w-8 h-8 flex items-center justify-center bg-white/[0.04] border border-white/[0.06] rounded-lg hover:bg-rose-500/10 hover:border-rose-500/20 text-zinc-500 hover:text-rose-400 transition-colors"
                                                >
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="p-5 bg-white/[0.03] border border-white/[0.06] rounded-xl flex items-center gap-4">
                    <div className="w-10 h-10 bg-blue-500/10 rounded-lg flex items-center justify-center shrink-0">
                        <TrendingUp className="w-5 h-5 text-blue-400" />
                    </div>
                    <div>
                        <p className="text-xs text-zinc-500">Total Users</p>
                        <p className="text-xl font-bold text-white">{users.length}</p>
                    </div>
                </div>
                <div className="p-5 bg-white/[0.03] border border-white/[0.06] rounded-xl flex items-center gap-4">
                    <div className="w-10 h-10 bg-emerald-500/10 rounded-lg flex items-center justify-center shrink-0">
                        <BarChart3 className="w-5 h-5 text-emerald-400" />
                    </div>
                    <div>
                        <p className="text-xs text-zinc-500">Total Sales</p>
                        <p className="text-xl font-bold text-white">${users.reduce((acc, curr) => acc + (curr.totalSales || 0), 0).toLocaleString()}</p>
                    </div>
                </div>
                <div className="p-5 bg-white/[0.03] border border-white/[0.06] rounded-xl flex items-center gap-4">
                    <div className="w-10 h-10 bg-emerald-500/10 rounded-lg flex items-center justify-center shrink-0">
                        <DollarSign className="w-5 h-5 text-emerald-400" />
                    </div>
                    <div>
                        <p className="text-xs text-zinc-500">Total Wallet Balance</p>
                        <p className="text-xl font-bold text-white">${users.reduce((acc, curr) => acc + (curr.walletBalance || 0), 0).toLocaleString()}</p>
                    </div>
                </div>
                <div className="p-5 bg-white/[0.03] border border-white/[0.06] rounded-xl flex items-center gap-4">
                    <div className="w-10 h-10 bg-indigo-500/10 rounded-lg flex items-center justify-center shrink-0">
                        <Megaphone className="w-5 h-5 text-indigo-400" />
                    </div>
                    <div>
                        <p className="text-xs text-zinc-500">Total Ad Wallet</p>
                        <p className="text-xl font-bold text-white">${users.reduce((acc, curr) => acc + (curr.adWalletBalance || 0), 0).toLocaleString()}</p>
                    </div>
                </div>
            </div>

            {/* User Detail Modal */}
            <Modal isOpen={!!selectedUser} onClose={() => setSelectedUser(null)} title="User Details" panelClassName="sm:max-w-2xl lg:max-w-4xl">
                {selectedUser && (
                    <div className="space-y-6 py-2 animate-in fade-in duration-300">
                        {/* Header Section */}
                        <div className="flex items-center gap-4 p-4 bg-white/[0.03] border border-white/[0.06] rounded-xl">
                            <div className="w-14 h-14 rounded-xl bg-white/[0.04] border border-white/[0.06] flex items-center justify-center shrink-0 overflow-hidden">
                                {selectedUser.photoURL ? (
                                    <img src={selectedUser.photoURL} alt="" className="w-full h-full object-cover" />
                                ) : (
                                    <Users className="w-7 h-7 text-zinc-500" />
                                )}
                            </div>
                            <div>
                                <h2 className="text-lg font-semibold text-white">{selectedUser.displayName || 'Anonymous'}</h2>
                                <p className="text-sm text-zinc-500">{selectedUser.email}</p>
                                <p className="text-xs text-zinc-600 mt-0.5 font-mono">ID: {selectedUser.id.slice(0, 12)}</p>
                            </div>
                        </div>

                        {/* Account Details */}
                        <div className="p-5 bg-white/[0.03] border border-white/[0.06] rounded-xl space-y-4">
                            <h3 className="text-sm font-semibold text-white">Account Details</h3>
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                                {[
                                    { label: "Phone", value: selectedUser.phoneNumber || "—" },
                                    { label: "Country", value: selectedUser.country || "—" },
                                    { label: "Currency", value: selectedUser.currency ? `${selectedUser.currencySymbol || ""} ${selectedUser.currency}` : "—" },
                                    { label: "Role", value: selectedUser.role ? selectedUser.role.charAt(0).toUpperCase() + selectedUser.role.slice(1) : "—" },
                                    { label: "Store Name", value: selectedUser.storeName || "—" },
                                    { label: "Store URL", value: selectedUser.storeSlug ? getStoreSubdomainUrl(selectedUser.storeSlug) : "—" },
                                    { label: "KYC Status", value: selectedUser.kycStatus ? selectedUser.kycStatus.charAt(0).toUpperCase() + selectedUser.kycStatus.slice(1) : "Unverified" },
                                    { label: "Referral Code", value: selectedUser.referralCode || "—" },
                                    { label: "Referred By", value: selectedUser.referredBy || "—" },
                                    { label: "Joined", value: selectedUser.createdAt ? new Date(selectedUser.createdAt).toLocaleDateString() : "—" },
                                ].map((field) => (
                                    <div key={field.label}>
                                        <p className="text-[10px] text-zinc-500 uppercase tracking-wide">{field.label}</p>
                                        <p className="text-sm font-medium text-zinc-200 truncate">{field.value}</p>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Role Management */}
                        <div className="rounded-xl border border-indigo-500/20 bg-indigo-500/[0.05] p-5 space-y-4">
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                <div className="flex items-center gap-2">
                                    <ShieldCheck className="w-4 h-4 text-indigo-300" />
                                    <h3 className="text-sm font-semibold text-white">Account Role</h3>
                                </div>
                                <span className="text-[10px] font-bold uppercase tracking-widest text-indigo-200">
                                    Current: {(selectedUser.role || "reseller").charAt(0).toUpperCase() + (selectedUser.role || "reseller").slice(1)}
                                </span>
                            </div>
                            <p className="text-xs text-zinc-500">
                                Switch this user between supplier and reseller. Their dashboard updates the next time they sign in. Balances, stores, and products are kept.
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_auto] gap-2">
                                <select
                                    value={selectedUser.role === "supplier" ? "supplier" : "reseller"}
                                    onChange={(event) => setRoleChangeInput(event.target.value)}
                                    className="w-full h-10 rounded-lg border border-white/[0.08] bg-white/[0.04] text-white text-sm px-3 outline-none focus:border-indigo-500/40 disabled:opacity-60"
                                    disabled={roleSaving}
                                >
                                    <option value="reseller" className="bg-zinc-900">Reseller</option>
                                    <option value="supplier" className="bg-zinc-900">Supplier</option>
                                </select>
                                <button
                                    type="button"
                                    onClick={() => {
                                        if ((selectedUser.role || "reseller") === roleChangeInput) {
                                            toast.info(`User is already a ${roleChangeInput}.`);
                                            return;
                                        }
                                        changeUserRole(selectedUser.id, roleChangeInput);
                                    }}
                                    disabled={roleSaving && roleSwitchTarget === selectedUser.id}
                                    className="h-10 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-black flex items-center justify-center gap-2"
                                >
                                    {roleSaving && roleSwitchTarget === selectedUser.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                                    Change Role
                                </button>
                                <button
                                    type="button"
                                    onClick={() => changeUserRole(selectedUser.id, selectedUser.role === "supplier" ? "reseller" : "supplier")}
                                    disabled={roleSaving || roleSwitchTarget === selectedUser.id}
                                    className="h-10 px-4 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.08] text-white text-xs font-bold disabled:opacity-60"
                                >
                                    {roleSaving && roleSwitchTarget === selectedUser.id ? "..." : selectedUser.role === "supplier" ? "Convert to Reseller" : "Convert to Supplier"}
                                </button>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                            <div className="p-4 bg-white/[0.03] border border-white/[0.06] rounded-xl">
                                <p className="text-xs text-zinc-500">Total Sales</p>
                                <p className="text-xl font-bold text-emerald-400">{money(selectedUser.totalSales || 0)}</p>
                            </div>
                            <div className="p-4 bg-white/[0.03] border border-white/[0.06] rounded-xl">
                                <p className="text-xs text-zinc-500">Supplier Cost</p>
                                <p className="text-xl font-bold text-zinc-200">{money(supplierCostFor(selectedUser))}</p>
                            </div>
                            <div className="p-4 bg-white/[0.03] border border-white/[0.06] rounded-xl">
                                <p className="text-xs text-zinc-500">Sales Funds</p>
                                <p className="text-xl font-bold text-blue-400">{money(selectedUser.totalProfit || 0)}</p>
                            </div>
                            <div className="p-4 bg-white/[0.03] border border-white/[0.06] rounded-xl">
                                <p className="text-xs text-zinc-500">Available Funds</p>
                                <p className="text-xl font-bold text-emerald-400">{money(selectedUser.payoutBalance || 0)}</p>
                            </div>
                            <div className="p-4 bg-white/[0.03] border border-white/[0.06] rounded-xl">
                                <p className="text-xs text-zinc-500">Locked Funds</p>
                                <p className="text-xl font-bold text-amber-400">{money(selectedUser.pendingPayout || 0)}</p>
                                <p className="text-[10px] text-zinc-600">{(selectedUser.totalOrders || 0).toLocaleString()} orders</p>
                            </div>
                            <div className="p-4 bg-white/[0.03] border border-white/[0.06] rounded-xl">
                                <p className="text-xs text-zinc-500">Visits Today</p>
                                <p className="text-xl font-bold text-violet-300">{formatNumber(todayStoreVisitsFor(selectedUser))}</p>
                                <p className="text-[10px] text-zinc-600">{formatNumber(totalStoreVisitsFor(selectedUser))} total visits</p>
                            </div>
                            <div className="p-4 bg-white/[0.03] border border-white/[0.06] rounded-xl">
                                <p className="text-xs text-zinc-500">Running Ads</p>
                                <p className="text-xl font-bold text-emerald-300">{formatNumber(runningAdCountFor(selectedUser))}</p>
                                <p className="text-[10px] text-zinc-600">{formatNumber(totalAdCountFor(selectedUser))} total campaigns</p>
                            </div>
                            <div className="p-4 bg-white/[0.03] border border-white/[0.06] rounded-xl">
                                <p className="text-xs text-zinc-500">Zenad Sales</p>
                                <p className="text-xl font-bold text-violet-300">{formatNumber(selectedUser.zenadMetrics?.sales)}</p>
                                <p className="text-[10px] text-zinc-600">Campaign conversions, not wallet earnings</p>
                            </div>
                            <div className="p-4 bg-white/[0.03] border border-white/[0.06] rounded-xl">
                                <p className="text-xs text-zinc-500">Zenad Views / Visits</p>
                                <p className="text-xl font-bold text-blue-300">{formatNumber(selectedUser.zenadMetrics?.views)} / {formatNumber(selectedUser.zenadMetrics?.visits)}</p>
                                <p className="text-[10px] text-zinc-600">Traffic recorded in Zenad AI</p>
                            </div>
                        </div>

                        <div className="rounded-xl border border-emerald-500/15 bg-emerald-500/[0.05] p-5 space-y-4">
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                <div className="flex items-center gap-2">
                                    <Globe className="w-4 h-4 text-emerald-300" />
                                    <h3 className="text-sm font-semibold text-white">User Stores</h3>
                                </div>
                                <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-200">
                                    {selectedUserStores.length} store(s) - {selectedUserProducts.length} product(s)
                                </span>
                            </div>
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                                {selectedUserStores.map((store: any) => {
                                    const products = Array.isArray(store.products) ? store.products : [];
                                    return (
                                        <div key={store.id} className="rounded-xl border border-white/[0.07] bg-zinc-950/40 p-4 space-y-3">
                                            <div className="flex items-start justify-between gap-3">
                                                <div className="min-w-0">
                                                    <p className="text-sm font-bold text-white truncate">{store.storeName}</p>
                                                    <p className="text-[10px] text-zinc-500 truncate">{store.storeSlug ? getStoreSubdomainUrl(store.storeSlug) : "No store URL"}</p>
                                                </div>
                                                <div className="text-right shrink-0">
                                                    <p className="text-xs font-bold text-emerald-200">{products.length} products</p>
                                                    <p className="text-[10px] text-zinc-500">{formatNumber(store.storeVisits)} visits</p>
                                                </div>
                                            </div>
                                            {products.length === 0 ? (
                                                <p className="rounded-lg border border-dashed border-white/[0.06] py-4 text-center text-xs text-zinc-600">No products in this store.</p>
                                            ) : (
                                                <div className="max-h-40 overflow-y-auto space-y-2 pr-1">
                                                    {products.map((product: any, index: number) => (
                                                        <div key={`${store.id}-${product?.id || product?.name || index}`} className="flex items-center gap-2 rounded-lg border border-white/[0.05] bg-white/[0.03] p-2">
                                                            {product?.image ? (
                                                                <img src={product.image} alt="" className="h-9 w-9 shrink-0 rounded-md object-cover" />
                                                            ) : (
                                                                <div className="h-9 w-9 shrink-0 rounded-md bg-white/[0.05] flex items-center justify-center">
                                                                    <Package className="h-4 w-4 text-zinc-600" />
                                                                </div>
                                                            )}
                                                            <div className="min-w-0 flex-1">
                                                                <p className="truncate text-xs font-semibold text-white">{product?.name || "Product"}</p>
                                                                <p className="text-[10px] text-zinc-500">{money(product?.resellPrice || product?.price || 0)}</p>
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>

                        <div className="rounded-xl border border-blue-500/15 bg-blue-500/[0.05] p-5 space-y-3">
                            <div className="flex items-center gap-2">
                                <Megaphone className="w-4 h-4 text-blue-300" />
                                <h3 className="text-sm font-semibold text-white">User Ads</h3>
                                <span className="ml-auto text-[10px] text-zinc-500">
                                    {formatNumber(reviewingAdCountFor(selectedUser))} reviewing
                                </span>
                            </div>
                            {Array.isArray(selectedUser.adCampaigns) && selectedUser.adCampaigns.length > 0 ? (
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                    {selectedUser.adCampaigns.map((campaign: any) => (
                                        <div key={campaign.id} className="rounded-lg border border-white/[0.07] bg-zinc-950/40 p-3">
                                            <div className="flex items-start justify-between gap-3">
                                                <div className="min-w-0">
                                                    <p className="truncate text-xs font-semibold text-white">{campaign.campaignName || campaign.productName || "Ad campaign"}</p>
                                                    <p className="text-[10px] text-zinc-500 mt-0.5">{campaign.platform || "ads"} - {money(campaign.totalBudget || 0)}</p>
                                                </div>
                                                <span className={cn(
                                                    "shrink-0 rounded border px-2 py-0.5 text-[10px] font-bold",
                                                    campaign.status === "active"
                                                        ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-300"
                                                        : campaign.status === "reviewing" || campaign.status === "scheduled"
                                                            ? "border-amber-500/20 bg-amber-500/10 text-amber-300"
                                                            : "border-white/[0.08] bg-white/[0.04] text-zinc-400"
                                                )}>
                                                    {campaign.status || "queued"}
                                                </span>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <p className="text-xs text-zinc-500">No campaigns found for this user.</p>
                            )}
                        </div>

                        <div className="rounded-xl border border-amber-500/20 bg-amber-500/[0.06] p-5 space-y-4">
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                <div className="flex items-start gap-3">
                                    <div className="w-9 h-9 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center shrink-0">
                                        <Target className="w-4 h-4 text-amber-300" />
                                    </div>
                                    <div>
                                        <h3 className="text-sm font-semibold text-white">Conversion Rate</h3>
                                        <p className="text-[10px] text-zinc-500">
                                            Automatic: {formatPercent(calculatedConversionRateFor(selectedUser))} from {formatNumber(totalOrdersFor(selectedUser))} orders / {formatNumber(totalStoreVisitsFor(selectedUser))} visits.
                                        </p>
                                    </div>
                                </div>
                                <span className="text-lg font-black text-amber-200">{formatPercent(visibleConversionRateFor(selectedUser))}</span>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_auto] gap-2">
                                <div className="relative">
                                    <Input
                                        type="number"
                                        min={0}
                                        max={100}
                                        step="0.01"
                                        value={conversionRateInput}
                                        onChange={(event) => setConversionRateInput(event.target.value)}
                                        className="h-10 pr-8 bg-white/[0.04] border-white/[0.08] text-white text-sm"
                                        placeholder="Leave blank for automatic"
                                    />
                                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-zinc-500">%</span>
                                </div>
                                <button
                                    type="button"
                                    onClick={saveConversionRateOverride}
                                    disabled={savingConversionRate}
                                    className="h-10 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 text-xs font-black flex items-center justify-center gap-2"
                                >
                                    {savingConversionRate ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                                    Save Rate
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setConversionRateInput("")}
                                    className="h-10 px-4 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.08] text-white text-xs font-bold"
                                >
                                    Auto
                                </button>
                            </div>
                        </div>

                        <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-5 space-y-4">
                            <div className="flex items-center gap-2">
                                <Clock className="w-4 h-4 text-blue-300" />
                                <h3 className="text-sm font-semibold text-white">Activity Timeline</h3>
                            </div>
                            <div className="space-y-3">
                                {buildActivityTimelineFor(selectedUser, userOrders).map((item, index, timeline) => (
                                    <div key={`${item.title}-${index}`} className="flex gap-3">
                                        <div className="flex flex-col items-center">
                                            <span className={cn(
                                                "h-2.5 w-2.5 rounded-full",
                                                item.tone === "emerald" ? "bg-emerald-400" :
                                                item.tone === "violet" ? "bg-violet-400" :
                                                item.tone === "amber" ? "bg-amber-400" :
                                                item.tone === "rose" ? "bg-rose-400" : "bg-blue-400"
                                            )} />
                                            {index < timeline.length - 1 && <span className="mt-1 h-10 w-px bg-white/[0.08]" />}
                                        </div>
                                        <div className="min-w-0 flex-1 pb-2">
                                            <div className="flex items-start justify-between gap-3">
                                                <p className="text-xs font-bold text-white">{item.title}</p>
                                                <span className="shrink-0 text-[10px] text-zinc-600">{item.date}</span>
                                            </div>
                                            <p className="mt-0.5 truncate text-[11px] text-zinc-500">{item.detail}</p>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>

                        <div className="bg-rose-500/[0.04] border border-rose-500/15 p-5 rounded-xl space-y-4">
                            <div className="flex items-center gap-2">
                                <LockKeyhole className="w-4 h-4 text-rose-300" />
                                <h3 className="text-sm font-semibold text-white">Balance Locks</h3>
                                <span className="ml-auto text-[10px] text-rose-200/70">Controls user access</span>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                {[
                                    { field: "walletLocked", label: "Wallet Balance", value: !!selectedUser.walletLocked },
                                    { field: "adWalletLocked", label: "Ads Balance", value: !!selectedUser.adWalletLocked },
                                    { field: "payoutLocked", label: "Earnings Balance", value: !!selectedUser.payoutLocked },
                                    { field: "depositsLocked", label: "Deposits", value: !!selectedUser.depositsLocked },
                                    { field: "withdrawalsLocked", label: "Withdrawals", value: !!selectedUser.withdrawalsLocked },
                                ].map(item => (
                                    <button
                                        key={item.field}
                                        type="button"
                                        onClick={() => toggleUserLock(item.field, item.label, item.value)}
                                        disabled={lockSavingField === item.field}
                                        className={cn(
                                            "h-12 rounded-xl border px-3 flex items-center justify-between text-left transition-colors disabled:opacity-60",
                                            item.value
                                                ? "bg-rose-500/10 border-rose-500/25 text-rose-200"
                                                : "bg-white/[0.03] border-white/[0.07] text-zinc-300 hover:bg-white/[0.05]"
                                        )}
                                    >
                                        <span className="text-xs font-semibold">{item.label}</span>
                                        {lockSavingField === item.field ? (
                                            <Loader2 className="w-4 h-4 animate-spin" />
                                        ) : item.value ? (
                                            <LockKeyhole className="w-4 h-4" />
                                        ) : (
                                            <UnlockKeyhole className="w-4 h-4 text-emerald-400" />
                                        )}
                                    </button>
                                ))}
                            </div>
                            <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-4 space-y-3">
                                <div className="flex items-center justify-between gap-3">
                                    <div>
                                        <p className="text-xs font-semibold text-white">Withdrawal Minimum</p>
                                        <p className="text-[10px] text-zinc-500">Set the minimum payout amount for this user only.</p>
                                    </div>
                                    <span className="text-xs font-bold text-emerald-300">{money(Number(selectedUser.withdrawalMinLimit ?? DEFAULT_WITHDRAWAL_MIN_LIMIT))}</span>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2">
                                    <div className="relative">
                                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-zinc-500">$</span>
                                        <Input
                                            type="number"
                                            min={0}
                                            value={withdrawalMinInput}
                                            onChange={(event) => setWithdrawalMinInput(event.target.value)}
                                            className="h-10 pl-7 bg-white/[0.04] border-white/[0.08] text-white text-sm"
                                            placeholder="500"
                                        />
                                    </div>
                                    <button
                                        type="button"
                                        onClick={saveWithdrawalMinLimit}
                                        disabled={savingWithdrawalMin}
                                        className="h-10 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-2"
                                    >
                                        {savingWithdrawalMin ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                                        Save Limit
                                    </button>
                                </div>
                            </div>
                            <div className="rounded-xl border border-blue-500/20 bg-blue-500/[0.05] p-4 space-y-3">
                                <div className="flex items-center justify-between gap-3">
                                    <div>
                                        <p className="text-xs font-semibold text-white">Monthly Withdrawal Date</p>
                                        <p className="text-[10px] text-zinc-500">Set a per-user day or inherit the global schedule. Defaults to day {DEFAULT_WITHDRAWAL_DAY}.</p>
                                    </div>
                                    <span className="text-xs font-bold text-blue-300">
                                        {selectedUser.withdrawalDay == null ? "Global schedule" : `Day ${normalizeWithdrawalDay(selectedUser.withdrawalDay)}`}
                                    </span>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2">
                                    <select
                                        value={withdrawalDayInput}
                                        onChange={(event) => setWithdrawalDayInput(event.target.value)}
                                        disabled={savingWithdrawalDay}
                                        className="h-10 rounded-lg border border-white/[0.08] bg-zinc-900 px-3 text-sm text-white disabled:opacity-60"
                                    >
                                        <option value="">Use global schedule</option>
                                        {Array.from({ length: 31 }, (_, index) => index + 1).map((day) => (
                                            <option key={day} value={day}>{day} of each month</option>
                                        ))}
                                    </select>
                                    <button
                                        type="button"
                                        onClick={saveWithdrawalDay}
                                        disabled={savingWithdrawalDay}
                                        className="h-10 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-2"
                                    >
                                        {savingWithdrawalDay ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                                        Save Date
                                    </button>
                                </div>
                                <p className="text-[10px] leading-relaxed text-zinc-500">When a month has fewer days than the selected date, the withdrawal window uses that month&apos;s last day.</p>
                            </div>
                            <div className="rounded-xl border border-lime-500/20 bg-lime-500/[0.06] p-4 space-y-3">
                                <div className="flex items-center justify-between gap-3">
                                    <div className="flex items-start gap-2.5">
                                        <KeyRound className="w-4 h-4 text-lime-300 shrink-0 mt-0.5" />
                                        <div>
                                            <p className="text-xs font-semibold text-white">Withdrawal Verification Code</p>
                                            <p className="text-[10px] text-zinc-500">User must enter this active code before a payout request is accepted.</p>
                                        </div>
                                    </div>
                                    <span className="text-[10px] font-bold text-lime-200">{selectedUser.withdrawalCode ? "ACTIVE" : "NOT SET"}</span>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_auto] gap-2">
                                    <Input
                                        value={withdrawalCodeInput}
                                        onChange={(event) => setWithdrawalCodeInput(event.target.value.toUpperCase())}
                                        className="h-10 bg-white/[0.04] border-white/[0.08] text-white text-sm uppercase tracking-widest"
                                        placeholder="WD-XXXX-XXXX"
                                    />
                                    <button
                                        type="button"
                                        onClick={generateWithdrawalCode}
                                        className="h-10 px-4 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.08] text-white text-xs font-bold flex items-center justify-center gap-2"
                                    >
                                        <KeyRound className="w-4 h-4" />
                                        Generate
                                    </button>
                                    <button
                                        type="button"
                                        onClick={saveWithdrawalCode}
                                        disabled={savingWithdrawalCode}
                                        className="h-10 px-4 rounded-lg bg-lime-500 hover:bg-lime-400 disabled:opacity-60 text-slate-950 text-xs font-black flex items-center justify-center gap-2"
                                    >
                                        {savingWithdrawalCode ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                                        Save Code
                                    </button>
                                </div>
                                <p className="text-[10px] text-zinc-500 leading-relaxed">
                                    Use Support Chat or email to share the verification instructions with the user after finance review.
                                </p>
                            </div>
                        </div>

                        <div className="bg-cyan-500/[0.04] border border-cyan-500/15 p-5 rounded-xl space-y-4">
                            <div className="flex items-center gap-2">
                                <Wallet className="w-4 h-4 text-cyan-300" />
                                <h3 className="text-sm font-semibold text-white">User Payment Addresses</h3>
                                <span className="ml-auto text-[10px] text-cyan-200/70">Overrides global deposit settings</span>
                            </div>
                            <p className="text-xs text-zinc-500 -mt-2">
                                Leave a field empty to keep using the normal global address from Payment Gateways.
                            </p>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                {[
                                    ["btcAddress", "Bitcoin address"],
                                    ["ethAddress", "Ethereum address"],
                                    ["usdtAddress", "USDT address"],
                                ].map(([field, label]) => (
                                    <div key={field} className="space-y-1">
                                        <Label className="text-xs text-zinc-400 font-medium">{label}</Label>
                                        <Input
                                            value={(paymentOverrides as any)[field]}
                                            onChange={(event) => setPaymentOverrides(prev => ({ ...prev, [field]: event.target.value }))}
                                            placeholder="Use global if blank"
                                            className="h-10 bg-white/[0.04] border-white/[0.08] text-white text-sm font-mono"
                                        />
                                    </div>
                                ))}
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                <div className="space-y-1">
                                    <Label className="text-xs text-zinc-400 font-medium">PayPal email</Label>
                                    <Input
                                        value={paymentOverrides.paypalEmail}
                                        onChange={(event) => setPaymentOverrides(prev => ({ ...prev, paypalEmail: event.target.value }))}
                                        placeholder="Use global if blank"
                                        className="h-10 bg-white/[0.04] border-white/[0.08] text-white text-sm"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <Label className="text-xs text-zinc-400 font-medium">Cash App tag</Label>
                                    <Input
                                        value={paymentOverrides.cashappTag}
                                        onChange={(event) => setPaymentOverrides(prev => ({ ...prev, cashappTag: event.target.value }))}
                                        placeholder="Use global if blank"
                                        className="h-10 bg-white/[0.04] border-white/[0.08] text-white text-sm"
                                    />
                                </div>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                <div className="space-y-1">
                                    <Label className="text-xs text-zinc-400 font-medium">Bank name</Label>
                                    <Input value={paymentOverrides.bankName} onChange={(event) => setPaymentOverrides(prev => ({ ...prev, bankName: event.target.value }))} placeholder="Use global if blank" className="h-10 bg-white/[0.04] border-white/[0.08] text-white text-sm" />
                                </div>
                                <div className="space-y-1">
                                    <Label className="text-xs text-zinc-400 font-medium">Account / IBAN</Label>
                                    <Input value={paymentOverrides.bankAccount} onChange={(event) => setPaymentOverrides(prev => ({ ...prev, bankAccount: event.target.value }))} placeholder="Use global if blank" className="h-10 bg-white/[0.04] border-white/[0.08] text-white text-sm" />
                                </div>
                                <div className="space-y-1">
                                    <Label className="text-xs text-zinc-400 font-medium">SWIFT / Routing</Label>
                                    <Input value={paymentOverrides.bankSwift} onChange={(event) => setPaymentOverrides(prev => ({ ...prev, bankSwift: event.target.value }))} placeholder="Use global if blank" className="h-10 bg-white/[0.04] border-white/[0.08] text-white text-sm" />
                                </div>
                            </div>
                            <div className="space-y-1">
                                <Label className="text-xs text-zinc-400 font-medium">Extra crypto overrides</Label>
                                <textarea
                                    value={paymentOverrides.extraCryptosText}
                                    onChange={(event) => setPaymentOverrides(prev => ({ ...prev, extraCryptosText: event.target.value }))}
                                    placeholder={"coin-id|address|network\nsol|SOL-address|Solana"}
                                    className="w-full h-20 bg-white/[0.04] border border-white/[0.08] rounded-lg text-white text-sm p-3 outline-none focus:border-cyan-500/40 transition-colors resize-none font-mono"
                                />
                            </div>
                            <button
                                type="button"
                                onClick={savePaymentAddressOverrides}
                                disabled={savingPaymentOverrides}
                                className="w-full h-10 bg-cyan-600 hover:bg-cyan-700 disabled:opacity-50 text-white text-sm font-bold rounded-lg flex items-center justify-center gap-2 transition-colors"
                            >
                                {savingPaymentOverrides ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                                Save User Payment Addresses
                            </button>
                        </div>

                        <div className="bg-blue-500/[0.04] border border-blue-500/15 p-5 rounded-xl space-y-4">
                            <div className="flex items-center gap-2">
                                <Crown className="w-4 h-4 text-blue-300" />
                                <h3 className="text-sm font-semibold text-white">Activate Subscription</h3>
                                <span className="ml-auto text-[10px] text-blue-200/70">No buyer checkout required</span>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3">
                                <select
                                    value={quickPlanId}
                                    onChange={(e) => setQuickPlanId(e.target.value)}
                                    className="w-full h-11 bg-white/[0.04] border border-white/[0.08] rounded-lg text-white text-sm px-3 outline-none focus:border-blue-500/40"
                                >
                                    {ADMIN_PAYMENT_PLANS.map(plan => (
                                        <option key={plan.id} value={plan.id} className="bg-zinc-900">
                                            {plan.name} - ${plan.price.toLocaleString()}{plan.billingLabel} - {plan.maxStores} store{plan.maxStores === 1 ? "" : "s"}
                                        </option>
                                    ))}
                                </select>
                                <button
                                    onClick={activateSubscriptionForSelectedUser}
                                    disabled={activatingPlan}
                                    className="h-11 px-5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2"
                                >
                                    {activatingPlan ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                                    Activate
                                </button>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                {["AI to run store", "Custom domain", "Custom store landing page"].map(item => (
                                    <div key={item} className="flex items-center gap-2 rounded-lg bg-white/[0.03] border border-white/[0.06] px-3 py-2 text-xs text-zinc-300">
                                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                                        {item}
                                    </div>
                                ))}
                            </div>
                        </div>

                        <div className="bg-violet-500/[0.04] border border-violet-500/15 p-5 rounded-xl space-y-4">
                            <div className="flex items-center gap-2">
                                <Bot className="w-4 h-4 text-violet-300" />
                                <h3 className="text-sm font-semibold text-white">Custom Store Requests</h3>
                                <span className="ml-auto text-[10px] text-violet-200/70">{userCustomStoreRequests.length} request{userCustomStoreRequests.length === 1 ? "" : "s"}</span>
                            </div>
                            {userCustomStoreRequests.length === 0 ? (
                                <p className="text-xs text-zinc-600 py-3 text-center border border-dashed border-white/[0.08] rounded-lg">No AI custom-store requests from this user yet.</p>
                            ) : (
                                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                                    {userCustomStoreRequests.map(request => {
                                        const createdAt = request.createdAt?.toDate ? request.createdAt.toDate() : (request.createdAt ? new Date(request.createdAt) : null);
                                        return (
                                            <div key={request.id} className="rounded-lg bg-white/[0.03] border border-white/[0.06] p-3 space-y-2">
                                                <div className="flex items-center justify-between gap-3">
                                                    <div className="flex items-center gap-2 min-w-0">
                                                        <Globe className="w-3.5 h-3.5 text-violet-300 shrink-0" />
                                                        <p className="text-xs font-semibold text-white truncate">{request.storeName || selectedUser.storeName || "Custom store"}</p>
                                                    </div>
                                                    <span className="text-[10px] text-zinc-500 shrink-0">{createdAt ? createdAt.toLocaleString() : "Recent"}</span>
                                                </div>
                                                <p className="text-xs text-zinc-400 leading-5 whitespace-pre-wrap">{request.prompt}</p>
                                                <div className="flex flex-wrap gap-2 text-[10px] text-zinc-500">
                                                    <span className="rounded bg-white/[0.04] px-2 py-1">Status: {request.status || "submitted"}</span>
                                                    <span className="rounded bg-white/[0.04] px-2 py-1">Plan: {request.planName || selectedUser.planName || "Free"}</span>
                                                    <span className="rounded bg-white/[0.04] px-2 py-1">ETA: 3-24 hours</span>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        <div className="bg-emerald-500/[0.04] border border-emerald-500/15 p-5 rounded-xl space-y-4">
                            <div className="flex items-center gap-2">
                                <DollarSign className="w-4 h-4 text-emerald-400" />
                                <h3 className="text-sm font-semibold text-white">Record Payment</h3>
                                <span className="ml-auto text-[10px] text-emerald-300/70">Completed instantly</span>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                <div className="space-y-1">
                                    <Label className="text-xs text-zinc-400 font-medium">Payment For</Label>
                                    <select
                                        value={manualPaymentType}
                                        onChange={(e) => setManualPaymentType(e.target.value)}
                                        className="w-full h-10 bg-white/[0.04] border border-white/[0.08] rounded-lg text-white text-sm px-3 outline-none focus:border-emerald-500/40"
                                    >
                                        <option value="deposit" className="bg-zinc-900">Wallet Balance</option>
                                        <option value="ad_deposit" className="bg-zinc-900">Ads Balance</option>
                                        <option value="subscription_payment" className="bg-zinc-900">Subscription</option>
                                        <option value="earning" className="bg-zinc-900">Available Earnings</option>
                                    </select>
                                </div>
                                <div className="space-y-1">
                                    <Label className="text-xs text-zinc-400 font-medium">Amount</Label>
                                    <Input
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={manualPaymentAmount}
                                        onChange={(e) => setManualPaymentAmount(e.target.value)}
                                        placeholder="Any amount"
                                        className="h-10 bg-white/[0.04] border-white/[0.08] text-white text-sm"
                                    />
                                </div>
                                {manualPaymentType === "subscription_payment" && (
                                    <div className="space-y-1 md:col-span-2">
                                        <Label className="text-xs text-zinc-400 font-medium">Activate Plan</Label>
                                        <select
                                            value={manualPaymentPlanId}
                                            onChange={(e) => setManualPaymentPlanId(e.target.value)}
                                            className="w-full h-10 bg-white/[0.04] border border-white/[0.08] rounded-lg text-white text-sm px-3 outline-none focus:border-emerald-500/40"
                                        >
                                            {ADMIN_PAYMENT_PLANS.map(plan => (
                                                <option key={plan.id} value={plan.id} className="bg-zinc-900">
                                                    {plan.name} - {plan.aiCredits.toLocaleString()} AI credits, ${plan.adCredits.toLocaleString()} ads credit
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                )}
                                <div className="space-y-1">
                                    <Label className="text-xs text-zinc-400 font-medium">Payment Method</Label>
                                    <Input
                                        value={manualPaymentMethod}
                                        onChange={(e) => setManualPaymentMethod(e.target.value)}
                                        placeholder="Bank, PayPal, Crypto, Cash"
                                        className="h-10 bg-white/[0.04] border-white/[0.08] text-white text-sm"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <Label className="text-xs text-zinc-400 font-medium">Reference</Label>
                                    <Input
                                        value={manualPaymentReference}
                                        onChange={(e) => setManualPaymentReference(e.target.value)}
                                        placeholder="Receipt or transaction ID"
                                        className="h-10 bg-white/[0.04] border-white/[0.08] text-white text-sm"
                                    />
                                </div>
                                <div className="space-y-1 md:col-span-2">
                                    <Label className="text-xs text-zinc-400 font-medium">Admin Note</Label>
                                    <textarea
                                        value={manualPaymentNote}
                                        onChange={(e) => setManualPaymentNote(e.target.value)}
                                        placeholder="Optional internal note"
                                        className="w-full h-20 bg-white/[0.04] border border-white/[0.08] rounded-lg text-white text-sm p-3 outline-none focus:border-emerald-500/40 transition-colors resize-none"
                                    />
                                </div>
                            </div>
                            <button
                                onClick={handleRecordManualPayment}
                                disabled={manualPaymentSaving}
                                className="w-full h-10 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-bold rounded-lg flex items-center justify-center gap-2 transition-colors"
                            >
                                {manualPaymentSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                                {manualPaymentSaving ? "Recording payment..." : "Record Payment & Notify User"}
                            </button>
                        </div>

                        <div className="rounded-xl border border-rose-500/20 bg-rose-500/[0.04] p-5 space-y-4">
                            <div className="flex items-center gap-2">
                                <Wallet className="w-4 h-4 text-rose-400" />
                                <h3 className="text-sm font-semibold text-white">Deduct Account Funds</h3>
                                <span className="ml-auto text-[10px] text-rose-300/70">Recorded in transaction history</span>
                            </div>
                            <p className="text-xs text-zinc-400">
                                Available payout: {money(selectedUser.payoutBalance || 0)} · Buying wallet: {money(selectedUser.walletBalance || 0)} · Ads budget: {money(selectedUser.adWalletBalance || 0)}. Balances cannot be debited below zero. Locked earnings and escrow are not affected.
                            </p>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                <div className="space-y-1">
                                    <Label className="text-xs text-zinc-400 font-medium">Account balance</Label>
                                    <select
                                        value={deductionBalanceType}
                                        onChange={(event) => setDeductionBalanceType(event.target.value as "payoutBalance" | "walletBalance" | "adWalletBalance")}
                                        disabled={deductionSaving}
                                        className="w-full h-10 bg-white/[0.04] border border-white/[0.08] rounded-lg text-white text-sm px-3 outline-none focus:border-rose-500/40 disabled:opacity-50"
                                    >
                                        <option value="payoutBalance" className="bg-zinc-900">Available Payout ({money(selectedUser.payoutBalance || 0)})</option>
                                        <option value="walletBalance" className="bg-zinc-900">Buying Wallet ({money(selectedUser.walletBalance || 0)})</option>
                                        <option value="adWalletBalance" className="bg-zinc-900">Ads Budget ({money(selectedUser.adWalletBalance || 0)})</option>
                                    </select>
                                </div>
                                <div className="space-y-1">
                                    <Label className="text-xs text-zinc-400 font-medium">Amount to deduct</Label>
                                    <Input
                                        type="number"
                                        min="0.01"
                                        max={numberValue(selectedUser[deductionBalanceType])}
                                        step="0.01"
                                        value={deductionAmount}
                                        onChange={(event) => setDeductionAmount(event.target.value)}
                                        placeholder="0.00"
                                        disabled={deductionSaving}
                                        className="h-10 bg-white/[0.04] border-white/[0.08] text-white text-sm"
                                    />
                                </div>
                                <div className="space-y-1 md:col-span-2">
                                    <Label className="text-xs text-zinc-400 font-medium">Reason (required; shown in transaction history and email)</Label>
                                    <textarea
                                        value={deductionReason}
                                        onChange={(event) => setDeductionReason(event.target.value)}
                                        placeholder="Explain why the account is being debited"
                                        maxLength={500}
                                        disabled={deductionSaving}
                                        className="w-full h-20 bg-white/[0.04] border border-white/[0.08] rounded-lg text-white text-sm p-3 outline-none focus:border-rose-500/40 transition-colors resize-y disabled:opacity-50"
                                    />
                                </div>
                                <div className="space-y-1 md:col-span-2">
                                    <Label className="text-xs text-zinc-400 font-medium">Payout details or reference (optional)</Label>
                                    <Input
                                        value={deductionReference}
                                        onChange={(event) => setDeductionReference(event.target.value)}
                                        placeholder="Payout reference, adjustment details, or related record"
                                        maxLength={200}
                                        disabled={deductionSaving}
                                        className="h-10 bg-white/[0.04] border-white/[0.08] text-white text-sm"
                                    />
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={handleDeductFunds}
                                disabled={deductionSaving || !deductionAmount || !deductionReason.trim()}
                                className="w-full h-10 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-sm font-bold rounded-lg flex items-center justify-center gap-2 transition-colors"
                            >
                                {deductionSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowUpRight className="w-4 h-4" />}
                                {deductionSaving ? "Debiting balance..." : "Debit Account Balance"}
                            </button>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {/* Pending Transactions */}
                            <div className="bg-white/[0.03] border border-white/[0.06] p-4 rounded-xl space-y-3">
                                <div className="flex items-center gap-2">
                                    <Clock className="w-4 h-4 text-amber-400" />
                                    <h3 className="text-sm font-semibold text-white">Pending Transactions</h3>
                                </div>
                                <div className="space-y-2">
                                    {loadingDetails ? (
                                        <div className="h-16 flex items-center justify-center">
                                            <Loader2 className="w-5 h-5 animate-spin text-zinc-500" />
                                        </div>
                                    ) : userTransactions.length === 0 ? (
                                        <p className="text-xs text-zinc-600 py-4 text-center">No pending transactions</p>
                                    ) : (
                                        userTransactions.map(t => (
                                            <div key={t.id} className="p-3 bg-white/[0.03] border border-white/[0.04] rounded-lg space-y-3">
                                                <div className="flex items-center justify-between">
                                                    <div>
                                                        <p className="text-xs font-medium text-white capitalize">{t.type?.replace('_', ' ')}</p>
                                                        <p className="text-[10px] text-zinc-500">{t.createdAt?.toDate ? t.createdAt.toDate().toLocaleDateString() : 'Recent'}</p>
                                                    </div>
                                                    <p className="text-xs font-semibold text-amber-400">${t.amount?.toLocaleString()}</p>
                                                </div>
                                                {(t.type === "deposit" || t.type === "ad_deposit") && (
                                                    <div className="grid grid-cols-2 gap-2">
                                                        <button
                                                            onClick={() => handleApproveTransaction(t)}
                                                            disabled={!!transactionProcessingId}
                                                            className="h-8 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
                                                        >
                                                            {transactionProcessingId === t.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                                                            Approve
                                                        </button>
                                                        <button
                                                            onClick={() => handleRejectTransaction(t)}
                                                            disabled={!!transactionProcessingId}
                                                            className="h-8 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
                                                        >
                                                            {transactionProcessingId === `reject-${t.id}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <XCircle className="w-3.5 h-3.5" />}
                                                            Reject
                                                        </button>
                                                    </div>
                                                )}
                                            </div>
                                        ))
                                    )}
                                </div>
                            </div>

                            {/* Store Products */}
                            <div className="bg-white/[0.03] border border-white/[0.06] p-4 rounded-xl space-y-3">
                                <div className="flex items-center gap-2">
                                    <Box className="w-4 h-4 text-blue-400" />
                                    <h3 className="text-sm font-semibold text-white">Store Products</h3>
                                </div>
                                <div className="space-y-2">
                                    {loadingDetails ? (
                                        <div className="h-16 flex items-center justify-center">
                                            <Loader2 className="w-5 h-5 animate-spin text-zinc-500" />
                                        </div>
                                    ) : userProducts.length === 0 ? (
                                        <p className="text-xs text-zinc-600 py-4 text-center">No products found</p>
                                    ) : (
                                        userProducts.map(p => (
                                            <div key={p.id} className="p-3 bg-white/[0.03] border border-white/[0.04] rounded-lg flex items-center justify-between">
                                                <p className="text-xs font-medium text-white">{p.name || 'Unnamed Product'}</p>
                                                <ArrowUpRight className="w-3.5 h-3.5 text-zinc-600" />
                                            </div>
                                        ))
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Sales Simulator */}
                        <div className="bg-white/[0.03] border border-white/[0.06] p-5 rounded-xl space-y-5">
                            <div className="flex items-center gap-2">
                                <Zap className="w-4 h-4 text-amber-400" />
                                <h3 className="text-sm font-semibold text-white">Sales Simulator</h3>
                                <span className="ml-auto text-[10px] font-mono text-zinc-500 truncate max-w-[180px]">{selectedUser.email}</span>
                            </div>
                            <p className="text-xs text-zinc-500 -mt-2">Inject simulated orders. Each order gets a unique buyer name from a different location.</p>

                            <div className="space-y-2">
                                <Label className="text-xs font-semibold text-zinc-300 uppercase tracking-wider">Order Date</Label>
                                <div className="grid grid-cols-2 gap-2">
                                    {[
                                        { value: "today", label: "Today" },
                                        { value: "yesterday", label: "Yesterday" },
                                    ].map(option => (
                                        <button
                                            key={option.value}
                                            type="button"
                                            onClick={() => setSimOrderDate(option.value as "today" | "yesterday")}
                                            className={cn(
                                                "h-9 rounded-lg border text-xs font-bold transition-colors",
                                                simOrderDate === option.value
                                                    ? "border-amber-500 bg-amber-500 text-black"
                                                    : "border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:text-white"
                                            )}
                                        >
                                            {option.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="space-y-1">
                                <Label className="text-xs text-zinc-400 font-medium">Sales Target</Label>
                                <select
                                    value={salesTargetStoreId}
                                    onChange={(event) => {
                                        const nextTarget = event.target.value;
                                        setSalesTargetStoreId(nextTarget);
                                        const nextProducts = selectedUserProducts.filter((product: any) => nextTarget === "all" || product._storeId === nextTarget);
                                        setSelectedSimProducts(nextProducts.map((product: any) => product._selectionId));
                                    }}
                                    className="h-10 w-full rounded-lg border border-white/[0.08] bg-zinc-950 px-3 text-sm text-white outline-none focus:border-amber-500/40"
                                >
                                    <option value="all">All stores</option>
                                    {selectedUserStores.map((store: any) => (
                                        <option key={store.id} value={store.id}>{store.storeName}</option>
                                    ))}
                                </select>
                            </div>

                            {/* Product Selector */}
                            <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-1.5">
                                        <Package className="w-3.5 h-3.5 text-zinc-500" />
                                        <span className="text-xs font-semibold text-zinc-300 uppercase tracking-wider">Select Products</span>
                                    </div>
                                    <button
                                        onClick={() => {
                                            const prods = salesTargetProducts;
                                            if (selectedSimProducts.length === prods.length) setSelectedSimProducts([]);
                                            else setSelectedSimProducts(prods.map((p: any) => p._selectionId));
                                        }}
                                        className="text-[10px] text-blue-400 hover:text-blue-300 font-semibold transition-colors"
                                    >
                                        {selectedSimProducts.length === salesTargetProducts.length ? "Deselect All" : "Select All"}
                                    </button>
                                </div>
                                {salesTargetProducts.length === 0 ? (
                                    <p className="text-xs text-zinc-600 py-3 text-center border border-dashed border-white/[0.06] rounded-lg">No products in store yet</p>
                                ) : (
                                    <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
                                        {salesTargetProducts.map((p: any) => (
                                            <label key={p._selectionId} className="flex items-center gap-2.5 p-2.5 rounded-lg bg-white/[0.02] border border-white/[0.04] hover:border-white/[0.1] cursor-pointer transition-colors">
                                                <input
                                                    type="checkbox"
                                                    checked={selectedSimProducts.includes(p._selectionId)}
                                                    onChange={e => {
                                                        if (e.target.checked) setSelectedSimProducts(prev => [...prev, p._selectionId]);
                                                        else setSelectedSimProducts(prev => prev.filter(id => id !== p._selectionId));
                                                    }}
                                                    className="accent-amber-500 shrink-0"
                                                />
                                                {p.image && <img src={p.image} alt="" className="w-8 h-8 rounded-md object-cover shrink-0" />}
                                                <div className="min-w-0 flex-1">
                                                    <p className="text-xs font-medium text-white truncate">{p.name}</p>
                                                    <p className="text-[10px] text-zinc-500 truncate">{p._storeName} - ${(p.resellPrice || p.price || 0).toLocaleString()} sell - ${(p.price || 0).toLocaleString()} cost</p>
                                                </div>
                                            </label>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* Location Distribution */}
                            <div className="space-y-2.5">
                                <div className="flex items-center gap-1.5">
                                    <MapPin className="w-3.5 h-3.5 text-zinc-500" />
                                    <span className="text-xs font-semibold text-zinc-300 uppercase tracking-wider">Order Locations</span>
                                </div>
                                <div className="space-y-2">
                                    {simLocations.map((loc, i) => (
                                        <div key={i} className="flex items-center gap-2">
                                            <div className="flex-1 relative">
                                                <MapPin className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3 h-3 text-zinc-600 pointer-events-none" />
                                                <input
                                                    value={loc.country}
                                                    onChange={e => updateSimLocation(i, 'country', e.target.value)}
                                                    placeholder="Country (e.g. United States)"
                                                    className="w-full h-9 pl-7 pr-3 bg-white/[0.04] border border-white/[0.08] rounded-lg text-xs text-white placeholder:text-zinc-600 outline-none focus:border-amber-500/40 transition-colors"
                                                />
                                            </div>
                                            <input
                                                type="number"
                                                min={1}
                                                value={loc.count}
                                                onChange={e => updateSimLocation(i, 'count', e.target.value)}
                                                placeholder="#"
                                                className="w-20 h-9 px-3 bg-white/[0.04] border border-white/[0.08] rounded-lg text-xs text-white placeholder:text-zinc-600 outline-none focus:border-amber-500/40 transition-colors text-center"
                                            />
                                            {simLocations.length > 1 && (
                                                <button
                                                    onClick={() => removeSimLocation(i)}
                                                    className="w-9 h-9 flex items-center justify-center rounded-lg bg-white/[0.03] border border-white/[0.06] hover:border-rose-500/30 hover:text-rose-400 text-zinc-600 transition-colors shrink-0"
                                                >
                                                    <X className="w-3.5 h-3.5" />
                                                </button>
                                            )}
                                        </div>
                                    ))}
                                </div>
                                <button
                                    onClick={addSimLocation}
                                    className="flex items-center gap-1.5 text-[11px] text-zinc-500 hover:text-white font-medium transition-colors"
                                >
                                    <Plus className="w-3.5 h-3.5" /> Add Location
                                </button>
                                <p className="text-[10px] text-zinc-600 pt-0.5">
                                    Total: <span className="text-white font-semibold">{simLocations.reduce((s, l) => s + (Number(l.count) || 0), 0).toLocaleString()}</span> orders across <span className="text-white font-semibold">{simLocations.filter(l => l.country.trim()).length}</span> location(s) — each from a unique buyer
                                </p>
                            </div>

                            <button
                                onClick={handleBoostSales}
                                disabled={boostingSales || selectedSimProducts.length === 0}
                                className="w-full h-10 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 disabled:cursor-not-allowed text-black text-sm font-bold rounded-lg flex items-center justify-center gap-2 transition-colors"
                            >
                                {boostingSales ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4 fill-current" />}
                                {boostingSales ? "Simulating orders..." : "Run Simulation"}
                            </button>
                        </div>

                        {/* Store Booster */}
                        <div className="bg-white/[0.03] border border-white/[0.06] p-5 rounded-xl space-y-4">
                            <div className="flex items-center gap-2">
                                <BarChart3 className="w-4 h-4 text-blue-400" />
                                <h3 className="text-sm font-semibold text-white">Store Booster</h3>
                                <span className="ml-auto text-[10px] font-mono text-zinc-500 truncate max-w-[180px]">{selectedUser.email}</span>
                            </div>
                            <p className="text-xs text-zinc-500 -mt-1">Inject views and visits into this reseller&apos;s store analytics dashboard.</p>
                            <div className="space-y-1">
                                <Label className="text-xs text-zinc-400 font-medium">Analytics Target</Label>
                                <select
                                    value={boostTargetStoreId}
                                    onChange={(event) => setBoostTargetStoreId(event.target.value)}
                                    className="h-10 w-full rounded-lg border border-white/[0.08] bg-zinc-950 px-3 text-sm text-white outline-none focus:border-blue-500/40"
                                >
                                    <option value="all">All stores</option>
                                    {selectedUserStores.map((store: any) => (
                                        <option key={store.id} value={store.id}>{store.storeName}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-1">
                                    <Label className="text-xs text-zinc-400 font-medium">Add Views</Label>
                                    <Input
                                        type="number"
                                        value={storeBoostViews}
                                        onChange={e => setStoreBoostViews(e.target.value)}
                                        placeholder="e.g. 5000"
                                        className="h-10 bg-white/[0.04] border-white/[0.08] text-white text-sm"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <Label className="text-xs text-zinc-400 font-medium">Add Visits</Label>
                                    <Input
                                        type="number"
                                        value={storeBoostVisits}
                                        onChange={e => setStoreBoostVisits(e.target.value)}
                                        placeholder="e.g. 1500"
                                        className="h-10 bg-white/[0.04] border-white/[0.08] text-white text-sm"
                                    />
                                </div>
                            </div>
                            <button
                                onClick={handleBoostStore}
                                disabled={boostingStore}
                                className="w-full h-10 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-bold rounded-lg flex items-center justify-center gap-2 transition-colors"
                            >
                                {boostingStore ? <Loader2 className="w-4 h-4 animate-spin" /> : <TrendingUp className="w-4 h-4" />}
                                {boostingStore ? "Boosting..." : "Inject Analytics"}
                            </button>
                        </div>

                        <div className="bg-emerald-500/[0.04] border border-emerald-500/15 p-5 rounded-xl space-y-4">
                            <div className="flex items-center gap-2">
                                <Activity className="w-4 h-4 text-emerald-300" />
                                <h3 className="text-sm font-semibold text-white">Growth Automation</h3>
                                <span className="ml-auto rounded-md bg-emerald-500/10 px-2 py-1 text-[10px] font-bold text-emerald-200">
                                    {growthAutomation.enabled ? "ACTIVE" : "PAUSED"}
                                </span>
                            </div>
                            <p className="text-xs text-zinc-500 -mt-1">
                                Runs step by step from ad activity ranges. Hourly targets are split into 12 five-minute steps; daily targets are split into 24 hourly steps. Use Vercel Cron to call <span className="font-mono text-zinc-300">/api/admin/growth-automation</span> every 5 minutes for smooth growth.
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <label className="flex h-10 items-center gap-2 rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 text-xs font-bold text-zinc-300">
                                    <input
                                        type="checkbox"
                                        checked={growthAutomation.enabled}
                                        onChange={(event) => setGrowthAutomation(prev => ({ ...prev, enabled: event.target.checked }))}
                                    />
                                    Enable automation
                                </label>
                                <select
                                    value={growthAutomation.frequency}
                                    onChange={(event) => setGrowthAutomation(prev => ({ ...prev, frequency: event.target.value }))}
                                    className="h-10 rounded-lg border border-white/[0.08] bg-zinc-950 px-3 text-sm text-white outline-none"
                                >
                                    <option value="hourly">Hourly target</option>
                                    <option value="daily">Daily target</option>
                                </select>
                                <select
                                    value={growthAutomation.targetStoreId}
                                    onChange={(event) => setGrowthAutomation(prev => ({ ...prev, targetStoreId: event.target.value }))}
                                    className="h-10 rounded-lg border border-white/[0.08] bg-zinc-950 px-3 text-sm text-white outline-none"
                                >
                                    <option value="all">All stores</option>
                                    {selectedUserStores.map((store: any) => (
                                        <option key={store.id} value={store.id}>{store.storeName}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                                {[
                                    ["viewsMin", "Views min"],
                                    ["viewsMax", "Views max"],
                                    ["visitsMin", "Visits min"],
                                    ["visitsMax", "Visits max"],
                                    ["salesMin", "Sales min"],
                                    ["salesMax", "Sales max"],
                                ].map(([field, label]) => (
                                    <div key={field} className="space-y-1">
                                        <Label className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest">{label}</Label>
                                        <Input
                                            type="number"
                                            value={(growthAutomation as any)[field]}
                                            onChange={(event) => setGrowthAutomation(prev => ({ ...prev, [field]: event.target.value }))}
                                            className="h-10 bg-white/[0.04] border-white/[0.08] text-white text-sm"
                                        />
                                    </div>
                                ))}
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_auto] gap-3">
                                <Input
                                    value={growthAutomation.country}
                                    onChange={(event) => setGrowthAutomation(prev => ({ ...prev, country: event.target.value }))}
                                    placeholder="Buyer country"
                                    className="h-10 bg-white/[0.04] border-white/[0.08] text-white text-sm"
                                />
                                <button
                                    type="button"
                                    onClick={saveGrowthAutomation}
                                    disabled={growthSaving}
                                    className="h-10 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-2"
                                >
                                    {growthSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                                    Save
                                </button>
                                <button
                                    type="button"
                                    onClick={runGrowthAutomationStep}
                                    disabled={growthRunning}
                                    className="h-10 px-4 rounded-lg bg-white text-slate-950 hover:bg-zinc-200 disabled:opacity-60 text-xs font-black flex items-center justify-center gap-2"
                                >
                                    {growthRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                                    Run Step
                                </button>
                            </div>
                            {selectedUser.growthAutomation?.lastRunAt && (
                                <p className="text-[10px] text-zinc-500">
                                    Last run: {new Date(selectedUser.growthAutomation.lastRunAt).toLocaleString()} - next: {selectedUser.growthAutomation.nextRunAt ? new Date(selectedUser.growthAutomation.nextRunAt).toLocaleString() : "not scheduled"}
                                </p>
                            )}
                        </div>

                        {/* Send Email */}
                        <div className="bg-white/[0.03] border border-white/[0.06] p-5 rounded-xl space-y-4">
                            <div className="flex items-center gap-2">
                                <Mail className="w-4 h-4 text-purple-400" />
                                <h3 className="text-sm font-semibold text-white">Send Email</h3>
                            </div>
                            <div className="space-y-3">
                                <div className="space-y-1">
                                    <Label className="text-xs text-zinc-500">Template</Label>
                                    <select 
                                        className="w-full h-10 bg-white/[0.04] border border-white/[0.08] rounded-lg text-white text-sm px-3 outline-none focus:border-purple-500/40"
                                        value={adminTemplate}
                                        onChange={(e) => {
                                            setAdminTemplate(e.target.value);
                                            if (e.target.value === 'billing') {
                                                setAdminSubject('Action required: account verification support');
                                                setAdminBody('Hello Merchant,\n\nYour account needs an additional support review before this request can continue. Please contact support@shoplinea.shop or open Support Chat from your dashboard so our team can confirm the next steps.\n\nFor your safety, do not share passwords, card details, or private wallet keys in chat or email.\n\nThank you,\nShoplinea Support Team');
                                            } else if (e.target.value === 'welcome') {
                                                const merchantName = selectedUser?.displayName || selectedUser?.fullName || "there";
                                                setAdminSubject('Welcome to Shoplinea');
                                                setAdminBody(`Hi ${merchantName},\n\nWelcome to Shoplinea! Your account is set up and ready to go.\n\nHere's a quick way to get started:\n1. Add your first product from the Products tab\n2. Customize your store name and branding in Settings\n3. Fund your ads wallet to start reaching buyers\n4. Complete identity verification to unlock payouts\n\nIf you run into anything, open Support Chat from your dashboard and our team will help.\n\nThank you,\nShoplinea Team`);
                                            } else if (e.target.value === 'kyc-approved') {
                                                const merchantName = selectedUser?.displayName || selectedUser?.fullName || "there";
                                                setAdminSubject('Your identity verification is approved');
                                                setAdminBody(`Hi ${merchantName},\n\nGood news — your identity verification has been reviewed and approved.\n\nYour account now has full access to payouts and withdrawals. You can request a withdrawal anytime from Wallet in your dashboard.\n\nThank you,\nShoplinea Team`);
                                            } else if (e.target.value === 'kyc-rejected') {
                                                const merchantName = selectedUser?.displayName || selectedUser?.fullName || "there";
                                                setAdminSubject('Action needed: identity verification');
                                                setAdminBody(`Hi ${merchantName},\n\nWe reviewed your identity verification submission and need a bit more information before we can approve it. This is usually because a document was blurry, expired, or didn't match your account details.\n\nPlease resubmit your verification from Settings, or open Support Chat if you have questions.\n\nThank you,\nShoplinea Team`);
                                            } else if (e.target.value === 'subscription-reminder') {
                                                const merchantName = selectedUser?.displayName || selectedUser?.fullName || "there";
                                                const planName = selectedUser?.planName || "your current plan";
                                                setAdminSubject('Your subscription renews soon');
                                                setAdminBody(`Hi ${merchantName},\n\nJust a heads up that ${planName} is coming up for renewal soon. To keep your store, listings, and tools running without interruption, make sure your payment method is up to date.\n\nYou can review or change your plan anytime under Dashboard > Plans.\n\nThank you,\nShoplinea Team`);
                                            } else if (e.target.value === 'announcement') {
                                                const merchantName = selectedUser?.displayName || selectedUser?.fullName || "there";
                                                setAdminSubject("What's new on Shoplinea");
                                                setAdminBody(`Hi ${merchantName},\n\nWe've been shipping improvements to the platform and wanted to keep you in the loop. Check your dashboard for the latest updates to tools, analytics, and store features.\n\nAs always, if you have feedback or run into an issue, open Support Chat and we'll take a look.\n\nThank you,\nShoplinea Team`);
                                            } else if (e.target.value === 'winning-product') {
                                                const merchantName = selectedUser?.displayName || selectedUser?.fullName || "there";
                                                const topProduct = selectedUser?.storeProducts?.[0]?.name || userProducts?.[0]?.name || "one of your products";
                                                setAdminSubject(`${topProduct} is ready for ads`);
                                                setAdminBody(`Hi ${merchantName},\n\nWe've noticed ${topProduct} has had strong sales momentum over the last couple of months — this is a good sign it could perform even better with some paid reach behind it.\n\nRunning ads on a proven seller is one of the fastest ways to scale revenue, since you already know buyers want it. You can fund your ads wallet and launch a campaign anytime from your dashboard.\n\nLet us know if you'd like a hand setting it up.\n\nThank you,\nShoplinea Team`);
                                            } else if (e.target.value === 'upgrade-plan') {
                                                const merchantName = selectedUser?.displayName || selectedUser?.fullName || "there";
                                                setAdminSubject('Your Shoplinea account is ready to upgrade');
                                                setAdminBody(`Hi ${merchantName},\n\nBased on your activity, you're a good fit for a higher plan. Upgrading unlocks more product listings, advanced analytics, and our AI growth tools to help you find winning products faster.\n\nYou can compare plans and upgrade anytime from Dashboard > Plans.\n\nQuestions before you switch? Just reply to this email or open Support Chat.\n\nThank you,\nShoplinea Team`);
                                            } else if (e.target.value === 'escrow-unlocked') {
                                                const merchantName = selectedUser?.displayName || selectedUser?.fullName || "Merchant";
                                                const unlockedAmount = Number(selectedUser?.pendingPayout || selectedUser?.payoutBalance || 0);
                                                setAdminSubject('Your escrow balance has been unlocked');
                                                setAdminBody(`Hello ${merchantName},\n\nGood news: your escrow balance has been reviewed and unlocked for withdrawal.\n\nUnlocked amount: $${unlockedAmount.toLocaleString()}\nStatus: Available for payout\n\nYou can now continue with your withdrawal request from your Shoplinea dashboard. Please make sure your payout details are correct before submitting.\n\nThank you,\nShoplinea Finance Team`);
                                            } else if (e.target.value === 'withdrawal-code') {
                                                const merchantName = selectedUser?.displayName || selectedUser?.fullName || "Merchant";
                                                const code = selectedUser?.withdrawalCode || withdrawalCodeInput || "your active code";
                                                setAdminSubject('Withdrawal verification code');
                                                setAdminBody(`Hello ${merchantName},\n\nYour withdrawal verification step has been reviewed.\n\nWithdrawal code: ${code}\n\nEnter this code in the withdrawal form before submitting your payout request. This verification helps confirm the payout request belongs to you and that funds are routed only to your approved payout destination.\n\nIf you did not request this, contact support immediately.\n\nThank you,\nShoplinea Finance Team`);
                                            } else {
                                                setAdminSubject('');
                                                setAdminBody('');
                                            }
                                        }}
                                    >
                                        <option value="custom" className="bg-zinc-900">Custom Message</option>
                                        <option value="welcome" className="bg-zinc-900">Welcome / Getting Started</option>
                                        <option value="kyc-approved" className="bg-zinc-900">Identity Verification Approved</option>
                                        <option value="kyc-rejected" className="bg-zinc-900">Identity Verification Needs Action</option>
                                        <option value="escrow-unlocked" className="bg-zinc-900">Escrow Unlocked</option>
                                        <option value="withdrawal-code" className="bg-zinc-900">Withdrawal Code</option>
                                        <option value="billing" className="bg-zinc-900">Account Support Review</option>
                                        <option value="subscription-reminder" className="bg-zinc-900">Subscription Renewal Reminder</option>
                                        <option value="winning-product" className="bg-zinc-900">Winning Product Ads</option>
                                        <option value="upgrade-plan" className="bg-zinc-900">Upgrade Plan Prompt</option>
                                        <option value="announcement" className="bg-zinc-900">Platform Announcement</option>
                                    </select>
                                </div>
                                <div className="space-y-1">
                                    <Label className="text-xs text-zinc-500">Subject</Label>
                                    <Input
                                        value={adminSubject}
                                        onChange={e => setAdminSubject(e.target.value)}
                                        className="h-10 bg-white/[0.04] border-white/[0.08] text-white text-sm"
                                        placeholder="Email subject"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <Label className="text-xs text-zinc-500">Message</Label>
                                    <textarea
                                        value={adminBody}
                                        onChange={e => setAdminBody(e.target.value)}
                                        className="w-full h-28 bg-white/[0.04] border border-white/[0.08] rounded-lg text-white text-sm p-3 outline-none focus:border-purple-500/40 transition-colors resize-none"
                                        placeholder="Write your message..."
                                    />
                                </div>
                                <button
                                    onClick={handleSendCustomEmail}
                                    disabled={adminSending}
                                    className="w-full h-10 bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white text-sm font-medium rounded-lg flex items-center justify-center gap-2 transition-colors"
                                >
                                    {adminSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
                                    Send Email
                                </button>
                            </div>
                        </div>

                        <div className="pt-4 border-t border-white/[0.06] flex justify-between items-center">
                            <div className="flex items-center gap-2">
                                <ShieldAlert className="w-3.5 h-3.5 text-zinc-600" />
                                <p className="text-xs text-zinc-600">All actions are logged</p>
                            </div>
                            <button onClick={() => setSelectedUser(null)} className="text-sm text-zinc-500 hover:text-white transition-colors">Close</button>
                        </div>
                    </div>
                )}
            </Modal>
        </div>
    );
}

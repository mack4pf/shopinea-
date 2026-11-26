"use client";

import { useState, useEffect } from "react";
import { auth, db } from "@/lib/firebase/config";
import { collection, query, where, getDocs, doc, getDoc } from "firebase/firestore";
import { onAuthStateChanged } from "firebase/auth";
import { PracticeBadge, loadPracticeOrders, usePracticeVisibility, usePracticeVisible } from "@/components/zenad/practice";
import { Users, Search, Mail, MapPin, BadgeCheck, TrendingUp, Loader2, Calendar, Globe } from "lucide-react";
import { useCurrency } from "@/hooks/useCurrency";

function toValidDate(value: any): Date | null {
    const date = value?.toDate ? value.toDate() : (value ? new Date(value) : null);
    return date && !Number.isNaN(date.getTime()) ? date : null;
}
const safeText = (value: unknown, fallback = "") => {
    const text = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
    return text || fallback;
};
const FALLBACK_FIRST_NAMES = ["Olivia", "Emma", "Sophia", "Mia", "Amelia", "Ava", "Luna", "Ella", "Isabella", "Charlotte", "James", "Noah", "Liam", "Lucas", "Ethan", "Mason", "Logan", "Oliver", "Carter", "Aiden"];
const FALLBACK_LAST_NAMES = ["Davis", "Wilson", "Taylor", "Brown", "Johnson", "Miller", "Anderson", "Thomas", "Moore", "Garcia", "Smith", "Martin", "White", "Harris", "Clark", "Lewis", "Walker", "Hall", "Allen", "Young"];
const hashText = (value: string) => value.split("").reduce((sum, char) => sum + char.charCodeAt(0), 0);
const customerDisplayName = (order: any) => {
    const rawName = safeText(order?.customerName);
    if (rawName && rawName.toLowerCase() !== "ad campaign buyer" && rawName.toLowerCase() !== "ads campaign buyer") {
        return rawName;
    }
    const seed = safeText(order?.customerId || order?.id || order?.productName || order?.createdAt, "buyer");
    const hash = hashText(seed);
    return `${FALLBACK_FIRST_NAMES[hash % FALLBACK_FIRST_NAMES.length]} ${FALLBACK_LAST_NAMES[(hash * 7) % FALLBACK_LAST_NAMES.length]}`;
};

export default function CustomersPage() {
    const [user, setUser] = useState<any>(null);
    const [userData, setUserData] = useState<any>(null);
    const [customers, setCustomers] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState("");
    const currency = useCurrency(userData);
    // Re-runs the load below when the admin flips the practice show/hide switch.
    const [practiceTick, setPracticeTick] = useState(0);
    usePracticeVisibility(() => setPracticeTick((t) => t + 1));
    const practiceVisible = usePracticeVisible();

    useEffect(() => {
        const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
            if (firebaseUser) {
                setUser(firebaseUser);
                try {
                    const userDoc = await getDoc(doc(db, "users", firebaseUser.uid));
                    if (userDoc.exists()) setUserData(userDoc.data());

                    const ordersQuery = query(collection(db, "orders"), where("resellerId", "==", firebaseUser.uid));
                    const ordersSnap = await getDocs(ordersQuery);
                    // Practice orders from Zenad AI join in; their customers carry the Practice tag.
                    const orders = [...ordersSnap.docs.map(doc => doc.data()), ...(await loadPracticeOrders(firebaseUser.uid))];

                    const customerMap: Record<string, any> = {};
                    orders.forEach(o => {
                        // Key by name (trimmed lower) — each unique buyer name is its own customer
                        const key = (o.customerEmail || (o.customerId && o.customerId !== "guest" ? o.customerId : null) || `${customerDisplayName(o)}-${o.customerCity || ''}-${o.customerCountry || ''}`)
                            .toString()
                            .trim()
                            .toLowerCase();
                        const orderDate = toValidDate(o.createdAt);

                        if (!customerMap[key]) {
                            customerMap[key] = {
                                name: customerDisplayName(o),
                                email: o.customerEmail || null,
                                city: o.customerCity || null,
                                country: o.customerCountry || null,
                                totalSpent: 0, orderCount: 0, lastOrder: o.createdAt,
                                isVerified: o.status === 'delivered' || o.status === 'shipped',
                                practice: !!o.practice
                            };
                        }
                        customerMap[key].totalSpent += Number(o.resellPrice || 0);
                        customerMap[key].orderCount += 1;
                        if (o.status === 'delivered' || o.status === 'shipped') customerMap[key].isVerified = true;
                        if (!customerMap[key].city && o.customerCity) customerMap[key].city = o.customerCity;
                        if (!customerMap[key].country) {
                            customerMap[key].country = o.customerCountry || o.cardPayment?.billingCountry || o.country || (typeof o.customerAddress === "string" ? o.customerAddress.split(",").filter(Boolean).pop()?.trim() : null);
                        }

                        const currentLastOrderDate = toValidDate(customerMap[key].lastOrder);
                        if (orderDate && (!currentLastOrderDate || orderDate > currentLastOrderDate)) {
                            customerMap[key].lastOrder = o.createdAt;
                        }
                    });
                    setCustomers(Object.values(customerMap).sort((a, b) => b.totalSpent - a.totalSpent));
                } catch (err) { console.error("Error fetching customers:", err); }
            }
            setLoading(false);
        });
        return () => unsubscribe();
    }, [practiceTick]); // practiceTick: re-load when the admin shows/hides practice data

    const getCurrencySymbol = (code: string = "USD") => {
        switch (code) { case "EUR": return "€"; case "GBP": return "£"; default: return "$"; }
    };
    const currencySymbol = getCurrencySymbol(userData?.currency);

    // Active = bought something in the last 3 days.
    const activeThisWeekCount = customers.filter(c => {
        const lastOrderDate = toValidDate(c.lastOrder);
        if (!lastOrderDate) return false;
        const sevenDaysAgo = new Date(); sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 3);
        return lastOrderDate > sevenDaysAgo;
    }).length;

    const realCustomers = customers;
    const totalLTV = realCustomers.reduce((acc, curr) => acc + curr.totalSpent, 0);
    const avgLTV = realCustomers.length > 0 ? totalLTV / realCustomers.length : 0;
    const repeatCustomers = realCustomers.filter(c => c.orderCount > 1).length;
    const practiceTotal = customers.filter(c => c.practice).length; // practice customers from Zenad AI are included (development only)

const filteredCustomers = customers.filter(c =>
        (c.name || "").toString().toLowerCase().includes(searchQuery.toLowerCase()) ||
        (c.city || "").toString().toLowerCase().includes(searchQuery.toLowerCase()) ||
        (c.country || "").toString().toLowerCase().includes(searchQuery.toLowerCase()) ||
        (c.email || "").toString().toLowerCase().includes(searchQuery.toLowerCase())
    );

    if (loading) return (
        <div className="h-[80vh] flex items-center justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
        </div>
    );

    const statCards = [
        { label: "Total Customers", value: realCustomers.length, icon: Users, iconColor: "text-blue-500", iconBg: "bg-blue-500/10" },
        { label: "Repeat Buyers", value: repeatCustomers, icon: BadgeCheck, iconColor: "text-emerald-500", iconBg: "bg-emerald-500/10" },
        { label: "Avg. Spend", value: currency.money(avgLTV, { maximumFractionDigits: 0 }), icon: TrendingUp, iconColor: "text-violet-500", iconBg: "bg-violet-500/10" },
        { label: "Active (3d)", value: activeThisWeekCount, icon: Calendar, iconColor: "text-amber-500", iconBg: "bg-amber-500/10" },
    ];

    return (
        <div className="space-y-6 animate-in fade-in duration-500 pb-20">
            {/* Header */}
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-white">Customers</h1>
                    <p className="text-sm text-zinc-500 mt-1">Track your buyers and their purchase history.</p>
                    {practiceVisible && practiceTotal > 0 && <p className="text-xs text-zinc-500 mt-1">Includes {practiceTotal.toLocaleString()} practice customers from Zenad AI<PracticeBadge show /></p>}
                </div>
                <div className="text-right">
                    <p className="text-xs text-zinc-500">Total Lifetime Value</p>
                    <p className="text-xl font-bold text-white">{currency.money(totalLTV)}</p>
                </div>
            </div>

            {/* Stats */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {statCards.map((card, i) => (
                    <div key={i} className="bg-white/[0.03] border border-white/[0.06] rounded-xl p-5 hover:bg-white/[0.05] transition-colors">
                        <div className="flex items-center justify-between mb-4">
                            <span className="text-xs font-medium text-zinc-500">{card.label}</span>
                            <div className={`w-8 h-8 ${card.iconBg} rounded-lg flex items-center justify-center`}>
                                <card.icon className={`w-4 h-4 ${card.iconColor}`} />
                            </div>
                        </div>
                        <p className="text-2xl font-bold text-white">{card.value}</p>
                    </div>
                ))}
            </div>

            {/* Table */}
            <div className="bg-white/[0.03] border border-white/[0.06] rounded-xl overflow-hidden">
                <div className="p-5 border-b border-white/[0.06] flex flex-col sm:flex-row gap-4 justify-between items-start sm:items-center">
                    <div className="relative w-full sm:max-w-xs">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-600" />
                        <input
                            placeholder="Search customers..."
                            className="w-full pl-10 pr-4 py-2.5 bg-white/[0.04] border border-white/[0.08] rounded-lg text-sm text-white placeholder:text-zinc-600 outline-none focus:border-blue-500/40 transition-colors"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                        />
                    </div>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full text-left">
                        <thead>
                            <tr className="border-b border-white/[0.04] text-xs font-medium text-zinc-500">
                                <th className="py-3 px-5">Customer</th>
                                <th className="py-3 px-4">Location</th>
                                <th className="py-3 px-4">Orders</th>
                                <th className="py-3 px-4">Total Spent</th>
                                <th className="py-3 px-5 text-right">Last Order</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.04]">
                            {filteredCustomers.length === 0 ? (
                                <tr>
                                    <td colSpan={5} className="py-16 text-center">
                                        <Users className="w-8 h-8 text-zinc-700 mx-auto mb-3" />
                                        <p className="text-sm text-zinc-500">No customers found.</p>
                                    </td>
                                </tr>
                            ) : (
                                filteredCustomers.map((c, i) => (
                                    <tr key={i} className="hover:bg-white/[0.02] transition-colors">
                                        <td className="py-4 px-5">
                                            <div className="flex items-center gap-3">
                                                <div className="w-9 h-9 rounded-full bg-white/[0.06] flex items-center justify-center text-sm font-semibold text-blue-400">
                                                    {(c.name || "G").toString()[0]}
                                                </div>
                                                <div>
                                                    <p className="text-sm font-medium text-white">{safeText(c.name, "Guest")}<PracticeBadge show={c.practice} /></p>
                                                    {c.isVerified && (
                                                        <span className="text-[10px] text-emerald-400 font-medium">Verified buyer</span>
                                                    )}
                                                </div>
                                            </div>
                                        </td>
                                        <td className="py-4 px-4">
                                            {(c.city || c.country) ? (
                                                <div className="flex items-center gap-1.5">
                                                    <MapPin className="w-3 h-3 text-zinc-600 shrink-0" />
                                                    <div>
                                                        {c.city && <p className="text-xs text-zinc-300">{safeText(c.city)}</p>}
                                                        {c.country && <p className="text-[10px] text-zinc-500">{safeText(c.country)}</p>}
                                                    </div>
                                                </div>
                                            ) : c.email ? (
                                                <div className="flex items-center gap-1.5">
                                                    <Mail className="w-3 h-3 text-zinc-600" />
                                                    <span className="text-xs text-zinc-400">{safeText(c.email)}</span>
                                                </div>
                                            ) : (
                                                <span className="text-xs text-zinc-700">—</span>
                                            )}
                                        </td>
                                        <td className="py-4 px-4">
                                            <span className="text-sm font-medium text-white">{c.orderCount}</span>
                                        </td>
                                        <td className="py-4 px-4">
                                            <p className="text-sm font-semibold text-white">{currency.money(c.totalSpent)}</p>
                                            {c.totalSpent > (avgLTV * 1.5) && (
                                                <span className="text-[10px] text-blue-400 font-medium">High value</span>
                                            )}
                                        </td>
                                        <td className="py-4 px-5 text-right">
                                            <p className="text-sm text-zinc-300">
                                                {toValidDate(c.lastOrder)?.toLocaleDateString("en-US", { month: 'short', day: 'numeric' }) || 'N/A'}
                                            </p>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
}

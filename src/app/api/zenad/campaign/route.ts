import { NextResponse } from "next/server";
import { zenadErrorMessage } from "@/lib/zenad-error";

const MAX_KEY_LENGTH = 1024;

// Sends a Shoplinea campaign to Zenad AI. Zenad starts it straight away when the seller has
// enough ad credit, or keeps it pending ("awaiting_credit") until credit is bought.
export async function POST(request: Request) {
    try {
        const body = await request.json();
        const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
        const endpoint = process.env.ZENAD_API_BASE_URL?.replace(/\/$/, "");

        if (!apiKey || apiKey.length > MAX_KEY_LENGTH) {
            return NextResponse.json({ error: "Enter a valid Zenad API key." }, { status: 400 });
        }

        if (!endpoint) {
            return NextResponse.json(
                { error: "Zenad API is not configured yet. Add ZENAD_API_BASE_URL on the server before connecting campaigns." },
                { status: 503 },
            );
        }

        const sourceProduct = body.product && typeof body.product === "object" ? body.product : {};
        const storeUrl = typeof body.storeUrl === "string" ? body.storeUrl.trim() : "";
        const objective = typeof body.objective === "string" ? body.objective : "sales";
        const rawPlatforms: unknown[] = Array.isArray(body.platforms) ? body.platforms : [];
        const platformMap: Record<string, string[]> = {
            meta: ["facebook", "instagram"],
            facebook: ["facebook"],
            instagram: ["instagram"],
            tiktok: ["tiktok"],
            google: ["google"],
            youtube: ["youtube"],
            snapchat: ["snapchat"],
        };
        const platforms = [...new Set(rawPlatforms.flatMap((platform) => platformMap[String(platform).toLowerCase()] || []))];
        const countryState = typeof body.state === "string" ? body.state.trim().slice(0, 80) : "";
        const countryCity = typeof body.city === "string" ? body.city.trim().slice(0, 80) : "";
        const countries: string[] = Array.isArray(body.countries)
            ? body.countries.filter((country: unknown) => typeof country === "string" && country.trim()).map((c: string) => c.trim().slice(0, 60)).slice(0, 10)
            : [];
        const brief = body.creativeBrief && typeof body.creativeBrief === "object" ? body.creativeBrief : {};
        const products: string[] = Array.isArray(sourceProduct.products)
            ? sourceProduct.products.filter((p: unknown) => typeof p === "string").slice(0, 20)
            : [];
        const dailyBudget = Number(body.dailyBudget);
        const rawDays = body.durationDays === null || body.durationDays === undefined ? null : Math.round(Number(body.durationDays));
        const durationDays = rawDays && rawDays >= 1 && rawDays <= 365 ? rawDays : null;

        if (!/^https?:\/\//i.test(storeUrl) || !platforms.length) {
            return NextResponse.json({ error: "Add a valid store URL and select at least one supported ad platform." }, { status: 400 });
        }
        if (!Number.isFinite(dailyBudget) || dailyBudget < 1 || dailyBudget > 100000) {
            return NextResponse.json({ error: "The daily budget must be between $1 and $100,000." }, { status: 400 });
        }

        const storeName = String(sourceProduct.storeName || "Shoplinea store").slice(0, 120);
        const description = [
            typeof brief.primaryText === "string" && brief.primaryText.trim() ? brief.primaryText.trim() : "",
            products.length ? `Products to feature: ${products.join(", ")}.` : "",
            countries.length > 1 ? `Target countries: ${countries.join(", ")}.` : "",
        ].filter(Boolean).join(" ") || "Online store selling products through a Shoplinea storefront.";

        const response = await fetch(`${endpoint}/v1/campaigns`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
                brand: {
                    name: storeName,
                    website: storeUrl,
                    description: description.slice(0, 2000),
                    country: String(countries[0] || "").slice(0, 80),
                    state: countryState,
                    city: countryCity,
                    tone: "clear and trustworthy",
                },
                goal: ["sales", "traffic", "awareness"].includes(objective) ? objective : "sales",
                platforms,
                dailyBudget,
                durationDays,
                style: "realistic",
                languages: ["English"],
                partner: "Shoplinea",
                storeName,
                targetType: sourceProduct.targetType === "products" ? "products" : "store",
                targetProducts: products,
                // The store's products (name, price, https photo); each ad features one of them.
                products: (Array.isArray(sourceProduct.items) ? sourceProduct.items : []).slice(0, 30)
                    .filter((p: any) => p && typeof p.name === "string" && p.name.trim())
                    .map((p: any) => ({ name: String(p.name).trim().slice(0, 200), price: Math.max(0, Number(p.price) || 0), image: typeof p.image === "string" && /^https:\/\//.test(p.image) ? p.image.slice(0, 1000) : "" })),
            }),
            cache: "no-store",
        });

        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
            return NextResponse.json(
                { error: zenadErrorMessage(payload?.error || payload?.message, "Zenad could not accept this campaign.") },
                { status: response.status },
            );
        }

        return NextResponse.json({
            campaignId: payload?.campaign?.id || null,
            status: payload?.campaign?.status || "review",
            endsAt: payload?.campaign?.endsAt || null,
            durationDays: payload?.campaign?.durationDays ?? durationDays,
            credit: payload?.credit
                ? { balanceCents: Number(payload.credit.balanceCents) || 0, neededCents: Number(payload.credit.neededCents) || 0 }
                : null,
            message: typeof payload?.message === "string" ? payload.message : "",
        });
    } catch {
        return NextResponse.json({ error: "Unable to connect to Zenad right now." }, { status: 500 });
    }
}

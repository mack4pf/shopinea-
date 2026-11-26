export type GeoState = { name: string; code: string };

const cache = new Map<string, Promise<unknown>>();

function cachedJson<T>(key: string, url: string, init?: RequestInit): Promise<T | null> {
    if (!cache.has(key)) {
        cache.set(key, fetch(url, init)
            .then((response) => response.ok ? response.json() : null)
            .catch(() => null));
    }
    return cache.get(key)! as Promise<T | null>;
}

export async function getStates(country: string): Promise<GeoState[]> {
    const name = country.trim();
    if (!name) return [];

    if (name.toLowerCase() === "united states") {
        const data = await cachedJson<{ data?: { iso3?: string; states?: GeoState[] } }>(
            "states-united-states",
            "https://countriesnow.space/api/v0.1/countries/states",
            { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ country: "United States" }) },
        );
        const states = data?.data?.states;
        if (Array.isArray(states)) return states.map((state) => ({ name: state.name, code: state.code || state.name })).filter((state) => state.name);
    }

    return [];
}

export async function getCities(country: string, state = ""): Promise<string[]> {
    const countryName = country.trim();
    if (!countryName) return [];

    if (state.trim()) {
        const data = await cachedJson<{ data?: string[] }>(
            `cities-${countryName}-${state}`,
            "https://countriesnow.space/api/v0.1/countries/state/cities",
            { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ country: countryName, state: state.trim() }) },
        );
        if (Array.isArray(data?.data) && data.data.length) return data.data;
    }

    const data = await cachedJson<{ data?: string[] }>(
        `cities-${countryName}`,
        "https://countriesnow.space/api/v0.1/countries/cities",
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ country: countryName }) },
    );
    return Array.isArray(data?.data) ? data.data : [];
}

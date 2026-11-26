"use client";

// Search and pick countries: type to filter, tap to add. Works with a mouse, a keyboard and on phones.
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

export const COUNTRIES = [
    "Afghanistan", "Albania", "Algeria", "Andorra", "Angola", "Antigua and Barbuda", "Argentina", "Armenia", "Australia", "Austria", "Azerbaijan",
    "Bahamas", "Bahrain", "Bangladesh", "Barbados", "Belarus", "Belgium", "Belize", "Benin", "Bhutan", "Bolivia", "Bosnia and Herzegovina", "Botswana",
    "Brazil", "Brunei", "Bulgaria", "Burkina Faso", "Burundi", "Cabo Verde", "Cambodia", "Cameroon", "Canada", "Central African Republic", "Chad", "Chile",
    "China", "Colombia", "Comoros", "Congo", "Costa Rica", "Côte d'Ivoire", "Croatia", "Cuba", "Cyprus", "Czechia", "Democratic Republic of the Congo",
    "Denmark", "Djibouti", "Dominica", "Dominican Republic", "Ecuador", "Egypt", "El Salvador", "Equatorial Guinea", "Eritrea", "Estonia", "Eswatini",
    "Ethiopia", "Fiji", "Finland", "France", "Gabon", "Gambia", "Georgia", "Germany", "Ghana", "Greece", "Grenada", "Guatemala", "Guinea", "Guinea-Bissau",
    "Guyana", "Haiti", "Honduras", "Hong Kong", "Hungary", "Iceland", "India", "Indonesia", "Iran", "Iraq", "Ireland", "Israel", "Italy", "Jamaica", "Japan",
    "Jordan", "Kazakhstan", "Kenya", "Kiribati", "Kosovo", "Kuwait", "Kyrgyzstan", "Laos", "Latvia", "Lebanon", "Lesotho", "Liberia", "Libya", "Liechtenstein",
    "Lithuania", "Luxembourg", "Macau", "Madagascar", "Malawi", "Malaysia", "Maldives", "Mali", "Malta", "Marshall Islands", "Mauritania", "Mauritius", "Mexico",
    "Micronesia", "Moldova", "Monaco", "Mongolia", "Montenegro", "Morocco", "Mozambique", "Myanmar", "Namibia", "Nauru", "Nepal", "Netherlands", "New Zealand",
    "Nicaragua", "Niger", "Nigeria", "North Korea", "North Macedonia", "Norway", "Oman", "Pakistan", "Palau", "Palestine", "Panama", "Papua New Guinea",
    "Paraguay", "Peru", "Philippines", "Poland", "Portugal", "Puerto Rico", "Qatar", "Romania", "Russia", "Rwanda", "Saint Kitts and Nevis", "Saint Lucia",
    "Saint Vincent and the Grenadines", "Samoa", "San Marino", "São Tomé and Príncipe", "Saudi Arabia", "Senegal", "Serbia", "Seychelles", "Sierra Leone",
    "Singapore", "Slovakia", "Slovenia", "Solomon Islands", "Somalia", "South Africa", "South Korea", "South Sudan", "Spain", "Sri Lanka", "Sudan", "Suriname",
    "Sweden", "Switzerland", "Syria", "Taiwan", "Tajikistan", "Tanzania", "Thailand", "Timor-Leste", "Togo", "Tonga", "Trinidad and Tobago", "Tunisia",
    "Turkey", "Turkmenistan", "Tuvalu", "Uganda", "Ukraine", "United Arab Emirates", "United Kingdom", "United States", "Uruguay", "Uzbekistan", "Vanuatu",
    "Vatican City", "Venezuela", "Vietnam", "Yemen", "Zambia", "Zimbabwe",
];

const POPULAR = ["United States", "United Kingdom", "Canada", "Nigeria", "Australia", "Germany", "Ghana", "South Africa"];
const ALIASES: Record<string, string> = { usa: "United States", us: "United States", america: "United States", uk: "United Kingdom", britain: "United Kingdom", england: "United Kingdom", uae: "United Arab Emirates", dubai: "United Arab Emirates", holland: "Netherlands", "ivory coast": "Côte d'Ivoire", korea: "South Korea", drc: "Democratic Republic of the Congo" };
const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export default function CountryPicker({ value, onChange, max = 10 }: { value: string[]; onChange: (v: string[]) => void; max?: number }) {
    const [open, setOpen] = useState(false);
    const [q, setQ] = useState("");
    const [active, setActive] = useState(0);
    const box = useRef<HTMLDivElement>(null);
    const input = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (!open) return;
        const close = (e: MouseEvent | TouchEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
        document.addEventListener("mousedown", close);
        document.addEventListener("touchstart", close);
        return () => { document.removeEventListener("mousedown", close); document.removeEventListener("touchstart", close); };
    }, [open]);

    const matches = useMemo(() => {
        const t = plain(q.trim());
        if (!t) return COUNTRIES;
        const alias = ALIASES[t];
        const list = COUNTRIES.filter((c) => plain(c).includes(t)).sort((a, b) => Number(!plain(a).startsWith(t)) - Number(!plain(b).startsWith(t)) || a.localeCompare(b));
        return alias && !list.includes(alias) ? [alias, ...list] : alias ? [alias, ...list.filter((c) => c !== alias)] : list;
    }, [q]);

    const toggle = (c: string) => {
        if (value.includes(c)) onChange(value.filter((x) => x !== c));
        else if (value.length < max) onChange([...value, c]);
        setQ("");
        setActive(0);
        input.current?.focus();
    };

    const onKey = (e: React.KeyboardEvent) => {
        if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((i) => Math.min(i + 1, matches.length - 1)); }
        else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
        else if (e.key === "Enter") { e.preventDefault(); if (open && matches[active]) toggle(matches[active]); else setOpen(true); }
        else if (e.key === "Escape") setOpen(false);
        else if (e.key === "Backspace" && !q && value.length) onChange(value.slice(0, -1));
    };

    return (
        <div ref={box} className="relative">
            <div className={cn("flex min-h-12 flex-wrap items-center gap-1.5 rounded-xl border bg-white p-1.5 dark:bg-slate-900", open ? "border-slate-900 ring-4 ring-slate-900/5 dark:border-slate-400" : "border-slate-300 dark:border-slate-700")}
                onClick={() => { setOpen(true); input.current?.focus(); }}>
                {value.map((c) => (
                    <span key={c} className="flex items-center gap-1 rounded-lg bg-slate-100 py-1 pl-2.5 pr-1 text-[13px] text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                        {c}
                        <button type="button" aria-label={`Remove ${c}`} onClick={(e) => { e.stopPropagation(); toggle(c); }} className="rounded p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white"><X className="h-3 w-3" /></button>
                    </span>
                ))}
                <div className="flex min-w-[150px] flex-1 items-center gap-1.5 px-1.5">
                    <Search className="h-4 w-4 shrink-0 text-slate-400" />
                    <input ref={input} value={q} onChange={(e) => { setQ(e.target.value); setActive(0); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={onKey}
                        placeholder={value.length ? "Add another country" : "Search countries"} aria-label="Search countries" role="combobox" aria-expanded={open} aria-controls="country-list"
                        className="h-8 w-full border-0 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400 dark:text-white" />
                </div>
                <ChevronDown className={cn("mr-1 h-4 w-4 shrink-0 text-slate-400 transition-transform", open && "rotate-180")} />
            </div>

            {open && (
                <div className="absolute left-0 right-0 top-full z-30 mt-1.5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl shadow-slate-900/10 dark:border-slate-700 dark:bg-slate-900">
                    {!q && (
                        <div className="flex flex-wrap gap-1.5 border-b border-slate-100 p-2.5 dark:border-slate-800">
                            {POPULAR.map((c) => (
                                <button key={c} type="button" onClick={() => toggle(c)}
                                    className={cn("rounded-full border px-2.5 py-1 text-[12px] font-medium", value.includes(c) ? "border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900" : "border-slate-200 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:text-slate-300")}>{c}</button>
                            ))}
                        </div>
                    )}
                    <ul id="country-list" role="listbox" className="max-h-60 overflow-y-auto overscroll-contain py-1">
                        {matches.map((c, i) => {
                            const on = value.includes(c);
                            return (
                                <li key={c} role="option" aria-selected={on}>
                                    <button type="button" onMouseEnter={() => setActive(i)} onClick={() => toggle(c)}
                                        className={cn("flex w-full items-center justify-between px-3.5 py-2.5 text-left text-sm", i === active ? "bg-slate-100 dark:bg-slate-800" : "", on ? "font-semibold text-slate-900 dark:text-white" : "text-slate-700 dark:text-slate-300")}>
                                        {c}{on && <Check className="h-4 w-4" />}
                                    </button>
                                </li>
                            );
                        })}
                        {!matches.length && <li className="px-3.5 py-4 text-center text-sm text-slate-500">No country matches &ldquo;{q}&rdquo;</li>}
                    </ul>
                    <div className="border-t border-slate-100 px-3.5 py-2 text-[12px] text-slate-500 dark:border-slate-800 dark:text-slate-400">{value.length} of {max} selected · tap a country to add or remove it</div>
                </div>
            )}
        </div>
    );
}

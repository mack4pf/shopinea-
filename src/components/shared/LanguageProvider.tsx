"use client";

import { createContext, useContext, useEffect, useState } from "react";

const languages = [
  ["en", "English"],
  ["es", "Español"],
  ["fr", "Français"],
  ["pt", "Português"],
  ["de", "Deutsch"],
  ["it", "Italiano"],
  ["nl", "Nederlands"],
  ["ar", "العربية"],
  ["hi", "हिन्दी"],
  ["zh-CN", "中文"],
  ["ja", "日本語"],
  ["ko", "한국어"],
  ["tr", "Türkçe"],
  ["ru", "Русский"],
  ["sw", "Kiswahili"],
] as const;

type Language = (typeof languages)[number][0];
const supportedLanguages = new Set<string>(languages.map(([code]) => code));
const LanguageContext = createContext<{ language: Language; setLanguage: (language: Language) => void } | null>(null);

function normalizedLanguage(value?: string) {
  if (!value) return null;
  const language = value.toLowerCase().split(/[-_]/)[0];
  if (language === "zh") return "zh-CN";
  return supportedLanguages.has(language) ? language : null;
}

function applyTranslation(language: string, attempt = 0) {
  const combo = document.querySelector<HTMLSelectElement>(".goog-te-combo");
  if (combo) {
    combo.value = language;
    combo.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }
  if (attempt < 40) window.setTimeout(() => applyTranslation(language, attempt + 1), 250);
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<Language>("en");

  useEffect(() => {
    const browserWindow = window as typeof window & { googleTranslateElementInit?: () => void; google?: any };
    const savedLanguage = localStorage.getItem("shoplinea-language");
    const browserLanguages = navigator.languages
      .map(normalizedLanguage)
      .filter((item): item is string => Boolean(item));
    let automaticLanguage = browserLanguages.find((item) => item !== "en") || browserLanguages[0] || normalizedLanguage(navigator.language);

    if (!savedLanguage && (!automaticLanguage || automaticLanguage === "en")) {
      fetch("https://ipapi.co/json/")
        .then((response) => response.ok ? response.json() : null)
        .then((location) => {
          if (localStorage.getItem("shoplinea-language")) return;
          const ipLanguages = String(location?.languages || "").split(",").map((item) => normalizedLanguage(item.trim())).filter(Boolean);
          const ipLanguage = ipLanguages.find((item) => item !== "en") || ipLanguages[0];
          if (ipLanguage) {
            setLanguageState(ipLanguage as Language);
            applyTranslation(ipLanguage);
          }
        })
        .catch(() => undefined);
    } else if (savedLanguage && supportedLanguages.has(savedLanguage)) {
      automaticLanguage = savedLanguage;
    }

    if (automaticLanguage) setLanguageState(automaticLanguage as Language);

    browserWindow.googleTranslateElementInit = () => {
      new browserWindow.google!.translate.TranslateElement(
        { pageLanguage: "en", includedLanguages: languages.map(([code]) => code).join(","), autoDisplay: false },
        "google_translate_element"
      );
      const initial = localStorage.getItem("shoplinea-language") || automaticLanguage;
      if (initial && initial !== "en") applyTranslation(initial);
    };

    if (!document.querySelector("script[data-shoplinea-translate]")) {
      const script = document.createElement("script");
      script.dataset.shoplineaTranslate = "true";
      script.src = "https://translate.google.com/translate_a/element.js?cb=googleTranslateElementInit";
      script.async = true;
      document.head.appendChild(script);
    }
  }, []);

  const setLanguage = (nextLanguage: Language) => {
    localStorage.setItem("shoplinea-language", nextLanguage);
    setLanguageState(nextLanguage);
    if (nextLanguage === "en") {
      document.cookie = "googtrans=/en/en; path=/; max-age=31536000; SameSite=Lax";
      window.location.reload();
      return;
    }
    applyTranslation(nextLanguage);
  };

  return (
    <LanguageContext.Provider value={{ language, setLanguage }}>
      <div id="google_translate_element" aria-hidden="true" className="fixed -left-[10000px] top-0 h-px w-px overflow-hidden" />
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) throw new Error("useLanguage must be used inside LanguageProvider");
  return context;
}

export function LanguageSwitcher({ compact = false }: { compact?: boolean }) {
  const { language, setLanguage } = useLanguage();

  return (
    <select
      aria-label="Choose language"
      value={language}
      onChange={(event) => setLanguage(event.target.value as Language)}
      className={compact
        ? "h-9 max-w-36 rounded-lg border border-zinc-200 bg-white/80 px-2 text-sm font-medium text-zinc-700 outline-none focus:border-blue-500"
        : "h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm font-medium text-zinc-700 outline-none focus:border-blue-500"}
    >
      {languages.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
    </select>
  );
}
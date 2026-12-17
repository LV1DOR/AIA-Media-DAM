"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { formatBytes } from "@aia/contracts";
import {
  DEFAULT_LOCALE,
  isLocale,
  LOCALE_STORAGE_KEY,
  translate,
  translateError,
  type Locale,
} from "../lib/i18n";

const LocaleContext = createContext<{
  locale: Locale;
  setLocale: (locale: Locale) => void;
}>({ locale: DEFAULT_LOCALE, setLocale: () => {} });

export function LocaleProvider({ children }: { children: ReactNode }) {
  // Match server markup on the first render. Reading storage is client-only.
  const [locale, updateLocale] = useState<Locale>(DEFAULT_LOCALE);
  useEffect(() => {
    try {
      const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
      if (isLocale(saved)) updateLocale(saved);
    } catch {
      /* Private browsing may deny storage; switching still works. */
    }
    const sync = (event: StorageEvent) => {
      if (event.key === LOCALE_STORAGE_KEY)
        updateLocale(
          isLocale(event.newValue) ? event.newValue : DEFAULT_LOCALE,
        );
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  const setLocale = useCallback((next: Locale) => {
    if (!isLocale(next)) return;
    updateLocale(next);
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      /* Session-only preference. */
    }
  }, []);
  const value = useMemo(() => ({ locale, setLocale }), [locale, setLocale]);
  return (
    <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
  );
}

export function useI18n() {
  const { locale, setLocale } = useContext(LocaleContext);
  const tr = useCallback(
    (message: string, values?: Record<string, string | number>) =>
      translate(locale, message, values),
    [locale],
  );
  const errorText = useCallback(
    (message: string) => translateError(locale, message),
    [locale],
  );
  const formatSize = useCallback(
    (value: number) => {
      const text = formatBytes(value);
      return locale === "pt-PT" ? text.replace(/(\d)\.(\d)/g, "$1,$2") : text;
    },
    [locale],
  );
  return { locale, setLocale, tr, errorText, formatSize };
}

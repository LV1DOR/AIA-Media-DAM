"use client";
import { Languages } from "lucide-react";
import { useI18n } from "./locale-provider";

export function LocaleSwitcher({ floating = false }: { floating?: boolean }) {
  const { locale, setLocale } = useI18n();
  return (
    <label
      className={
        "language-switcher" + (floating ? " language-switcher-floating" : "")
      }
    >
      <Languages size={16} aria-hidden="true" />
      <select
        aria-label="Language / Idioma"
        title="English / Português (Portugal)"
        value={locale}
        onChange={(event) =>
          setLocale(event.target.value === "pt-PT" ? "pt-PT" : "en-GB")
        }
      >
        <option value="en-GB" lang="en-GB">
          English
        </option>
        <option value="pt-PT" lang="pt-PT" title="Português (Portugal)">
          Português
        </option>
      </select>
    </label>
  );
}

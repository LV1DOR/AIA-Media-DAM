import { portuguese } from "./pt-PT";

export type Locale = "en-GB" | "pt-PT";
export const DEFAULT_LOCALE: Locale = "en-GB";
export const LOCALE_STORAGE_KEY = "aia-language";
export const isLocale = (value: unknown): value is Locale =>
  value === "en-GB" || value === "pt-PT";

type Values = Record<string, string | number>;
const interpolate = (message: string, values: Values) =>
  message.replace(/\{(\w+)\}/g, (original, key) =>
    Object.hasOwn(values, key) ? String(values[key]) : original,
  );

// Some existing notices contain counts before they reach the renderer. Match
// only our complete copy templates; never translate substrings of user data.
const patterns = Object.entries(portuguese)
  .filter(([key]) => /\{v\d+\}/.test(key))
  .map(([english, translated]) => {
    const keys: string[] = [];
    const escaped = english
      .split(/(\{v\d+\})/)
      .map((part) => {
        if (/^\{v\d+\}$/.test(part)) {
          keys.push(part.slice(1, -1));
          return "(.+?)";
        }
        return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      })
      .join("");
    return {
      expression: new RegExp("^" + escaped + "$", "s"),
      translated,
      keys,
    };
  });

export function translate(
  locale: Locale,
  message: string,
  values: Values = {},
) {
  if (locale === "en-GB") return interpolate(message, values);
  const key = message.trim();
  let translated = Object.hasOwn(portuguese, key) ? portuguese[key] : undefined;
  let resolved = values;
  if (translated === undefined) {
    for (const pattern of patterns) {
      const match = pattern.expression.exec(key);
      if (!match) continue;
      translated = pattern.translated;
      resolved = Object.fromEntries(
        pattern.keys.map((name, i) => [name, match[i + 1]]),
      );
      break;
    }
  }
  if (translated === undefined) return interpolate(message, values);
  return (
    message.slice(0, message.length - message.trimStart().length) +
    interpolate(translated, resolved) +
    message.slice(message.trimEnd().length)
  );
}

export function translateError(locale: Locale, message: string) {
  const translated = translate(locale, message);
  if (locale === "en-GB" || translated !== message || !message)
    return translated;
  if (/rate limit|too many requests/i.test(message))
    return "Foram feitas demasiadas tentativas. Aguarde um pouco e tente novamente.";
  return "Não foi possível concluir o pedido. Verifique os dados e tente novamente. Se o problema persistir, contacte o administrador.";
}

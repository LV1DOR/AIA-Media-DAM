"use client";
import {
  PasswordStrength,
  type PasswordRule,
} from "./uiarc/registry/components/password-strength/password-strength";
import { PASSWORD_PATTERN } from "@aia/contracts";
import type { ComponentProps } from "react";
import { useI18n } from "./locale-provider";
const rules: PasswordRule[] = [
  {
    id: "length",
    label: "At least 8 characters",
    test: (value) => value.length >= 8,
    remaining: (value) => Math.max(0, 8 - value.length),
  },
  {
    id: "capital",
    label: "An uppercase letter",
    test: (value) => /\p{Lu}/u.test(value),
  },
  { id: "number", label: "A number", test: (value) => /[0-9]/.test(value) },
  {
    id: "symbol",
    label: "A symbol",
    test: (value) => /[\p{P}\p{S}]/u.test(value),
  },
];
export function NewPassword(props: ComponentProps<typeof PasswordStrength>) {
  const { tr, locale } = useI18n();
  return (
    <div className="aia-password-strength">
      <PasswordStrength
        {...props}
        label={tr(props.label)}
        rules={rules.map((rule) => ({ ...rule, label: tr(rule.label) }))}
        messages={
          locale === "pt-PT"
            ? {
                levels: {
                  tooShort: tr("Too short"),
                  weak: tr("Weak"),
                  fair: tr("Fair"),
                  good: tr("Good"),
                  strong: tr("Strong"),
                },
                showPassword: tr("Show password"),
                meterLabel: tr("Password strength"),
                noPassword: tr("No password yet"),
                rulesLabel: tr("Password requirements"),
                ruleMet: tr(", met"),
                ruleNotMet: tr(", not met"),
                remainingSuffix: tr("more"),
                summary: ({ label, met, total }) =>
                  `Segurança: ${label}. ${met} de ${total} requisitos cumpridos.`,
              }
            : undefined
        }
        minLength={8}
        maxLength={128}
        pattern={PASSWORD_PATTERN}
        shortLength={8}
        countCharacters={(value) => value.length}
      />
    </div>
  );
}

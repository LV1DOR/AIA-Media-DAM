"use client";
import { useI18n } from "./locale-provider";

import { useState, type FormEvent } from "react";
import { post } from "../lib/api";
import { MfaChallenge } from "./mfa-challenge";
import { NewPassword } from "./new-password";

export function PasswordRecovery({ onBack }: { onBack: () => void }) {
  const { tr, errorText } = useI18n();
  const [step, setStep] = useState<"username" | "mfa" | "password" | "done">(
      "username",
    ),
    [expiresAt, setExpiresAt] = useState(""),
    [username, setUsername] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const form = new FormData(event.currentTarget);
    if (
      step === "password" &&
      form.get("password") !== form.get("confirmation")
    ) {
      setError("The new passwords must match.");
      return;
    }
    setBusy(true);
    try {
      if (step === "username") {
        const result = await post("/auth/password-recovery/start", {
          username,
        });
        setExpiresAt(result.expiresAt);
        setStep("mfa");
      } else {
        await post("/auth/password-recovery/finish", {
          password: form.get("password"),
          confirmation: form.get("confirmation"),
        });
        setStep("done");
      }
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (step === "mfa")
    return (
      <MfaChallenge
        purpose="password-recovery"
        expiresAt={expiresAt}
        onBack={() => {
          setStep("username");
          setError("");
        }}
        onSuccess={() => setStep("password")}
      />
    );
  if (step === "done")
    return (
      <div className="mfa-step">
        <h2>{tr("Password updated")}</h2>
        <p role="status">
          {tr("Sign in with your new password and a fresh authenticator code.")}
        </p>
        <button className="button primary full" onClick={onBack}>
          {tr("Back to sign in")}
        </button>
      </div>
    );
  return (
    <div className="mfa-step">
      <h2>
        {step === "username"
          ? tr("Reset your password")
          : tr("Choose a new password")}
      </h2>
      <p>
        {step === "username"
          ? tr(
              "Enter your username, then verify the code from your authenticator app.",
            )
          : tr(
              "Choose a strong password. Your existing sessions and remembered browsers will be signed out.",
            )}
      </p>
      <form onSubmit={submit}>
        {step === "username" ? (
          <label>
            {tr("Username")}
            <input
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              required
              maxLength={100}
              autoComplete="username"
              autoFocus
            />
          </label>
        ) : (
          <>
            <NewPassword
              label={tr("New password")}
              name="password"
              required
              autoComplete="new-password"
            />
            <label>
              {tr("Confirm new password")}
              <input
                name="confirmation"
                type="password"
                required
                autoComplete="new-password"
                maxLength={128}
              />
            </label>
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {errorText(error)}
          </p>
        )}
        <button className="button primary full" disabled={busy}>
          {busy
            ? tr("Please wait…")
            : step === "username"
              ? tr("Continue to authenticator")
              : tr("Save new password")}
        </button>
      </form>
      <button className="text-button" onClick={onBack} disabled={busy}>
        {tr("Back to sign in")}
      </button>
      <p className="helper">
        {tr(
          "Lost access to your authenticator? Contact your AIA administrator.",
        )}
      </p>
    </div>
  );
}

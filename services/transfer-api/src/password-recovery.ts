import { createHmac } from "node:crypto";
import { digest, token } from "./security.js";
import type { Store, UserRow } from "./store.js";

type Challenge = {
  subject: string;
  user: string | null;
  binding: string;
  expires: number;
  attempts: number;
};
type Grant = { user: string; binding: string; expires: number };
export const RECOVERY_LIFETIME = 5 * 60_000;

// Separate from sign-in challenges and staff sessions. Only hashes of opaque
// capabilities are retained. The account-wide guess budget survives restarts.
export class PasswordRecovery {
  private challenges = new Map<string, Challenge>();
  private grants = new Map<string, Grant>();
  constructor(
    private store: Store,
    private secret: string,
    private now = () => Date.now(),
  ) {}
  private binding(user: UserRow) {
    return digest(
      [user.session_version, user.password_hash, user.totp_secret].join(":"),
    );
  }
  private eligible(user: UserRow | undefined): user is UserRow {
    return (
      !!user &&
      !user.disabled &&
      !user.invitation_pending &&
      !user.mfa_required &&
      !!user.totp_secret
    );
  }
  private prune() {
    for (const [key, value] of this.challenges)
      if (value.expires <= this.now()) this.challenges.delete(key);
    for (const [key, value] of this.grants)
      if (value.expires <= this.now()) this.grants.delete(key);
  }
  start(username: string, previous?: string) {
    this.prune();
    this.challenges.delete(digest(previous || ""));
    if (this.challenges.size >= 1000 || this.grants.size >= 1000) return null;
    const user = this.store.get<UserRow>(
      "SELECT * FROM users WHERE username=? COLLATE NOCASE",
      username,
    );
    const raw = token(),
      expires = this.now() + RECOVERY_LIFETIME;
    this.challenges.set(digest(raw), {
      subject: createHmac("sha256", this.secret)
        .update(username.toLowerCase())
        .digest("hex"),
      user: this.eligible(user) ? user.id : null,
      binding: this.eligible(user) ? this.binding(user) : "",
      expires,
      attempts: 0,
    });
    return { raw, expires };
  }
  attempt(raw: string | undefined) {
    const key = digest(raw || ""),
      value = this.challenges.get(key);
    if (!value || value.expires <= this.now() || value.attempts >= 6) {
      this.challenges.delete(key);
      return null;
    }
    value.attempts++;
    const row = this.store.db
      .prepare(
        `INSERT INTO password_recovery_attempts(subject,reset_at,attempts) VALUES(?,?,1)
      ON CONFLICT(subject) DO UPDATE SET
      attempts=CASE WHEN reset_at<=? THEN 1 ELSE attempts+1 END,
      reset_at=CASE WHEN reset_at<=? THEN excluded.reset_at ELSE reset_at END
      RETURNING attempts`,
      )
      .get(value.subject, this.now() + 15 * 60_000, this.now(), this.now()) as {
      attempts: number;
    };
    if (row.attempts > 6) return null;
    const user = value.user ? this.store.user(value.user) : undefined;
    return this.eligible(user) && this.binding(user) === value.binding
      ? user
      : null;
  }
  verified(raw: string | undefined, user: UserRow) {
    this.challenges.delete(digest(raw || ""));
    this.prune();
    const grant = token();
    this.grants.set(digest(grant), {
      user: user.id,
      binding: this.binding(user),
      expires: this.now() + RECOVERY_LIFETIME,
    });
    return grant;
  }
  claim(raw: string | undefined) {
    const key = digest(raw || ""),
      grant = this.grants.get(key);
    this.grants.delete(key); // Claim before password hashing can yield.
    if (!grant || grant.expires <= this.now()) return null;
    const user = this.store.user(grant.user);
    return this.eligible(user) && this.binding(user) === grant.binding
      ? user
      : null;
  }
  unchanged(user: UserRow) {
    const current = this.store.user(user.id);
    return (
      this.eligible(current) && this.binding(current) === this.binding(user)
    );
  }
  clear() {
    this.challenges.clear();
    this.grants.clear();
  }
}

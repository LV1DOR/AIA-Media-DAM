import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import * as OTPAuth from "otpauth";
import { createApp } from "../services/transfer-api/src/app.js";
import { Store, type UserRow } from "../services/transfer-api/src/store.js";
import {
  PasswordRecovery,
  RECOVERY_LIFETIME,
} from "../services/transfer-api/src/password-recovery.js";
import { checkPassword } from "../services/transfer-api/src/security.js";
const origin = "https://media.test",
  password = "Synthetic-original-password1!",
  replacement = "Synthetic-recovered-password2!";
const cookie = (r: any, name: string) =>
  r.cookies
    .filter((c: any) => c.name === name && c.value)
    .map((c: any) => c.name + "=" + c.value)
    .join("; ");
async function fixture() {
  const f = await createApp({
    dataDir: ":memory:",
    masterKey: randomBytes(32).toString("base64"),
    mediaOrigin: origin,
    transferOrigin: origin,
    secureCookies: true,
    rsUrl: "http://127.0.0.1:1",
    gokapiUrl: "http://127.0.0.1:1",
    gokapiKey: "synthetic",
    bootstrapPassword: password,
    requireAdminMfa: false,
  });
  const send = (
    route: string,
    data?: unknown,
    session = "",
    requestOrigin = origin,
  ) =>
    f.app.inject({
      method: data === undefined ? "GET" : "POST",
      url: "/api" + route,
      headers: { origin: requestOrigin, cookie: session },
      payload: data as any,
    });
  const login = await send("/auth/login", { username: "admin", password });
  const user = f.store.get<UserRow>(
    "SELECT * FROM users WHERE username='admin'",
  )!;
  const secret = new OTPAuth.Secret({ size: 20 });
  f.store.run(
    "UPDATE users SET totp_secret=? WHERE id=?",
    f.box.seal(secret.base32),
    user.id,
  );
  return {
    ...f,
    send,
    user,
    totp: new OTPAuth.TOTP({ secret }),
    staff: cookie(login, "aia_staff"),
  };
}
test("password recovery requires fresh MFA, grants no workspace access and changes only the password/security sessions once", async () => {
  const f = await fixture();
  try {
    const logged = await f.send("/auth/login", {
      username: "admin",
      password,
      code: f.totp.generate(),
    });
    assert.equal(logged.statusCode, 200);
    const oldDevice = cookie(logged, "aia_device"),
      oldSession = cookie(logged, "aia_staff");
    const oldChallenge = await f.send("/auth/login", {
      username: "admin",
      password,
    });
    const before = f.store.user(f.user.id)!;
    const started = await f.send("/auth/password-recovery/start", {
      username: "ADMIN",
    });
    assert.equal(started.statusCode, 200);
    const recoveryCookie = cookie(started, "aia_recovery");
    assert.ok(recoveryCookie);
    const c = started.cookies.find((c) => c.name === "aia_recovery")!;
    assert.equal(c.secure, true);
    assert.equal(c.httpOnly, true);
    assert.equal(c.sameSite, "Strict");
    assert.equal(c.path, "/api/auth/password-recovery");
    assert.equal(
      (await f.send("/auth/me", undefined, recoveryCookie)).statusCode,
      401,
    );
    assert.equal(
      (
        await f.send(
          "/auth/password-recovery/finish",
          { password: replacement, confirmation: replacement },
          recoveryCookie,
        )
      ).statusCode,
      410,
    );
    assert.equal(
      (
        await f.send(
          "/auth/password-recovery/verify",
          { code: f.totp.generate() },
          recoveryCookie,
        )
      ).statusCode,
      401,
    );
    const verified = await f.send(
      "/auth/password-recovery/verify",
      {
        code: f.totp.generate({
          timestamp: (Math.floor(Date.now() / 30000) + 1) * 30000,
        }),
      },
      recoveryCookie,
    );
    assert.equal(verified.statusCode, 200);
    const grant = cookie(verified, "aia_password_reset");
    assert.ok(grant);
    assert.equal(cookie(verified, "aia_staff"), "");
    assert.equal((await f.send("/auth/me", undefined, grant)).statusCode, 401);
    assert.equal(
      (
        await f.send(
          "/auth/password-recovery/finish",
          { password: "weak", confirmation: "weak" },
          grant,
        )
      ).statusCode,
      400,
    );
    assert.equal(
      (
        await f.send(
          "/auth/password-recovery/finish",
          { password: replacement, confirmation: password },
          grant,
        )
      ).statusCode,
      400,
    );
    const results = await Promise.all([
      f.send(
        "/auth/password-recovery/finish",
        { password: replacement, confirmation: replacement },
        grant,
      ),
      f.send(
        "/auth/password-recovery/finish",
        { password: replacement, confirmation: replacement },
        grant,
      ),
    ]);
    assert.deepEqual(results.map((r) => r.statusCode).sort(), [200, 410]);
    const after = f.store.user(f.user.id)!;
    assert.equal(await checkPassword(replacement, after.password_hash), true);
    assert.equal(await checkPassword(password, after.password_hash), false);
    assert.equal(after.totp_secret, before.totp_secret);
    assert.equal(after.role, before.role);
    assert.equal(after.rs_credentials, before.rs_credentials);
    assert.equal(after.session_version, before.session_version + 1);
    assert.equal(
      f.store.get("SELECT hash FROM sessions WHERE user_id=?", f.user.id),
      undefined,
    );
    assert.equal(
      f.store.get(
        "SELECT hash FROM trusted_devices WHERE user_id=?",
        f.user.id,
      ),
      undefined,
    );
    assert.equal(
      (await f.send("/auth/me", undefined, oldSession)).statusCode,
      401,
    );
    assert.equal(
      (
        await f.send(
          "/auth/verify",
          { code: "123456" },
          cookie(oldChallenge, "aia_mfa"),
        )
      ).statusCode,
      410,
    );
    assert.equal(
      (await f.send("/auth/login", { username: "admin", password })).statusCode,
      401,
    );
    assert.equal(
      (
        await f.send(
          "/auth/login",
          { username: "admin", password: replacement },
          oldDevice,
        )
      ).json().mfaRequired,
      true,
    );
    assert.equal(
      (
        await f.send(
          "/auth/password-recovery/finish",
          { password: replacement, confirmation: replacement },
          grant,
        )
      ).statusCode,
      410,
    );
    assert.equal(
      f.store.all("SELECT id FROM audit WHERE action='password.recovered'")
        .length,
      1,
    );
  } finally {
    await f.app.close();
  }
});

test("recovery does not disclose unknown, disabled, pending or unenrolled accounts and enforces origins/capability separation", async () => {
  const f = await fixture();
  try {
    const states = ["unknown", "disabled", "pending", "unenrolled"];
    let message = "";
    for (const state of states) {
      f.store.run(
        "UPDATE users SET disabled=?,invitation_pending=?,totp_secret=? WHERE id=?",
        state === "disabled" ? 1 : 0,
        state === "pending" ? 1 : 0,
        state === "unenrolled" ? null : f.box.seal(f.totp.secret.base32),
        f.user.id,
      );
      const r = await f.send("/auth/password-recovery/start", {
        username: state === "unknown" ? "missing" : "admin",
      });
      assert.equal(r.statusCode, 200);
      assert.deepEqual(Object.keys(r.json()), ["expiresAt"]);
      const rejected = await f.send(
        "/auth/password-recovery/verify",
        { code: f.totp.generate() },
        cookie(r, "aia_recovery"),
      );
      assert.equal(rejected.statusCode, 401);
      message ||= rejected.json().error;
      assert.equal(rejected.json().error, message);
    }
    for (const route of ["start", "verify", "finish"])
      assert.equal(
        (
          await f.send(
            "/auth/password-recovery/" + route,
            {},
            "",
            "https://unrelated.test",
          )
        ).statusCode,
        403,
      );
    assert.equal(
      (
        await f.send(
          "/auth/password-recovery/verify",
          { code: "123456" },
          "aia_mfa=forged",
        )
      ).statusCode,
      401,
    );
    assert.equal(
      (
        await f.send(
          "/auth/password-recovery/finish",
          { password: replacement, confirmation: replacement },
          "aia_staff=forged",
        )
      ).statusCode,
      410,
    );
    assert.equal(f.store.user(f.user.id)!.password_hash, f.user.password_hash);
  } finally {
    await f.app.close();
  }
});

test("account-wide recovery attempt limits survive restarting the registry and cannot be reset with another browser challenge", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "aia-recovery-budget-"));
  let store = new Store(directory);
  let now = Date.now();
  try {
    store.run(
      "INSERT INTO users(id,username,name,role,password_hash,totp_secret) VALUES('u','Admin','Fixture','admin','synthetic','sealed')",
    );
    let recovery = new PasswordRecovery(
      store,
      "synthetic-hmac-secret",
      () => now,
    );
    for (let i = 0; i < 6; i++)
      assert.ok(
        recovery.attempt(recovery.start(i % 2 ? "admin" : "ADMIN")!.raw),
      );
    assert.equal(recovery.attempt(recovery.start("Admin")!.raw), null);
    store.close();
    store = new Store(directory);
    recovery = new PasswordRecovery(store, "synthetic-hmac-secret", () => now);
    assert.equal(recovery.attempt(recovery.start("admin")!.raw), null);
    now += 15 * 60_000 + 1;
    assert.ok(recovery.attempt(recovery.start("admin")!.raw));
    const row = store.get<{ subject: string }>(
      "SELECT subject FROM password_recovery_attempts",
    )!;
    assert.match(row.subject, /^[a-f0-9]{64}$/);
    assert.notEqual(row.subject, "admin");
  } finally {
    store.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("recovery challenges/grants expire and account security changes invalidate outstanding reset permission", async () => {
  const store = new Store(":memory:");
  let now = Date.now();
  try {
    store.run(
      "INSERT INTO users(id,username,name,role,password_hash,totp_secret) VALUES('u','admin','Fixture','admin','synthetic','sealed')",
    );
    const recovery = new PasswordRecovery(store, "synthetic", () => now);
    const expired = recovery.start("admin")!;
    now += RECOVERY_LIFETIME + 1;
    assert.equal(recovery.attempt(expired.raw), null);
    let started = recovery.start("admin")!;
    let u = recovery.attempt(started.raw)!;
    let grant = recovery.verified(started.raw, u);
    now += RECOVERY_LIFETIME + 1;
    assert.equal(recovery.claim(grant), null);
    started = recovery.start("admin")!;
    u = recovery.attempt(started.raw)!;
    grant = recovery.verified(started.raw, u);
    store.run(
      "UPDATE users SET session_version=session_version+1,totp_secret=NULL,mfa_required=1 WHERE id='u'",
    );
    assert.equal(recovery.claim(grant), null);
    assert.equal(recovery.unchanged(u), false);
    store.run(
      "UPDATE users SET totp_secret='new-secret',mfa_required=0 WHERE id='u'",
    );
    started = recovery.start("admin")!;
    store.run("UPDATE users SET disabled=1 WHERE id='u'");
    assert.equal(recovery.attempt(started.raw), null);
  } finally {
    store.close();
  }
});

test("anonymous recovery verification is rate limited by client IP", async () => {
  const f = await fixture();
  try {
    const started = await f.send("/auth/password-recovery/start", {
        username: "missing",
      }),
      challenge = cookie(started, "aia_recovery");
    for (let i = 0; i < 6; i++)
      assert.equal(
        (
          await f.send(
            "/auth/password-recovery/verify",
            { code: "123456" },
            challenge,
          )
        ).statusCode,
        401,
      );
    assert.equal(
      (
        await f.send(
          "/auth/password-recovery/verify",
          { code: "123456" },
          challenge,
        )
      ).statusCode,
      429,
    );
  } finally {
    await f.app.close();
  }
});

test("enrolled non-administrators recover their password without gaining permissions", async () => {
  for (const role of ["reviewer", "marketer"]) {
    const f = await fixture();
    try {
      f.store.run("UPDATE users SET role=? WHERE id=?", role, f.user.id);
      const start = await f.send("/auth/password-recovery/start", {
        username: "admin",
      });
      const verify = await f.send(
        "/auth/password-recovery/verify",
        { code: f.totp.generate() },
        cookie(start, "aia_recovery"),
      );
      assert.equal(verify.statusCode, 200);
      const finish = await f.send(
        "/auth/password-recovery/finish",
        { password: replacement, confirmation: replacement },
        cookie(verify, "aia_password_reset"),
      );
      assert.equal(finish.statusCode, 200);
      assert.equal(cookie(finish, "aia_staff"), "");
      assert.equal(f.store.user(f.user.id)!.role, role);
      assert.equal(
        await checkPassword(
          replacement,
          f.store.user(f.user.id)!.password_hash,
        ),
        true,
      );
    } finally {
      await f.app.close();
    }
  }
});

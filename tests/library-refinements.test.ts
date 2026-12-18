import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import * as OTPAuth from "otpauth";
import { createApp, type Config } from "../services/transfer-api/src/app.js";
import {
  ResourceSpace,
  UpstreamError,
} from "../services/transfer-api/src/adapters.js";
import {
  digest,
  hashPassword,
  token,
} from "../services/transfer-api/src/security.js";
import { isEditorialField } from "../packages/contracts/src/index.js";

const origin = "http://localhost:3100",
  password = "Synthetic-password-only1!";
const cookies = (response: any, name?: string) =>
  response.cookies
    .filter((c: any) => c.value && (!name || c.name === name))
    .map((c: any) => c.name + "=" + c.value)
    .join("; ");
async function fixture(rs?: ResourceSpace, directory = ":memory:") {
  const config: Config = {
    dataDir: directory,
    masterKey: randomBytes(32).toString("base64"),
    mediaOrigin: origin,
    transferOrigin: origin,
    secureCookies: false,
    rsUrl: "http://127.0.0.1:1",
    gokapiUrl: "http://127.0.0.1:1",
    gokapiKey: "synthetic",
    bootstrapPassword: password,
    requireAdminMfa: false,
    rsIdentity: { user: "synthetic", key: "synthetic" },
  };
  const instance = await createApp(config, { rs });
  const send = (
    url: string,
    payload?: any,
    cookie = "",
    method: "GET" | "POST" = "POST",
  ) =>
    instance.app.inject({ method, url, headers: { origin, cookie }, payload });
  const login = await send("/api/auth/login", { username: "admin", password });
  const user = instance.store.get<any>(
    "SELECT * FROM users WHERE username='admin'",
  )!;
  return {
    ...instance,
    config,
    send,
    user,
    adminCookie: cookies(login, "aia_staff"),
  };
}

test("remembered MFA requires password, survives registry restart and rejects unknown, expired and invalidated devices", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "aia-device-test-"));
  const f = await fixture(undefined, directory);
  let reopened: Awaited<ReturnType<typeof createApp>> | undefined;
  try {
    const secret = new OTPAuth.Secret({ size: 20 });
    const totp = new OTPAuth.TOTP({ secret });
    f.store.run(
      "UPDATE users SET totp_secret=? WHERE id=?",
      f.box.seal(secret.base32),
      f.user.id,
    );
    const first = await f.send("/api/auth/login", {
      username: "admin",
      password,
    });
    assert.equal(first.json().mfaRequired, true);
    assert.equal(cookies(first, "aia_device"), "");
    const verified = await f.send(
      "/api/auth/verify",
      { code: totp.generate() },
      cookies(first, "aia_mfa"),
    );
    assert.equal(verified.statusCode, 200);
    const device = cookies(verified, "aia_device");
    assert.ok(device);
    const raw = device.slice(device.indexOf("=") + 1);
    assert.ok(
      f.store.get("SELECT hash FROM trusted_devices WHERE hash=?", digest(raw)),
    );
    assert.equal(
      f.store.get("SELECT hash FROM trusted_devices WHERE hash=?", raw),
      undefined,
    );
    await f.send("/api/auth/logout", {}, cookies(verified));
    await f.app.close();
    reopened = await createApp(f.config);
    const send = (body: any, cookie = device) =>
      reopened!.app.inject({
        method: "POST",
        url: "/api/auth/login",
        headers: { origin, cookie },
        payload: body,
      });
    assert.equal(
      (await send({ username: "admin", password: "wrong" })).statusCode,
      401,
    );
    const remembered = await send({ username: "admin", password });
    assert.equal(remembered.json().mfaRequired, undefined);
    assert.ok(cookies(remembered, "aia_staff"));
    assert.equal(
      (await send({ username: "admin", password }, "")).json().mfaRequired,
      true,
    );
    reopened.store.run("UPDATE trusted_devices SET expires=0");
    assert.equal(
      (await send({ username: "admin", password })).json().mfaRequired,
      true,
    );
    reopened.store.run(
      "UPDATE trusted_devices SET expires=?",
      Date.now() + 100000,
    );
    reopened.store.run(
      "UPDATE users SET session_version=session_version+1 WHERE id=?",
      f.user.id,
    );
    assert.equal(
      (await send({ username: "admin", password })).json().mfaRequired,
      true,
    );
  } finally {
    if (reopened) await reopened.app.close();
    else await f.app.close();
    assert.equal(path.dirname(directory), tmpdir());
    assert.ok(path.basename(directory).startsWith("aia-device-test-"));
    await rm(directory, { recursive: true, force: true });
  }
});

test("admin MFA reset deletes old secret, devices and sessions and requires non-admin re-enrollment", async () => {
  const f = await fixture();
  try {
    const id = token(),
      secret = new OTPAuth.Secret({ size: 20 }),
      totp = new OTPAuth.TOTP({ secret });
    f.store.run(
      "INSERT INTO users(id,username,name,role,password_hash,totp_secret) VALUES(?,?,?,?,?,?)",
      id,
      "editor",
      "Editor",
      "reviewer",
      await hashPassword(password),
      f.box.seal(secret.base32),
    );
    const login = await f.send("/api/auth/login", {
      username: "editor",
      password,
      code: totp.generate(),
    });
    const staffCookie = cookies(login, "aia_staff"),
      deviceCookie = cookies(login, "aia_device");
    const oldChallenge = await f.send("/api/auth/login", {
      username: "editor",
      password,
    });
    const resetUrl = "/api/admin/users/" + id + "/reset-mfa";
    assert.equal(
      (await f.send(resetUrl, { username: "editor" }, staffCookie)).statusCode,
      403,
    );
    assert.equal(
      (await f.send(resetUrl, { username: "wrong" }, f.adminCookie)).statusCode,
      400,
    );
    assert.equal(
      (await f.send(resetUrl, { username: "editor" }, f.adminCookie))
        .statusCode,
      200,
    );
    assert.equal(f.store.user(id)!.totp_secret, null);
    for (const table of ["sessions", "trusted_devices", "totp_steps"])
      assert.equal(
        f.store.get(`SELECT user_id FROM ${table} WHERE user_id=?`, id),
        undefined,
      );
    assert.equal(
      (await f.send("/api/auth/me", undefined, staffCookie, "GET")).statusCode,
      401,
    );
    assert.equal(
      (
        await f.send(
          "/api/auth/verify",
          { code: totp.generate() },
          cookies(oldChallenge, "aia_mfa"),
        )
      ).statusCode,
      410,
    );
    const afterReset = await f.send(
      "/api/auth/login",
      { username: "editor", password },
      deviceCookie,
    );
    assert.equal(afterReset.json().needsMfaEnrollment, true);
    const limited = cookies(afterReset, "aia_staff");
    assert.equal(
      (await f.send("/api/transfers", undefined, limited, "GET")).statusCode,
      428,
    );
    const setup = await f.send("/api/auth/mfa/setup", {}, limited);
    assert.notEqual(setup.json().secret, secret.base32);
    assert.equal(
      (
        await f.send(
          "/api/auth/mfa/confirm",
          { code: totp.generate() },
          limited,
        )
      ).statusCode,
      400,
    );
    const enrolled = await f.send(
      "/api/auth/mfa/confirm",
      { code: new OTPAuth.TOTP({ secret: setup.json().secret }).generate() },
      limited,
    );
    assert.equal(enrolled.statusCode, 200);
    assert.equal(f.store.user(id)!.mfa_required, 0);
    assert.equal(
      f.box.open(f.store.user(id)!.totp_secret!),
      setup.json().secret,
    );
    assert.ok(cookies(enrolled, "aia_device"));
    assert.equal(
      (
        await f.send(
          "/api/transfers",
          undefined,
          cookies(enrolled, "aia_staff"),
          "GET",
        )
      ).statusCode,
      403,
    );
    // A remembered browser is scoped to its account.
    f.store.run(
      "UPDATE users SET totp_secret=? WHERE id=?",
      f.box.seal(secret.base32),
      f.user.id,
    );
    assert.equal(
      (
        await f.send(
          "/api/auth/login",
          { username: "admin", password },
          cookies(enrolled, "aia_device"),
        )
      ).json().mfaRequired,
      true,
    );
  } finally {
    await f.app.close();
  }
});

test("administrator self-reset ends its session and requires fresh enrollment", async () => {
  const f = await fixture();
  try {
    const reset = await f.send(
      "/api/admin/users/" + f.user.id + "/reset-mfa",
      { username: "admin" },
      f.adminCookie,
    );
    assert.equal(reset.statusCode, 200);
    assert.ok(
      reset.cookies.some((c) => c.name === "aia_staff" && c.value === ""),
    );
    assert.equal(
      (await f.send("/api/auth/me", undefined, f.adminCookie, "GET"))
        .statusCode,
      401,
    );
    const login = await f.send("/api/auth/login", {
      username: "admin",
      password,
    });
    assert.equal(login.json().needsMfaEnrollment, true);
    assert.equal(
      (
        await f.send(
          "/api/admin/users",
          undefined,
          cookies(login, "aia_staff"),
          "GET",
        )
      ).statusCode,
      428,
    );
  } finally {
    await f.app.close();
  }
});

test("bulk lifecycle preflights authorization, rechecks native access, enforces archive/admin deletion and reports partial failures", async () => {
  const states = new Map([
      [1, 0],
      [2, 0],
      [3, -1],
    ]),
    writes: string[] = [];
  let denied = 2,
    failWrite = 0;
  const rs = {
    async detail(_who: unknown, id: number) {
      if (id === denied) throw new UpstreamError(403);
      return {
        asset: { id, title: "Synthetic", state: states.get(id), access: 0 },
        fields: [],
      };
    },
    async call(_who: unknown, fn: string, args: any) {
      const id = Number(args.resource);
      if (id === failWrite) throw new UpstreamError(403);
      writes.push(fn + ":" + id);
      if (fn === "put_resource_data") {
        states.set(id, JSON.parse(args.data).archive);
        return true;
      }
      if (fn === "aia_media_delete_archived") {
        states.delete(id);
        return { deleted: true };
      }
      throw new Error("Unexpected native operation");
    },
  } as unknown as ResourceSpace;
  const f = await fixture(rs);
  const action = (action: string, ids = [1, 2], confirmation?: string) =>
    f.send(
      "/api/library/bulk-lifecycle",
      { action, resourceIds: ids, confirmation },
      f.adminCookie,
    );
  try {
    assert.equal((await action("archive")).statusCode, 403);
    assert.deepEqual(writes, []);
    denied = 0;
    failWrite = 2;
    assert.deepEqual((await action("archive")).json(), {
      updated: [1],
      failed: [2],
    });
    assert.equal((await action("delete", [1])).statusCode, 400);
    assert.equal((await action("delete", [1, 2], "DELETE")).statusCode, 409);
    assert.equal(states.has(1), true);
    f.store.run("UPDATE users SET role='reviewer' WHERE id=?", f.user.id);
    assert.equal((await action("delete", [1], "DELETE")).statusCode, 403);
    assert.equal((await action("archive", [3])).statusCode, 403);
    f.store.run("UPDATE users SET role='admin' WHERE id=?", f.user.id);
    failWrite = 0;
    assert.deepEqual((await action("delete", [1, 1], "DELETE")).json(), {
      updated: [1],
      failed: [],
    });
    assert.equal(states.has(1), false);
    f.store.run("UPDATE users SET role='marketer' WHERE id=?", f.user.id);
    assert.equal((await action("archive", [2])).statusCode, 403);
  } finally {
    await f.app.close();
  }
});

test("editorial metadata preserves only useful fields and custom tags; native pagination retains full count", async () => {
  const rs = new ResourceSpace("http://127.0.0.1:1");
  rs.call = async (_who, fn) => {
    if (fn === "get_resource_access") return 0 as any;
    if (fn === "get_resource_data") return { ref: 1 } as any;
    if (fn === "do_search") return [{ ref: 1, total_hit_count: 149 }] as any;
    return [
      "title",
      "caption",
      "year",
      "event89",
      "date",
      "credit",
      "copyright",
      "notes",
      "keywords",
      "subject",
      "emotion",
      "event",
      "camera",
      "recognised",
      "landmark",
      "text",
      "person",
    ].map((name, ref) => ({
      ref,
      name,
      title: name,
      type: name === "keywords" ? 9 : 0,
      value: "preserved",
    })) as any;
  };
  const who = { user: "synthetic", key: "synthetic" };
  const detail = await rs.detail(who, 1);
  assert.ok(detail.fields.every(isEditorialField));
  assert.ok(
    detail.fields.some((f) => f.name === "keywords" && f.value === "preserved"),
  );
  assert.equal(
    detail.fields.some((f) =>
      ["camera", "subject", "emotion", "event"].includes(f.name),
    ),
    false,
  );
  assert.equal((await rs.search(who, "", 0, 0)).total, 149);
});

test("server selection collects 10k matching assets in one browser request with unchanged native filters", async () => {
  const pages: number[] = [];
  const rs = {
    async search(
      who: any,
      search: string,
      page: number,
      state: number,
      kind: string,
    ) {
      assert.equal(who.user, "synthetic");
      assert.equal(search, "!collection7");
      assert.equal(state, 2);
      assert.equal(kind, "photo");
      pages.push(page);
      return {
        items: Array.from(
          { length: Math.max(0, Math.min(48, 10000 - page * 48)) },
          (_, i) => ({
            id: page * 48 + i + 1,
            title: "Synthetic",
            state: 2,
            access: 0,
          }),
        ),
        total: 10000,
        page,
      };
    },
  } as unknown as ResourceSpace;
  const f = await fixture(rs);
  try {
    const result = await f.send(
      "/api/library/selection?search=!collection7&state=2&kind=photo",
      undefined,
      f.adminCookie,
      "GET",
    );
    assert.equal(result.statusCode, 200);
    assert.equal(result.json().total, 10000);
    assert.equal(
      new Set(result.json().items.map((a: any) => a.id)).size,
      10000,
    );
    assert.equal(pages.length, 209);
    assert.equal(pages.at(-1), 208);
    f.store.run("UPDATE users SET role='marketer' WHERE id=?", f.user.id);
    assert.equal(
      (
        await f.send(
          "/api/library/selection?state=2",
          undefined,
          f.adminCookie,
          "GET",
        )
      ).statusCode,
      403,
    );
    assert.equal(pages.length, 209);
  } finally {
    await f.app.close();
  }
});

test("pending select all continues past pages containing only unfinished uploads", async () => {
  const rs = {
    async search(_who: unknown, _search: string, page: number) {
      return {
        items: Array.from({ length: page === 0 ? 48 : 1 }, (_, i) => ({
          id: page * 48 + i + 1,
          state: -1,
          access: 0,
        })),
        total: 49,
        page,
      };
    },
  } as unknown as ResourceSpace;
  const f = await fixture(rs);
  try {
    for (let id = 1; id <= 48; id++)
      f.store.run(
        "INSERT INTO media_uploads(resource_id,uploader,ready,approved) VALUES(?,?,0,0)",
        id,
        f.user.id,
      );
    const result = await f.send(
      "/api/library/selection?state=-1",
      undefined,
      f.adminCookie,
      "GET",
    );
    assert.equal(result.statusCode, 200);
    assert.deepEqual(
      result.json().items.map((a: any) => a.id),
      [49],
    );
    f.store.run("UPDATE users SET role='reviewer' WHERE id=?", f.user.id);
    assert.equal(
      (
        await f.send(
          "/api/library/selection?state=-1",
          undefined,
          f.adminCookie,
          "GET",
        )
      ).statusCode,
      403,
    );
  } finally {
    await f.app.close();
  }
});

test("collection deletion uses the native collection-only binding and confirms visible caller collection", async () => {
  const writes: string[] = [];
  const rs = {
    async call(_who: unknown, fn: string, args: any) {
      if (fn === "aia_media_collections")
        return [{ ref: 7, name: "My project" }];
      assert.equal(fn, "aia_media_delete_collection");
      assert.equal(args.collection, "7");
      writes.push(fn);
      return { deleted: true };
    },
  } as unknown as ResourceSpace;
  const f = await fixture(rs);
  try {
    assert.equal(
      (
        await f.send(
          "/api/collections/7/delete",
          { name: "wrong" },
          f.adminCookie,
        )
      ).statusCode,
      400,
    );
    assert.equal(
      (
        await f.send(
          "/api/collections/8/delete",
          { name: "My project" },
          f.adminCookie,
        )
      ).statusCode,
      404,
    );
    assert.deepEqual(writes, []);
    assert.equal(
      (
        await f.send(
          "/api/collections/7/delete",
          { name: "My project" },
          f.adminCookie,
        )
      ).statusCode,
      200,
    );
    assert.deepEqual(writes, ["aia_media_delete_collection"]);
  } finally {
    await f.app.close();
  }
});

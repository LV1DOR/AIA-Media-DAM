import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createApp } from "../services/transfer-api/src/app.js";
import {
  byteRange,
  rangeResponse,
} from "../services/transfer-api/src/ranges.js";

test("same-origin public navigation uses the Transfer path while invitations, receiving links and LAN URLs retain their routes", async () => {
  const publicMedia = "https://95.93.2.254:8443";
  const publicTransfer = "https://95.93.2.254:8443";
  const password = "Synthetic-external-origin-only1!";
  const { app } = await createApp({
    dataDir: ":memory:",
    masterKey: randomBytes(32).toString("base64"),
    mediaOrigin: "https://192.168.250.80:8443",
    transferOrigin: "https://192.168.250.80:8444",
    externalOrigins: {
      mediaOrigin: publicMedia,
      transferOrigin: publicTransfer,
    },
    trustedProxies: ["172.22.0.5"],
    secureCookies: true,
    rsUrl: "http://127.0.0.1:1",
    gokapiUrl: "http://127.0.0.1:1",
    gokapiKey: "synthetic-only",
    bootstrapPassword: password,
    requireAdminMfa: false,
  });
  let cookie = "";
  const send = (
    origin: string,
    url: string,
    payload?: unknown,
    extraHeaders = {},
  ) =>
    app.inject({
      url,
      method: payload === undefined ? "GET" : "POST",
      payload,
      remoteAddress: "172.22.0.5",
      headers: {
        host: new URL(origin).host,
        origin,
        "x-forwarded-proto": "https",
        cookie,
        ...extraHeaders,
      },
    });
  try {
    const login = await send(publicTransfer, "/api/auth/login", {
      username: "admin",
      password,
    });
    assert.equal(login.statusCode, 200);
    cookie = login.cookies
      .map((value) => value.name + "=" + value.value)
      .join("; ");
    const me = await send(publicMedia, "/api/auth/me");
    assert.equal(me.json().mediaUrl, publicMedia);
    assert.equal(me.json().transferUrl, publicTransfer + "/transfer");
    const invited = await send(publicMedia, "/api/admin/users", {
      username: "external-invitee",
      name: "Synthetic invitee",
      role: "marketer",
      libraryAccess: false,
    });
    assert.equal(invited.statusCode, 200);
    assert.ok(invited.json().invitationUrl.startsWith(publicMedia + "/join#"));
    const reinvited = await send(
      publicTransfer,
      "/api/admin/users/" + invited.json().user.id + "/invitation",
      {},
    );
    assert.ok(
      reinvited.json().invitationUrl.startsWith(publicMedia + "/join#"),
    );
    const created = await send(publicTransfer, "/api/transfers", {
      title: "Synthetic public URL",
      files: [{ name: "fixture.bin", size: 1 }],
    });
    assert.equal(created.statusCode, 200);
    const id = created.json().transfer.id;
    assert.equal(created.json().transfer.link, publicTransfer + "/t/" + id);
    assert.equal(
      (await send(publicMedia, "/api/transfers/" + id)).json().transfer.link,
      publicTransfer + "/t/" + id,
    );
    const lan = await send(
      "https://192.168.250.80:8443",
      "/api/auth/me",
      undefined,
      { "x-forwarded-host": "attacker.invalid:8443" },
    );
    assert.equal(lan.json().mediaUrl, "https://192.168.250.80:8443");
    assert.equal(lan.json().transferUrl, "https://192.168.250.80:8444");
    assert.equal(
      (await send("https://192.168.250.80:8444", "/api/transfers/" + id)).json()
        .transfer.link,
      "https://192.168.250.80:8444/t/" + id,
    );
    assert.equal(
      (await send("https://attacker.invalid:8443", "/api/auth/logout", {}))
        .statusCode,
      403,
    );
  } finally {
    await app.close();
  }
});

test("encrypted-source range fallback streams exact bytes and validates boundaries", async () => {
  const bytes = Buffer.from("0123456789");
  for (const [header, expected] of [
    ["bytes=2-5", "2345"],
    ["bytes=8-", "89"],
    ["bytes=-3", "789"],
    ["bytes=0-999", "0123456789"],
  ]) {
    const range = byteRange(header, bytes.length)!;
    assert.ok(range);
    const response = rangeResponse(new Response(bytes), range, bytes.length);
    assert.equal(response.status, 206);
    assert.equal(await response.text(), expected);
    assert.equal(
      response.headers.get("content-length"),
      String(expected.length),
    );
  }
  for (const header of [
    "bytes=-",
    "bytes=-0",
    "bytes=10-",
    "bytes=9-2",
    "bytes=0-1,3-4",
    "bytes=999999999999999999999-",
  ])
    assert.equal(byteRange(header, bytes.length), null);
  const native = new Response("23", { status: 206 });
  assert.equal(
    rangeResponse(native, { start: 2, end: 3 }, bytes.length),
    native,
  );
  const truncated = rangeResponse(new Response("01"), { start: 2, end: 4 }, 10);
  await assert.rejects(() => truncated.text(), /Source ended/);
});

test("proxy headers are trusted only from the configured gateway address", async () => {
  const { app } = await createApp({
    dataDir: ":memory:",
    masterKey: randomBytes(32).toString("base64"),
    mediaOrigin: "https://media.aia.test:8443",
    transferOrigin: "https://transfer.aia.test:8443",
    secureCookies: true,
    rsUrl: "http://127.0.0.1:1",
    gokapiUrl: "http://127.0.0.1:1",
    gokapiKey: "synthetic-only",
    bootstrapPassword: "Synthetic-ingress-fixture-only1!",
    trustedProxies: ["172.22.0.5"],
    additionalOrigins: ["https://192.168.250.80:8444"],
  });
  app.get("/proxy-test", async (request) => ({
    ip: request.ip,
    protocol: request.protocol,
    hostname: request.hostname,
  }));
  const headers = {
    host: "internal",
    "x-forwarded-for": "203.0.113.17",
    "x-forwarded-proto": "https",
    "x-forwarded-host": "media.aia.test",
  };
  try {
    const trusted = await app.inject({
      url: "/proxy-test",
      remoteAddress: "172.22.0.5",
      headers,
    });
    assert.deepEqual(trusted.json(), {
      ip: "203.0.113.17",
      protocol: "https",
      hostname: "media.aia.test",
    });
    const direct = await app.inject({
      url: "/proxy-test",
      remoteAddress: "172.22.0.2",
      headers,
    });
    assert.deepEqual(direct.json(), {
      ip: "172.22.0.2",
      protocol: "http",
      hostname: "internal",
    });
    for (const origin of [
      "https://media.aia.test:8443",
      "https://transfer.aia.test:8443",
      "https://192.168.250.80:8444",
    ]) {
      const response = await app.inject({
        method: "POST",
        url: "/api/auth/logout",
        headers: { origin },
      });
      assert.equal(response.statusCode, 200);
      assert.match(response.headers["set-cookie"]!.toString(), /Secure/);
      assert.match(
        response.headers["set-cookie"]!.toString(),
        /SameSite=Strict/,
      );
      assert.doesNotMatch(
        response.headers["set-cookie"]!.toString(),
        /Domain=/i,
      );
    }
    const rejected = await app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: { origin: "https://unrelated.aia.test:8443" },
    });
    assert.equal(rejected.statusCode, 403);
  } finally {
    await app.close();
  }
});

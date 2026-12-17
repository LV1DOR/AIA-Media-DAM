// Execute inside the deployed API container with a disposable QA identity.
// The operator supplies its random password and the retained CA on private stdin.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import https from "node:https";
import { checkServerIdentity } from "node:tls";
import { randomBytes, createHash } from "node:crypto";
import { createRequire } from "node:module";

if (
  process.platform !== "linux" ||
  !process.argv.includes("--execute-nas-fixture")
)
  throw new Error("Run through the NAS operator channel");
const input = JSON.parse(readFileSync(0, "utf8"));
if (!/^qa_install_ingress_[a-f0-9]+$/.test(input.username))
  throw new Error("Explicit disposable QA identity required");
const require = createRequire("/app/services/transfer-api/package.json");
const OTPAuth = require("otpauth");
const origin = input.transferOrigin || "https://transfer.aia.test:8443";
const mediaOrigin = input.mediaOrigin || "https://media.aia.test:8443";
const report = {
  scope: "Deployed NAS proxy/API and native engines, synthetic payloads",
  startedAt: new Date().toISOString(),
  passed: false,
};
const transfers = [];
let cookie = "",
  asset,
  invitedUser;

async function request(
  route,
  {
    method = "GET",
    body,
    session = cookie,
    site = origin,
    headers = {},
    binary = false,
  } = {},
) {
  const payload =
    body === undefined
      ? undefined
      : Buffer.isBuffer(body)
        ? body
        : Buffer.from(JSON.stringify(body));
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: "192.168.250.80",
        port: 8443,
        path: route,
        servername:
          new URL(site).hostname === "95.93.2.254"
            ? ""
            : new URL(site).hostname,
        ca: input.ca,
        checkServerIdentity: (_hostname, certificate) =>
          checkServerIdentity(new URL(site).hostname, certificate),
        method,
        headers: {
          Origin: site,
          Host: new URL(site).host,
          Cookie: session,
          ...(payload
            ? {
                "Content-Length": payload.length,
                "Content-Type": Buffer.isBuffer(body)
                  ? "application/octet-stream"
                  : "application/json",
              }
            : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks = [],
          hash = createHash("sha256");
        let bytes = 0;
        res.on("data", (data) => {
          bytes += data.length;
          if (binary) hash.update(data);
          else if (bytes < 8 * 1024 ** 2) chunks.push(data);
          else req.destroy(new Error("Control response exceeded test bound"));
        });
        res.on("error", reject);
        res.on("end", () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks),
            bytes,
            sha256: binary ? hash.digest("hex") : null,
          }),
        );
      },
    );
    req.on("error", reject);
    req.setTimeout(180000, () =>
      req.destroy(new Error("Fixture request deadline exceeded")),
    );
    req.end(payload);
  });
}

function cookies(response) {
  const values = (response.headers["set-cookie"] || []).filter(
    (c) => !c.startsWith("aia_mfa=;"),
  );
  for (const value of values) {
    assert.match(value, /HttpOnly/);
    assert.match(value, /Secure/);
    assert.match(value, /SameSite=Strict/);
    assert.doesNotMatch(value, /Domain=/i);
  }
  return values.map((c) => c.split(";")[0]).join("; ");
}

async function call(route, body, options = {}) {
  const response = await request("/api" + route, {
    ...options,
    method: body === undefined ? "GET" : "POST",
    body,
  });
  assert.equal(
    response.status,
    200,
    "API status at " + route.replace(/[A-Za-z0-9_-]{43}/g, "[id]"),
  );
  return JSON.parse(response.body);
}

try {
  for (const site of [origin, mediaOrigin]) {
    const page = await request("/", { site, session: "" });
    assert.equal(page.status, 200);
    assert.match(page.headers["content-security-policy"], /nonce-/);
    assert.equal(
      (await request("/api/library", { site, session: "" })).status,
      401,
    );
    for (const route of [
      "/admin",
      "/setup",
      "/api/uploadrequest",
      "/uploadrequest",
    ])
      assert.equal((await request(route, { site, session: "" })).status, 404);
  }
  const forbidden = await request("/api/auth/logout", {
    method: "POST",
    body: {},
    headers: { Origin: "https://unrelated.aia.test" },
    session: "",
  });
  assert.equal(forbidden.status, 403);
  const started = await request("/api/auth/login", {
    method: "POST",
    body: { username: input.username, password: input.password },
    session: "",
  });
  assert.equal(started.status, 200);
  cookie = cookies(started);
  assert.equal((await request("/api/library")).status, 428);
  const setup = await call("/auth/mfa/setup", {});
  const totp = new OTPAuth.TOTP({ secret: setup.secret });
  const enrollmentCounter = Math.floor(Date.now() / 30000);
  const enrolled = await request("/api/auth/mfa/confirm", {
    method: "POST",
    body: { code: totp.generate({ timestamp: enrollmentCounter * 30000 }) },
  });
  assert.equal(enrolled.status, 200);
  cookie = cookies(enrolled);
  await call("/auth/logout", {});
  cookie = "";
  const challenge = await request("/api/auth/login", {
    method: "POST",
    body: { username: input.username, password: input.password },
  });
  assert.equal(JSON.parse(challenge.body).mfaRequired, true);
  cookie = cookies(challenge);
  assert.equal((await request("/api/library")).status, 401);
  const replayed = await request("/api/auth/verify", {
    method: "POST",
    body: { code: totp.generate({ timestamp: enrollmentCounter * 30000 }) },
  });
  assert.equal(replayed.status, 401);
  report.enrollmentOtpReplayDenied = true;
  const verified = await request("/api/auth/verify", {
    method: "POST",
    body: {
      code: totp.generate({
        timestamp:
          Math.max(enrollmentCounter + 1, Math.floor(Date.now() / 30000)) *
          30000,
      }),
    },
  });
  assert.equal(verified.status, 200);
  cookie = cookies(verified);
  const me = await call("/auth/me");
  if (input.transferOrigin) {
    assert.equal(me.mediaUrl, mediaOrigin);
    assert.equal(
      me.transferUrl,
      origin + (mediaOrigin === origin ? "/transfer" : ""),
    );
  }
  assert.equal(me.user.mfaEnabled, true);
  report.passwordMfaAndCookieFlags = true;
  const library = await call("/library", undefined, { site: mediaOrigin });
  assert.ok(library.items.length > 0);
  const first = library.items[0];
  assert.equal(
    (
      await request("/api/library/" + first.id + "/preview", {
        site: mediaOrigin,
        binary: true,
      })
    ).status,
    200,
  );
  report.nativeBrowseAndPreview = true;

  const png = readFileSync("/app/tests/fixtures/profile.png");
  const boundary = "ingress-fixture-" + randomBytes(8).toString("hex");
  const multipart = Buffer.concat([
    Buffer.from(
      "--" +
        boundary +
        '\r\nContent-Disposition: form-data; name="file"; filename="' +
        input.username +
        '.png"\r\nContent-Type: image/png\r\n\r\n',
    ),
    png,
    Buffer.from("\r\n--" + boundary + "--\r\n"),
  ]);
  const upload = await request("/api/library/upload?size=" + png.length, {
    site: mediaOrigin,
    method: "POST",
    body: multipart,
    headers: { "Content-Type": "multipart/form-data; boundary=" + boundary },
  });
  assert.equal(upload.status, 200);
  asset = JSON.parse(upload.body).id;
  const original = await request("/api/library/" + asset + "/download", {
    site: mediaOrigin,
    binary: true,
  });
  assert.equal(original.sha256, createHash("sha256").update(png).digest("hex"));
  const range = await request("/api/library/" + asset + "/download", {
    site: mediaOrigin,
    headers: { Range: "bytes=0-31" },
    binary: true,
  });
  assert.equal(range.status, 206);
  assert.equal(range.bytes, 32);
  report.nativeLibraryUploadDownloadAndRange = true;

  const chunk = randomBytes(16 * 1024 ** 2),
    size = chunk.length * 8;
  const expected = createHash("sha256");
  const transfer = (
    await call("/transfers", {
      title: input.username + " 128 MiB proof",
      days: 1,
      password: "Synthetic-recipient-only1!",
      downloadLimit: 4,
      files: [{ name: "proxy-resume-proof.bin", size }],
    })
  ).transfer;
  transfers.push(transfer.id);
  if (input.transferOrigin)
    assert.equal(transfer.link, origin + "/t/" + transfer.id);
  const invitation = await call("/admin/users", {
    username: input.username + "_invited",
    name: "Synthetic ingress invitee",
    role: "marketer",
    libraryAccess: false,
  });
  invitedUser = invitation.user;
  if (input.mediaOrigin)
    assert.ok(invitation.invitationUrl.startsWith(mediaOrigin + "/join#"));
  const invitationToken = invitation.invitationUrl.split("#")[1];
  assert.equal(
    (
      await request("/api/auth/login", {
        method: "POST",
        session: "",
        body: { username: invitedUser.username, password: input.password },
      })
    ).status,
    401,
  );
  const profileMultipart = Buffer.concat([
    Buffer.from(
      "--" +
        boundary +
        '\r\nContent-Disposition: form-data; name="photo"; filename="profile.png"\r\nContent-Type: image/png\r\n\r\n',
    ),
    png,
    Buffer.from("\r\n--" + boundary + "--\r\n"),
  ]);
  await call("/auth/invitation/photo", profileMultipart, {
    session: "",
    headers: {
      "Content-Type": "multipart/form-data; boundary=" + boundary,
      "x-aia-invitation": invitationToken,
    },
  });
  const invitedStart = await request("/api/auth/invitation/start", {
    method: "POST",
    session: "",
    body: { token: invitationToken, password: input.password },
  });
  assert.equal(invitedStart.status, 200);
  const invitedSetup = JSON.parse(invitedStart.body);
  const invitedFinish = await request("/api/auth/invitation/complete", {
    method: "POST",
    session: cookies(invitedStart),
    body: {
      code: new OTPAuth.TOTP({ secret: invitedSetup.secret }).generate(),
    },
  });
  assert.equal(invitedFinish.status, 200);
  const invitedCookie = cookies(invitedFinish);
  assert.equal(
    (await request("/api/library", { session: invitedCookie })).status,
    403,
  );
  assert.equal(
    (
      await request("/api/transfers/" + transfer.id + "/revoke", {
        method: "POST",
        body: {},
        session: invitedCookie,
      })
    ).status,
    404,
  );
  assert.equal(
    (await request("/api/admin/users", { session: invitedCookie })).status,
    403,
  );
  assert.equal(
    (
      await request("/api/auth/invitation/read", {
        method: "POST",
        session: "",
        body: { token: invitationToken },
      })
    ).status,
    410,
  );
  report.invitationMfaSingleUseAndPermissions = true;
  const file = transfer.files[0];
  const start = Date.now();
  for (let offset = 0; offset < size; offset += chunk.length) {
    const response = await call(
      "/transfers/" +
        transfer.id +
        "/chunk?fileId=" +
        file.id +
        "&offset=" +
        offset,
      chunk,
    );
    assert.equal(response.uploadedBytes, offset + chunk.length);
    expected.update(chunk);
    if (offset === chunk.length) {
      const resumed = (await call("/transfers/" + transfer.id)).transfer;
      assert.equal(resumed.files[0].uploadedBytes, 2 * chunk.length);
      report.confirmedResumeOffset = resumed.files[0].uploadedBytes;
    }
  }
  report.uploadMiBPerSecond =
    Math.round((size / 1024 ** 2 / ((Date.now() - start) / 1000)) * 100) / 100;
  await call("/transfers/" + transfer.id + "/complete-file", {
    fileId: file.id,
  });
  await call("/transfers/" + transfer.id + "/activate", {});
  const path = "/api/public/" + transfer.id;
  assert.equal(
    (await call("/public/" + transfer.id, undefined, { session: "" })).locked,
    true,
  );
  assert.equal(
    (await request(path + "/files/" + file.id, { session: "" })).status,
    403,
  );
  const denied = await request(path + "/authorize", {
    method: "POST",
    body: { password: "wrong" },
    session: "",
  });
  assert.equal(denied.status, 403);
  const authorized = await request(path + "/authorize", {
    method: "POST",
    body: { password: "Synthetic-recipient-only1!" },
    session: "",
  });
  assert.equal(authorized.status, 200);
  const recipient = cookies(authorized);
  const downloaded = await request(path + "/files/" + file.id, {
    session: recipient,
    binary: true,
  });
  assert.equal(downloaded.bytes, size);
  assert.equal(downloaded.sha256, expected.digest("hex"));
  const partial = await request(path + "/files/" + file.id, {
    session: recipient,
    headers: { Range: "bytes=1024-2047" },
    binary: true,
  });
  assert.equal(partial.status, 206);
  assert.equal(partial.bytes, 1024);
  assert.equal(
    partial.sha256,
    createHash("sha256").update(chunk.subarray(1024, 2048)).digest("hex"),
  );
  const zip = await request(path + "/archive", {
    session: recipient,
    binary: true,
  });
  assert.equal(zip.status, 200);
  assert.ok(zip.bytes > size);
  const libraryShare = (
    await call("/transfers", {
      title: input.username + " library share proof",
      days: 1,
      resourceIds: [asset],
    })
  ).transfer;
  transfers.push(libraryShare.id);
  const sharedFiles = await call("/public/" + libraryShare.id, undefined, {
    session: "",
  });
  assert.equal(sharedFiles.locked, false);
  const sharedPath =
    "/api/public/" + libraryShare.id + "/files/" + sharedFiles.files[0].id;
  const sharedDownload = await request(sharedPath, {
    session: "",
    binary: true,
  });
  assert.equal(
    sharedDownload.sha256,
    createHash("sha256").update(png).digest("hex"),
  );
  await call("/transfers/" + libraryShare.id + "/revoke", {});
  assert.equal((await request(sharedPath, { session: "" })).status, 410);
  report.nativeLibraryShareAndIndependentRevocation = true;
  const { Store } = await import("/app/services/transfer-api/src/store.ts");
  const fixtureStore = new Store(process.env.AIA_DATA_DIR || "/data");
  try {
    const expired = fixtureStore.run(
      "UPDATE transfers SET expires_at=? WHERE id=? AND owner=?",
      new Date(Date.now() - 1000).toISOString(),
      transfer.id,
      me.user.id,
    );
    assert.equal(expired.changes, 1);
  } finally {
    fixtureStore.close();
  }
  assert.equal((await request(path, { session: recipient })).status, 410);
  assert.equal(
    (await request(path + "/files/" + file.id, { session: recipient })).status,
    410,
  );
  report.syntheticExpiredRecordEnforced = true;
  await call("/transfers/" + transfer.id + "/revoke", {});
  assert.equal(
    (await request(path + "/files/" + file.id, { session: recipient })).status,
    410,
  );
  report.largeTransfer = {
    bytes: size,
    chunkBytes: chunk.length,
    exactSha256: downloaded.sha256,
    passwordEnforced: true,
    resumeVerified: true,
    rangeVerified: true,
    zipStreamVerified: true,
    cachedLinkDeniedAfterRevoke: true,
  };
  report.passed = true;
} finally {
  for (const id of transfers) await call("/transfers/" + id + "/revoke", {});
  if (asset) {
    await call(
      "/library/" + asset + "/state",
      { state: 2 },
      { site: mediaOrigin },
    );
    await call(
      "/library/" + asset + "/delete",
      { resourceId: asset },
      { site: mediaOrigin },
    );
    report.fixtureAssetRemoved = true;
  }
  if (invitedUser) {
    await call("/admin/users/" + invitedUser.id + "/delete", {
      username: invitedUser.username,
    });
    report.fixtureInviteeRemoved = true;
  }
  report.fixtureAsset = asset;
  report.fixtureTransfers = transfers;
  report.fixtureUsername = input.username;
  report.fixtureInvitedUsername = invitedUser?.username;
  report.finishedAt = new Date().toISOString();
  console.log(JSON.stringify(report));
}

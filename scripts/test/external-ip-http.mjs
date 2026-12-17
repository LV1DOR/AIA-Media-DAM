import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import https from "node:https";
import { checkServerIdentity } from "node:tls";
import net from "node:net";

const viaLan = process.argv.includes("--via-lan");
const ca = await readFile(".local/deployment/AIA-LAN-CA.crt");
const target = viaLan ? "192.168.250.80" : "95.93.2.254";
async function request(host, path, { port = 8443, headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const payload =
      body === undefined ? undefined : Buffer.from(JSON.stringify(body));
    const req = https.request(
      {
        hostname: target,
        port,
        path,
        agent: false,
        servername: net.isIP(host) ? "" : host,
        ca,
        checkServerIdentity: (_name, cert) => checkServerIdentity(host, cert),
        method: payload ? "POST" : "GET",
        headers: {
          Host: host + ":" + port,
          Origin: "https://" + host + ":" + port,
          ...(payload
            ? {
                "Content-Type": "application/json",
                "Content-Length": payload.length,
              }
            : {}),
          ...headers,
        },
      },
      (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("end", () =>
          resolve({
            status: response.statusCode,
            headers: response.headers,
            body: Buffer.concat(chunks).toString(),
          }),
        );
      },
    );
    req.setTimeout(8000, () =>
      req.destroy(new Error("HTTPS connection deadline exceeded")),
    );
    req.on("error", reject);
    req.end(payload);
  });
}

const report = {
  checkedAt: new Date().toISOString(),
  transport: target,
  scope: viaLan
    ? "Public URLs and TLS over forced NAS LAN transport"
    : "Public endpoint traversal from this workstation",
  certificateValidationEnabled: true,
  origins: [],
  passed: false,
};
for (const host of ["95.93.2.254", "media.aia.test", "transfer.aia.test"]) {
  const page = await request(host, "/");
  assert.equal(page.status, 200);
  assert.match(page.headers["content-security-policy"], /nonce-/);
  const paths = [...page.body.matchAll(/(?:src|href)="([^"#]+)"/g)]
    .map((match) => match[1])
    .filter((path) => path.startsWith("/_next/static/"));
  for (const path of new Set(paths))
    assert.equal((await request(host, path)).status, 200);
  assert.equal((await request(host, "/api/health")).status, 200);
  assert.equal((await request(host, "/api/library")).status, 401);
  report.origins.push({ host, staticAssetsChecked: new Set(paths).size });
}
for (const [path, title] of [
  ["/", "AIA Media"],
  ["/transfer", "AIA Transfer"],
  ["/join", "AIA Media"],
  ["/t/" + "A".repeat(43), "AIA Transfer"],
]) {
  const page = await request("95.93.2.254", path);
  assert.equal(page.status, 200);
  assert.ok(
    page.body.includes("<title>" + title + "</title>"),
    path + " product metadata",
  );
  for (const asset of new Set(
    [...page.body.matchAll(/(?:src|href)="([^"#]+)"/g)]
      .map((match) => match[1])
      .filter((value) => value.startsWith("/_next/static/")),
  ))
    assert.equal((await request("95.93.2.254", asset)).status, 200);
}
const canonical = await request("95.93.2.254", "/transfer/");
assert.ok([307, 308].includes(canonical.status));
assert.equal(
  new URL(canonical.headers.location, "https://95.93.2.254:8443").href,
  "https://95.93.2.254:8443/transfer",
);
report.mediaRootTransferPathAndPublicRoutesVerified = true;
if (viaLan) {
  for (const port of [8443, 8444])
    assert.equal(
      (await request("192.168.250.80", "/api/health", { port })).status,
      200,
    );
  assert.equal(
    (await request("95.93.2.254", "/api/health", { port: 8444 })).status,
    421,
  );
  report.bothNoSniIpCertificatesAndLanRoutesVerified = true;
}
assert.equal(
  (
    await request("media.aia.test", "/", {
      headers: { Host: "unknown.invalid:8443" },
    })
  ).status,
  421,
);
assert.equal(
  (
    await request("media.aia.test", "/", {
      headers: { Host: "95.93.2.254:8443" },
    })
  ).status,
  421,
);
for (const path of ["/admin", "/setup", "/api/uploadrequest", "/uploadrequest"])
  assert.equal((await request("95.93.2.254", path)).status, 404);
assert.equal(
  (
    await request("95.93.2.254", "/api/auth/logout", {
      body: {},
      headers: { Origin: "https://unrelated.invalid" },
    })
  ).status,
  403,
);
report.passed = true;
await writeFile(
  ".local/external-ip/http-" + (viaLan ? "lan" : "public") + ".json",
  JSON.stringify(report, null, 2),
);
console.log(JSON.stringify(report));

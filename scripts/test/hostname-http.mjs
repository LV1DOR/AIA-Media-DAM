import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import https from "node:https";

// Read-only HTTPS checks. Names resolve within this process, without DNS edits.
const ca = await readFile(".local/deployment/AIA-LAN-CA.crt");
async function request(hostname, path, { port = 8443, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      {
        hostname,
        servername: hostname === "192.168.250.80" ? "" : hostname,
        port,
        path,
        ca,
        headers,
        lookup: (_host, options, done) =>
          options.all
            ? done(null, [{ address: "192.168.250.80", family: 4 }])
            : done(null, "192.168.250.80", 4),
      },
      (response) => {
        const chunks = [];
        response.on("data", (bytes) => chunks.push(bytes));
        response.on("end", () =>
          resolve({
            status: response.statusCode,
            headers: response.headers,
            body: Buffer.concat(chunks).toString(),
          }),
        );
      },
    );
    req.setTimeout(15000, () =>
      req.destroy(new Error("HTTPS deadline exceeded")),
    );
    req.on("error", reject);
  });
}
const report = {
  checkedAt: new Date().toISOString(),
  certificateValidation: true,
  publicDnsChanged: false,
  origins: [],
  passed: false,
};
for (const hostname of [
  "media.aia.test",
  "transfer.aia.test",
  "192.168.250.80",
]) {
  const response = await request(hostname, "/");
  assert.equal(response.status, 200);
  assert.match(response.headers["content-security-policy"], /nonce-/);
  assert.equal(response.headers["x-content-type-options"], "nosniff");
  assert.equal(response.headers["x-frame-options"], "DENY");
  assert.equal((await request(hostname, "/api/health")).status, 200);
  assert.equal((await request(hostname, "/api/library")).status, 401);
  const paths = [...response.body.matchAll(/(?:src|href)="([^"#]+)"/g)]
    .map((match) => match[1])
    .filter((value) => value.startsWith("/_next/static/"));
  for (const path of new Set(paths))
    assert.equal((await request(hostname, path)).status, 200);
  report.origins.push({
    hostname,
    status: response.status,
    staticAssetsChecked: new Set(paths).size,
  });
}
assert.equal(
  (await request("192.168.250.80", "/api/health", { port: 8444 })).status,
  200,
);
assert.equal(
  (
    await request("media.aia.test", "/", {
      headers: { Host: "unrelated.aia.test" },
    })
  ).status,
  421,
);
assert.equal(
  (
    await request("media.aia.test", "/", {
      headers: { Host: "transfer.aia.test:8443" },
    })
  ).status,
  421,
);
for (const path of ["/admin", "/setup", "/api/uploadrequest", "/uploadrequest"])
  assert.equal((await request("transfer.aia.test", path)).status, 404);
report.unknownHostsAndSniMismatchDenied = true;
report.legacyIpRoutesWorking = true;
report.passed = true;
await writeFile(
  ".local/public-ingress/http.json",
  JSON.stringify(report, null, 2),
);
console.log(JSON.stringify(report));

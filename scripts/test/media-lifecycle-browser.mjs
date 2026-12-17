// Owner-authorized deployed NAS integration. Only newly created disposable users/media.
import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import * as OTPAuth from "otpauth";
import assert from "node:assert/strict";
if (!process.argv.includes("--execute-nas-fixture"))
  throw new Error("Explicit NAS fixture mode required");
const input = JSON.parse(readFileSync(0, "utf8"));
if (!/^qa_install_ingress_[a-f0-9]+$/.test(input.username))
  throw new Error("Disposable operator identity required");
const origin = input.origin || "https://95.93.2.254:8443";
if (
  !["https://95.93.2.254:8443", "https://192.168.250.80:8443"].includes(origin)
)
  throw new Error("Unexpected NAS origin");
const browser = await chromium.launch();
const admin = await browser.newContext({
  ignoreHTTPSErrors: true,
  viewport: { width: 1440, height: 1000 },
});
const page = await admin.newPage(),
  errors = [],
  missingAssets = [],
  hosts = new Set();
const report = {
  scope:
    "Real browser, deployed NAS API and ResourceSpace, disposable fixtures only",
  origin,
  passed: false,
  roles: [],
  fixtures: { users: [], resources: [], transfers: [] },
};
const image = await readFile(
  new URL("../../tests/fixtures/profile.png", import.meta.url),
);
const contexts = [];
function observe(context) {
  context.on("page", (p) => p.on("pageerror", (e) => errors.push(e.message)));
  context.on("request", (r) => {
    const url = new URL(r.url());
    if (["https:", "http:"].includes(url.protocol)) hosts.add(url.host);
  });
  context.on("response", (r) => {
    if (r.status() === 404 && /\/_next\/|\/fonts\//.test(r.url()))
      missingAssets.push(r.url());
  });
}
observe(admin);
page.on("pageerror", (e) => errors.push(e.message));
async function call(context, path, body, status = 200) {
  const response = await context.request.fetch(origin + "/api" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { Origin: origin },
    ...(body === undefined ? {} : { data: body }),
  });
  assert.equal(
    response.status(),
    status,
    path + " " + (response.status() === status ? "" : await response.text()),
  );
  return response;
}
async function post(path, body, status = 200) {
  return (await call(admin, path, body, status)).json();
}
async function section(name) {
  await page.locator(".aia-sidebar").hover();
  await page.getByRole("button", { name, exact: true }).click();
  await page.mouse.move(700, 180);
  await page.getByRole("heading", { name, exact: true }).waitFor();
}
async function detail(name) {
  await page.getByRole("button", { name: "View " + name, exact: true }).click();
  await page.getByRole("dialog").waitFor();
}
try {
  const login = await post("/auth/login", {
    username: input.username,
    password: input.password,
  });
  if (login.mfaRequired) {
    if (!input.secret)
      throw new Error("Existing QA authenticator required on private stdin");
    const step = Math.max(
      Math.floor(Date.now() / 30000),
      (input.step || 0) + 1,
    );
    while (step > Math.floor(Date.now() / 30000) + 1)
      await new Promise((r) => setTimeout(r, 1000));
    await post("/auth/verify", {
      code: new OTPAuth.TOTP({ secret: input.secret }).generate({
        timestamp: step * 30000,
      }),
    });
  } else {
    const mfa = await post("/auth/mfa/setup", {});
    await post("/auth/mfa/confirm", {
      code: new OTPAuth.TOTP({ secret: mfa.secret }).generate(),
    });
  }
  await page.goto(origin, { waitUntil: "networkidle" });
  await page
    .getByRole("heading", { name: "Media library", exact: true })
    .waitFor();
  assert.equal(
    await page.getByText("Connected apps", { exact: true }).count(),
    0,
  );
  const cookie = (await admin.cookies()).find((c) => c.name === "aia_staff");
  assert.ok(
    cookie.secure &&
      cookie.httpOnly &&
      cookie.sameSite === "Strict" &&
      cookie.path === "/",
  );
  await section("Transfers");
  await page.goto(origin + "/transfer", { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Transfers", exact: true }).waitFor();
  assert.equal(
    (await admin.cookies()).find((c) => c.name === "aia_staff").value,
    cookie.value,
  );
  await page.goto(origin, { waitUntil: "networkidle" });
  report.sidebarAndSameOriginSession = true;
  for (const role of ["marketer", "reviewer"]) {
    const username = input.username + (role === "marketer" ? "_m" : "_r");
    const invite = await post("/admin/users", {
      username,
      name: "Synthetic lifecycle " + role,
      role,
      libraryAccess: true,
    });
    report.fixtures.users.push({ id: invite.user.id, username });
    assert.ok(invite.invitationUrl.startsWith(origin + "/join#"));
    const user = await browser.newContext({ ignoreHTTPSErrors: true });
    contexts.push(user);
    observe(user);
    const token = invite.invitationUrl.split("#")[1];
    const photo = await user.request.post(
      origin + "/api/auth/invitation/photo",
      {
        headers: { Origin: origin, "x-aia-invitation": token },
        multipart: {
          photo: { name: "profile.png", mimeType: "image/png", buffer: image },
        },
      },
    );
    assert.equal(photo.status(), 200, await photo.text());
    const setup = await (
      await call(user, "/auth/invitation/start", {
        token,
        password: input.password,
      })
    ).json();
    await call(user, "/auth/invitation/complete", {
      code: new OTPAuth.TOTP({ secret: setup.secret }).generate(),
    });
    const uploadPage = await user.newPage();
    await uploadPage.goto(origin, { waitUntil: "networkidle" });
    await uploadPage
      .getByRole("banner")
      .getByRole("button", { name: "Upload media", exact: true })
      .click();
    assert.match(
      await uploadPage.getByRole("dialog").textContent(),
      /administrator approval/,
    );
    const name = username + ".png";
    await uploadPage
      .locator("input[type=file]")
      .setInputFiles({ name, mimeType: "image/png", buffer: image });
    const finished = uploadPage.waitForResponse(
      (r) =>
        r.url().includes("/api/library/upload?") &&
        r.request().method() === "POST",
    );
    await uploadPage
      .getByRole("button", { name: "Upload to library", exact: true })
      .click();
    const uploadResponse = await finished;
    const uploaded = await uploadResponse.json();
    assert.equal(uploadResponse.status(), 200, JSON.stringify(uploaded));
    assert.equal(uploaded.state, -1);
    assert.ok(uploaded.id > 0);
    const id = uploaded.id;
    report.fixtures.resources.push(id);
    await uploadPage.getByRole("dialog").waitFor({ state: "detached" });
    assert.equal(
      await uploadPage
        .getByRole("button", { name: "View " + name, exact: true })
        .count(),
      0,
    );
    await call(user, "/library/" + id + "/state", { state: 0 }, 403);
    await call(user, "/library?state=-1", undefined, 403);
    await call(user, "/library/" + id + "/preview", undefined, 403);
    await call(
      user,
      "/transfers",
      { title: "Unapproved fixture", resourceIds: [id], days: 1 },
      403,
    );
    await section("Pending approval");
    await detail(name);
    await page
      .getByRole("button", { name: "Approve and publish", exact: true })
      .click();
    await page
      .getByRole("dialog")
      .getByText("In library", { exact: true })
      .waitFor();
    const downloaded = await call(user, "/library/" + id + "/download");
    assert.equal(
      createHash("sha256")
        .update(await downloaded.body())
        .digest("hex"),
      createHash("sha256").update(image).digest("hex"),
    );
    const share = await post("/transfers", {
      title: "Synthetic lifecycle " + role,
      resourceIds: [id],
      days: 1,
    });
    report.fixtures.transfers.push(share.transfer.id);
    const guest = await browser.newContext({ ignoreHTTPSErrors: true });
    contexts.push(guest);
    observe(guest);
    const publicFiles = await (
      await call(guest, "/public/" + share.transfer.id)
    ).json();
    const receiver = await guest.newPage();
    await receiver.goto(share.transfer.link, { waitUntil: "networkidle" });
    await receiver
      .getByRole("link", { name: "Download", exact: true })
      .waitFor();
    assert.equal(
      await receiver.getByLabel("Username", { exact: true }).count(),
      0,
    );
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Archive", exact: true })
      .click();
    await page
      .getByRole("dialog")
      .getByText("Archived", { exact: true })
      .waitFor();
    await call(
      guest,
      "/public/" + share.transfer.id + "/files/" + publicFiles.files[0].id,
      undefined,
      410,
    );
    await page.keyboard.press("Escape");
    await section("Archive");
    await detail(name);
    await page
      .getByRole("button", { name: "Restore to library", exact: true })
      .click();
    await page
      .getByRole("dialog")
      .getByText("In library", { exact: true })
      .waitFor();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Archive", exact: true })
      .click();
    await page
      .getByRole("dialog")
      .getByText("Archived", { exact: true })
      .waitFor();
    await call(user, "/library/" + id + "/delete", { resourceId: id }, 403);
    await page
      .getByRole("button", { name: "Delete permanently", exact: true })
      .click();
    await page
      .getByLabel("Type asset number " + id + " to confirm")
      .fill(String(id));
    await page
      .getByRole("button", { name: "Confirm permanent deletion", exact: true })
      .click();
    await page.getByRole("dialog").waitFor({ state: "detached" });
    await post("/transfers/" + share.transfer.id + "/revoke", {});
    await page.locator(".aia-sidebar").hover();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("button", { name: "Staff", exact: true }).click();
    const row = page.locator(".staff-row").filter({ hasText: "@" + username });
    await row
      .getByRole("button", { name: "Remove account", exact: true })
      .click();
    await page
      .getByLabel("Type username " + username + " to confirm")
      .fill(username);
    await page
      .getByRole("button", { name: "Confirm account removal", exact: true })
      .click();
    await row.waitFor({ state: "detached" });
    await call(user, "/auth/me", undefined, 401);
    await call(user, "/auth/invitation/read", { token }, 410);
    await page.keyboard.press("Escape");
    report.roles.push({
      role,
      invitationMfa: true,
      pendingPrivate: true,
      publicationBypassBlocked: true,
      approvedDownloadExact: true,
      archiveReceiverDownloadBlocked: true,
      restore: true,
      permanentDeleteUi: true,
      accountRemovalUi: true,
      sessionAndInvitationInvalidated: true,
    });
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(missingAssets, []);
  assert.deepEqual([...hosts], [new URL(origin).host]);
  report.pageErrors = errors.length;
  report.missingAssets = missingAssets.length;
  report.passed = true;
} finally {
  for (const fixture of report.fixtures.users) {
    const existing = await call(admin, "/admin/users")
      .then((r) => r.json())
      .catch(() => ({ users: [] }));
    if (existing.users.some((u) => u.id === fixture.id))
      await post("/admin/users/" + fixture.id + "/delete", {
        username: fixture.username,
      }).catch(() => {});
  }
  for (const id of report.fixtures.transfers)
    await post("/transfers/" + id + "/revoke", {}).catch(() => {});
  // Only IDs returned by this run's uploads; no existing library resources.
  for (const id of report.fixtures.resources) {
    const detail = await call(admin, "/library/" + id)
      .then((r) => r.json())
      .catch(() => null);
    if (detail && detail.asset.title.startsWith(input.username)) {
      await post("/library/" + id + "/state", { state: 2 }).catch(() => {});
      await post("/library/" + id + "/delete", { resourceId: id }).catch(
        () => {},
      );
    }
  }
  for (const context of contexts) await context.close();
  await browser.close();
  await mkdir(".local/account-media", { recursive: true });
  await writeFile(
    ".local/account-media/native-browser.json",
    JSON.stringify(report, null, 2) + "\n",
  );
}
console.log(JSON.stringify(report));

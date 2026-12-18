import { test, expect } from "@playwright/test";
import { mkdir, writeFile, copyFile, rm } from "node:fs/promises";
import path from "node:path";
import { translate, type Locale } from "../../packages/ui/src/lib/i18n.js";

const fixture = "http://127.0.0.1:4522",
  output = ".local/branding-reference";
test("capture branded application pages and dialogs with synthetic content", async ({
  page,
  request,
  context,
}) => {
  test.setTimeout(300000);
  page.setDefaultTimeout(12000);
  await context.addInitScript(() =>
    localStorage.setItem("aia-motion", "reduced"),
  );
  await mkdir(output, { recursive: true });
  const screens: {
    file: string;
    title: string;
    locale: Locale;
    width: number;
  }[] = [];
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && ["3210", "3211"].includes(url.port)
      ? route.continue()
      : route.abort();
  });
  const config = async (data: Record<string, unknown>) => {
    await request.post(fixture + "/__qa/config", { data });
  };
  const folder = path.resolve(".local/branding-reference/fixture-directory/F1");
  await mkdir(path.join(folder, "PodiumCeremony"), { recursive: true });
  await copyFile(
    "tests/fixtures/profile.png",
    path.join(folder, "PodiumCeremony", "sample.png"),
  );
  try {
    for (const locale of ["en-GB", "pt-PT"] as const) {
      const tr = (text: string) => translate(locale, text);
      const shot = async (name: string, title: string) => {
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({
          path: output + "/" + locale + "-" + name + ".png",
          fullPage: true,
          animations: "disabled",
        });
        screens.push({
          file: locale + "-" + name + ".png",
          title,
          locale,
          width: page.viewportSize()!.width,
        });
      };
      const button = (name: string) =>
        page.getByRole("button", { name: tr(name), exact: true });
      const language = async () => {
        await page
          .getByRole("combobox", { name: "Language / Idioma" })
          .selectOption(locale);
      };
      const section = async (name: string) => {
        await page.locator(".aia-sidebar").hover();
        await button(name).click();
        await page.mouse.move(900, 170);
      };
      await page.setViewportSize({ width: 1440, height: 1000 });
      await config({
        count: 12,
        role: "admin",
        signedIn: false,
        libraryAccess: true,
        needsMfaEnrollment: false,
        error: false,
        broken: false,
        delay: 0,
        publicDelay: 0,
        publicSeconds: null,
        resetCollections: true,
        pending: [],
        archived: [],
        mfaError: false,
        mfaRequired: true,
      });
      await page.goto("/");
      await language();
      await shot("01-sign-in", "Sign-in");
      await page.getByLabel(tr("Username"), { exact: true }).fill("synthetic");
      await page
        .getByLabel(tr("Password"), { exact: true })
        .fill("Synthetic-password-only1!");
      await button("Sign in").click();
      await expect(
        page.getByRole("heading", {
          name: tr("Two-factor authentication"),
          exact: true,
        }),
      ).toBeVisible();
      await shot("02-mfa-sign-in", "Authenticator sign-in");
      await button("Back to sign in").click();
      await button("Forgot password?").click();
      await shot("03-password-recovery", "Password recovery: username");
      await page.getByLabel(tr("Username"), { exact: true }).fill("synthetic");
      await button("Continue to authenticator").click();
      await expect(
        page.getByRole("heading", {
          name: tr("Verify your authenticator"),
          exact: true,
        }),
      ).toBeVisible();
      await shot(
        "04-recovery-authenticator",
        "Password recovery: authenticator",
      );
      await page
        .getByRole("textbox", { name: tr("One-time code"), exact: true })
        .pressSequentially("123456");
      await page.getByLabel(tr("New password"), { exact: true }).waitFor();
      await shot("05-new-password", "Password recovery: new password");
      await page
        .getByLabel(tr("New password"), { exact: true })
        .fill("Synthetic-branding-password1!");
      await page
        .getByLabel(tr("Confirm new password"), { exact: true })
        .fill("Synthetic-branding-password1!");
      await button("Save new password").click();
      await page
        .getByRole("heading", { name: tr("Password updated"), exact: true })
        .waitFor();
      await shot("06-password-updated", "Password recovery: complete");
      await config({ signedIn: true, needsMfaEnrollment: true });
      await page.goto("/");
      await page
        .getByRole("heading", {
          name: tr("Secure your staff account"),
          exact: true,
        })
        .waitFor();
      await shot("07-enrollment", "Required authenticator enrollment");
      await button("Set up authenticator").click();
      await page.locator(".qr svg").waitFor();
      await shot(
        "08-enrollment-qr",
        "Authenticator QR setup - synthetic secret",
      );
      await config({ signedIn: true, needsMfaEnrollment: false });
      const root = (
        await (
          await request.post(fixture + "/api/collections", {
            data: { name: "F1", resourceIds: [1, 2] },
          })
        ).json()
      ).id;
      await request.post(fixture + "/api/collections", {
        data: { name: "PodiumCeremony", parentRef: root, resourceIds: [3] },
      });
      await page.goto("/");
      await page
        .getByRole("heading", { name: tr("Media library"), exact: true })
        .waitFor();
      await page.locator(".gallery-card").first().waitFor();
      await shot("09-library", "Media library");
      await button("Switch to dark theme").click();
      await shot("10-library-dark", "Media library: dark theme");
      await button("Switch to light theme").click();
      await page.locator(".gallery-card-open").first().click();
      await page
        .getByRole("dialog")
        .locator(".detail-layout, .detail-preview")
        .first()
        .waitFor();
      await shot("11-media-details", "Media details and metadata");
      await button("Close dialog").click();
      await page
        .getByRole("button", { name: new RegExp("^" + tr("Fullscreen ")) })
        .first()
        .click();
      await page.locator(".yarl__root").waitFor();
      await shot("12-fullscreen", "Fullscreen media viewer");
      await page.keyboard.press("Escape");
      await section("Collections");
      await page
        .getByRole("heading", { name: tr("Collections"), exact: true })
        .waitFor();
      await page
        .getByRole("button", {
          name: tr("Expand {v0}").replace("{v0}", "F1"),
          exact: true,
        })
        .click();
      await shot("13-collections-tree", "Collection hierarchy");
      await button("New collection").click();
      await page.getByLabel(tr("Collection name"), { exact: true }).waitFor();
      await shot("14-create-collection", "Create collection/subcollection");
      await button("Close dialog").click();
      await button("Import a folder").click();
      await page
        .getByLabel(tr("Choose a folder"), { exact: true })
        .setInputFiles(folder);
      await shot(
        "15-folder-import-new",
        "Folder import: new collection and parent destination",
      );
      await page
        .getByLabel(tr("Import destination"), { exact: true })
        .selectOption("existing");
      await page
        .getByLabel(tr("Destination collection"), { exact: true })
        .selectOption(String(root));
      await shot(
        "16-folder-import-existing",
        "Folder import: existing collection destination",
      );
      await button("Close dialog").click();
      await config({ archived: [2], pending: [3] });
      await section("Archive");
      await page
        .getByRole("heading", { name: tr("Archive"), exact: true })
        .waitFor();
      await shot("17-trash", "Trash/archive");
      await section("Pending approval");
      await page
        .getByRole("heading", { name: tr("Pending approval"), exact: true })
        .waitFor();
      await shot("18-approval", "Administrator approval queue");
      await section("Transfers");
      await page
        .getByRole("heading", { name: tr("Transfers"), exact: true })
        .waitFor();
      await shot("19-transfer-composer", "Transfer composer and history");
      const transfer = (
        await (
          await request.post(fixture + "/api/transfers", {
            data: {
              title: "Branding sample transfer",
              note: "Synthetic recipient message",
              resourceIds: [1, 2],
              days: 7,
            },
          })
        ).json()
      ).transfer;
      await page.goto("/transfer");
      await page
        .getByRole("button", { name: "Branding sample transfer", exact: false })
        .first()
        .click();
      await page.locator(".copy-field input").waitFor();
      await shot(
        "20-transfer-details",
        "Transfer details, link and permissions",
      );
      await button("Close dialog").click();
      await button("Settings").click();
      await page.getByRole("dialog").waitFor();
      await shot("21-account-settings", "Account settings");
      for (const [name, file, title] of [
        ["Staff", "22-staff", "Staff accounts and roles"],
        [
          "Background photos",
          "23-background-photos",
          "Public background branding photos",
        ],
        ["Activity", "24-activity", "Activity audit"],
        ["Service status", "25-status", "Service status"],
      ]) {
        await button(name).click();
        await shot(file, title);
      }
      await button("Close dialog").click();
      await page.goto("/t/" + transfer.id);
      await language();
      await page
        .getByRole("heading", { name: "Branding sample transfer", exact: true })
        .waitFor();
      await shot("26-recipient", "Anonymous recipient download page");
      const locked = (
        await (
          await request.post(fixture + "/api/transfers", {
            data: {
              title: "Protected branding sample",
              resourceIds: [1, 2],
              password: "Synthetic-recipient-password1!",
              days: 7,
            },
          })
        ).json()
      ).transfer;
      await page.goto("/t/" + locked.id);
      await button("Unlock transfer").waitFor();
      await shot("27-recipient-locked", "Password-protected recipient");
      await page
        .getByLabel(tr("Transfer password"), { exact: true })
        .fill("Synthetic-recipient-password1!");
      await button("Unlock transfer").click();
      await page
        .getByRole("link", { name: tr("Download"), exact: true })
        .first()
        .waitFor();
      await shot("28-recipient-unlocked", "Unlocked recipient");
      await config({ publicSeconds: 0 });
      await page.reload();
      await page
        .getByRole("heading", { name: tr("Transfer expired"), exact: true })
        .waitFor();
      await shot("29-recipient-expired", "Expired recipient");
      await config({ publicSeconds: null });
      await page.goto("/t/" + "x".repeat(43));
      await page
        .getByRole("heading", {
          name: tr("This sharing link is inactive."),
          exact: true,
        })
        .waitFor();
      await shot("30-recipient-inactive", "Inactive/revoked recipient");
      await config({ role: "reviewer", signedIn: true });
      await page.goto("/");
      await page
        .getByRole("heading", {
          name: tr("Submit media for approval"),
          exact: true,
        })
        .waitFor();
      await shot("31-externo-uploads", "Externo: upload-only workspace");
      await config({ role: "marketer", signedIn: true });
      await page.goto("/");
      await page
        .getByRole("banner")
        .getByRole("button", { name: tr("Upload media"), exact: true })
        .click();
      await page.getByRole("dialog").waitFor();
      await shot("32-marketing-upload", "Marketing: direct library upload");
      await button("Close dialog").click();
      const invite = await (
        await request.post(fixture + "/api/admin/users", {
          data: {
            name: "Branding Example",
            username: "branding-example",
            role: "reviewer",
            libraryAccess: true,
          },
        })
      ).json();
      await page.goto(invite.invitationUrl);
      await page
        .getByRole("heading", { name: /Welcome,|Bem-vindo,/ })
        .waitFor();
      await shot(
        "33-invitation-password",
        "Invitation: password and profile photo",
      );
      await page
        .getByLabel(tr("Choose a password"), { exact: true })
        .fill("Synthetic-branding-password1!");
      await page
        .getByLabel(tr("Confirm password"), { exact: true })
        .fill("Synthetic-branding-password1!");
      await page
        .getByLabel(tr("Profile photo"), { exact: true })
        .setInputFiles("tests/fixtures/profile.png");
      await button("Continue to authenticator").click();
      await page
        .getByRole("heading", {
          name: tr("Set up your authenticator"),
          exact: true,
        })
        .waitFor();
      await shot(
        "34-invitation-authenticator",
        "Invitation: authenticator setup - synthetic secret",
      );
      await page
        .getByRole("textbox", { name: tr("One-time code"), exact: true })
        .pressSequentially("123456");
      await page
        .getByRole("heading", {
          name: tr("Account created successfully"),
          exact: true,
        })
        .waitFor();
      await page.waitForTimeout(1200);
      await shot("35-welcome-badge", "Invitation: welcome badge");
      await page.setViewportSize({ width: 390, height: 844 });
      await config({
        role: "admin",
        signedIn: true,
        pending: [],
        archived: [],
      });
      await page.goto("/");
      await page.locator(".gallery-card").first().waitFor();
      await shot("36-mobile-library", "Mobile: library");
      await page.goto("/transfer");
      await page
        .getByRole("heading", { name: tr("Transfers"), exact: true })
        .waitFor();
      await shot("37-mobile-transfers", "Mobile: transfer composer");
      await page.goto("/t/" + transfer.id);
      await page
        .getByRole("heading", { name: transfer.title, exact: true })
        .waitFor();
      await shot("38-mobile-recipient", "Mobile: recipient");
      await config({ role: "reviewer", signedIn: true });
      await page.goto("/");
      await page
        .getByRole("heading", {
          name: tr("Submit media for approval"),
          exact: true,
        })
        .waitFor();
      await shot("39-mobile-externo", "Mobile: Externo uploads");
    }
  } finally {
    await writeFile(
      output + "/screens.json",
      JSON.stringify(
        {
          capturedAt: new Date().toISOString(),
          scope:
            "Optimized local builds, synthetic data and inactive fixture QR/invitation values; no production content",
          screens,
        },
        null,
        2,
      ) + "\n",
    );
    const cleanup = path.resolve(".local/branding-reference/fixture-directory");
    expect(path.dirname(folder)).toBe(cleanup);
    await rm(cleanup, { recursive: true, force: true });
  }
});

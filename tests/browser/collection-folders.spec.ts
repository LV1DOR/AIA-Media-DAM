import { test, expect } from "@playwright/test";
import { mkdir, copyFile, writeFile, rm } from "node:fs/promises";
import path from "node:path";
const fixture = "http://127.0.0.1:4522";
test.beforeEach(async ({ request }) => {
  await request.post(fixture + "/__qa/config", {
    data: {
      role: "admin",
      signedIn: true,
      libraryAccess: true,
      count: 1000,
      pending: [],
      archived: [],
      error: false,
      delay: 0,
      broken: false,
      resetCollections: true,
      resetUploads: true,
    },
  });
});
test.afterEach(async ({ request }) => {
  await request.post(fixture + "/__qa/config", {
    data: {
      role: "admin",
      resetCollections: true,
      seedCollections: [
        {
          ref: 1,
          name: "Race weekend selection",
          parentRef: null,
          writable: true,
          resources: [1, 2, 3, 4],
        },
      ],
    },
  });
});

test("Folder tree and collection-name search open nested media without technical search tokens", async ({
  page,
  request,
}) => {
  const root = (
    await (
      await request.post(fixture + "/api/collections", {
        data: { name: "F1", resourceIds: [1] },
      })
    ).json()
  ).id;
  await request.post(fixture + "/api/collections", {
    data: { name: "PodiumCeremony", parentRef: root, resourceIds: [2, 3] },
  });
  await page.goto("/");
  await page
    .getByRole("combobox", { name: "Search your library", exact: true })
    .fill("f1");
  await expect(
    page.getByRole("region", { name: "Matching collections" }),
  ).toBeVisible();
  await page
    .getByRole("region", { name: "Matching collections" })
    .getByRole("button", { name: "F1", exact: true })
    .click();
  await expect(page.locator(".results-line")).toContainText("3 assets");
  await expect(
    page.getByRole("combobox", { name: "Search your library", exact: true }),
  ).toHaveValue("");
  await expect(
    page.getByRole("treeitem", { name: "PodiumCeremony", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("treeitem", { name: "PodiumCeremony", exact: true })
    .click();
  await expect(page.locator(".results-line")).toContainText("2 assets");
  await expect(page.locator("main")).not.toContainText("!collection");
});

test("Deleting the active collection restores unfiltered library navigation", async ({
  page,
  request,
}) => {
  const root = (
    await (
      await request.post(fixture + "/api/collections", {
        data: { name: "Disposable active folder", resourceIds: [1, 2] },
      })
    ).json()
  ).id;
  await page.goto("/");
  await page
    .getByRole("combobox", { name: "Search your library", exact: true })
    .fill("Disposable active folder");
  await page
    .getByRole("region", { name: "Matching collections" })
    .getByRole("button", { name: "Disposable active folder", exact: true })
    .click();
  await expect(page.locator(".results-line")).toContainText("2 assets");
  await page.locator(".aia-sidebar").hover();
  await page.getByRole("button", { name: "Collections", exact: true }).click();
  await page.mouse.move(900, 170);
  const card = page
    .locator(".collection-card")
    .filter({ hasText: "Disposable active folder" });
  await card
    .getByRole("button", { name: "Delete collection", exact: true })
    .click();
  await page
    .getByLabel("Type the collection name to confirm", { exact: true })
    .fill("Disposable active folder");
  await page
    .getByRole("button", { name: "Confirm collection deletion", exact: true })
    .click();
  await expect(card).toHaveCount(0);
  const library = page.waitForRequest(
    (r) => r.url().includes("/api/library?") && r.method() === "GET",
  );
  await page.locator(".aia-sidebar").hover();
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.mouse.move(900, 170);
  expect(new URL((await library).url()).searchParams.has("collectionId")).toBe(
    false,
  );
  await expect(page.locator(".results-line")).toContainText("1,000 assets");
  expect(
    (
      await (await request.get(fixture + "/api/collections")).json()
    ).collections.some((c: any) => c.ref === root),
  ).toBe(false);
});

test("Directory import preserves nested collection destinations without writing folder tags", async ({
  page,
  request,
}) => {
  const directory = path.resolve(
    ".local/collections-followup/fixture-folders/F1",
  );
  await mkdir(path.join(directory, "PodiumCeremony", "Friday"), {
    recursive: true,
  });
  for (const name of [
    "race.png",
    "PodiumCeremony/podium.png",
    "PodiumCeremony/Friday/friday.png",
  ])
    await copyFile("tests/fixtures/profile.png", path.join(directory, name));
  await writeFile(
    path.join(directory, "notes.txt"),
    "Synthetic unsupported text fixture",
  );
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") writes.push(new URL(r.url()).pathname);
  });
  try {
    await page.goto("/");
    await page
      .getByRole("button", { name: "Import a folder", exact: true })
      .click();
    await page
      .getByLabel("Choose a folder", { exact: true })
      .setInputFiles(directory);
    await expect(
      page.getByLabel("Collection name", { exact: true }),
    ).toHaveValue("F1");
    await expect(
      page.getByText("3 media files selected", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("1 unsupported or invalid files excluded", {
        exact: true,
      }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Import folder", exact: true })
      .click();
    await expect(
      page.getByText(
        "Folder import completed. No tags were added from folder names.",
        { exact: true },
      ),
    ).toBeVisible();
    const collections = (
      await (await request.get(fixture + "/api/collections")).json()
    ).collections;
    const root = collections.find((c: any) => c.name === "F1"),
      podium = collections.find((c: any) => c.name === "PodiumCeremony"),
      friday = collections.find((c: any) => c.name === "Friday");
    expect(root.parentRef).toBeNull();
    expect(podium.parentRef).toBe(root.ref);
    expect(friday.parentRef).toBe(podium.ref);
    const files = (
      await (
        await request.get(fixture + "/api/library?collectionId=" + root.ref)
      ).json()
    ).items.map((a: any) => a.filename);
    for (const name of ["race.png", "podium.png", "friday.png"])
      expect(files).toContain(name);
    expect(writes.some((p) => /tags|metadata/.test(p))).toBe(false);
    await expect(
      page.getByRole("button", { name: "Import another folder", exact: true }),
    ).toBeVisible();
  } finally {
    const cleanup = path.resolve(".local/collections-followup/fixture-folders");
    expect(path.dirname(directory)).toBe(cleanup);
    await rm(cleanup, { recursive: true, force: true });
  }
});

test("Marketing publishes directly while Externo has upload-only UI and no sender navigation", async ({
  page,
  request,
}) => {
  await request.post(fixture + "/__qa/config", { data: { role: "marketer" } });
  await page.goto("/");
  await page
    .getByRole("banner")
    .getByRole("button", { name: "Upload media", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText(
    "Completed uploads are added directly to the library.",
  );
  await page
    .getByRole("dialog")
    .locator('input[type="file"]')
    .setInputFiles({
      name: "marketing-direct.png",
      mimeType: "image/png",
      buffer: Buffer.from("synthetic"),
    });
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Upload to library", exact: true })
    .click();
  await expect(
    page.getByText("Media added to the library", { exact: true }),
  ).toBeVisible();
  await request.post(fixture + "/__qa/config", { data: { role: "reviewer" } });
  await page.goto("/transfer");
  await expect(
    page.getByRole("heading", {
      name: "Submit media for approval",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Transfers", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Library", exact: true }),
  ).toHaveCount(0);
  expect(
    (
      await request.post(fixture + "/api/transfers", {
        data: { title: "Blocked", files: [] },
      })
    ).status(),
  ).toBe(403);
  expect((await request.get(fixture + "/api/library")).status()).toBe(403);
});

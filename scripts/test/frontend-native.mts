// Run in an isolated NAS image with native credentials provided by the approved private env file.
// Uses an in-memory registry, no listener, an empty test registry, and only a newly created test collection.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { createApp } from "../../services/transfer-api/src/app.ts";
import { ResourceSpace } from "../../services/transfer-api/src/adapters.ts";
if (
  process.platform !== "linux" ||
  !process.argv.includes("--approved-native-frontend-test")
)
  throw new Error("Isolated approved native test required");
const identity: { user: string; key: string } = process.argv.includes(
  "--identity-stdin",
)
  ? JSON.parse(readFileSync(0, "utf8"))
  : { user: process.env.AIA_RS_USER!, key: process.env.AIA_RS_KEY! };
if (!identity.user || !identity.key)
  throw new Error("Private native identity is required");
const source = new ResourceSpace(process.env.AIA_RS_URL!),
  password = randomBytes(32).toString("base64url"),
  origin = "http://localhost:3101";
const instance = await createApp(
  {
    dataDir: ":memory:",
    masterKey: randomBytes(32).toString("base64"),
    mediaOrigin: "http://localhost:3100",
    transferOrigin: origin,
    secureCookies: false,
    rsUrl: process.env.AIA_RS_URL!,
    gokapiUrl: process.env.AIA_GOKAPI_URL!,
    gokapiKey: process.env.AIA_GOKAPI_KEY!,
    bootstrapPassword: password,
    rsIdentity: identity,
    requireAdminMfa: false,
  },
  { rs: source },
);
let created: number | undefined,
  nested: number | undefined,
  uploadedFixture: number | undefined,
  session = "";
const send = (method: "GET" | "POST", url: string, payload?: unknown) =>
  instance.app.inject({
    method,
    url,
    payload: payload as any,
    headers: { origin, cookie: session },
  });
const report: Record<string, unknown> = {
  at: new Date().toISOString(),
  scope:
    "New BFF in-memory registry and real native ResourceSpace; no deployed registry or original-media writes",
};
try {
  const login = await send("POST", "/api/auth/login", {
    username: "admin",
    password,
  });
  assert.equal(login.statusCode, 200);
  session = login.cookies.map((c) => c.name + "=" + c.value).join("; ");
  const library = await send("GET", "/api/library");
  assert.equal(library.statusCode, 200);
  const asset = library.json().items[0];
  assert.ok(asset?.id);
  report.previewDimensionsProjected = !!(
    asset.previewWidth && asset.previewHeight
  );
  for (const size of ["thm", "scr"]) {
    const preview = await send(
      "GET",
      `/api/library/${asset.id}/preview?size=${size}`,
    );
    assert.equal(preview.statusCode, 200);
    assert.ok(preview.rawPayload.length > 0);
    report[size + "PreviewBytes"] = preview.rawPayload.length;
  }
  assert.equal(
    (await send("GET", `/api/library/${asset.id}/preview?size=original`))
      .statusCode,
    400,
  );
  const previewInventory = [];
  for (const item of library.json().items) {
    const sizes = await source.call<{ size_code: string; extension: string }[]>(
      identity,
      "get_resource_all_image_sizes",
      { resource: String(item.id) },
    );
    const rendition = ["scr", "pre", "thm", "col"]
      .map((code) => sizes.find((size) => size.size_code === code))
      .find(Boolean);
    assert.ok(rendition);
    const preview = await send("GET", `/api/library/${item.id}/preview`);
    assert.equal(preview.statusCode, 200);
    const galleryPreview = await send(
      "GET",
      `/api/library/${item.id}/preview?size=scr`,
    );
    assert.equal(galleryPreview.statusCode, 200);
    assert.deepEqual(galleryPreview.rawPayload, preview.rawPayload);
    const nativeUrl = await source.call<string>(identity, "get_resource_path", {
      ref: String(item.id),
      size: rendition.size_code,
      generate: "0",
      extension: rendition.extension,
      write_metadata: "0",
    });
    const expected = Buffer.from(await (await fetch(nativeUrl)).arrayBuffer());
    assert.deepEqual(preview.rawPayload, expected);
    previewInventory.push({
      id: item.id,
      rendition: rendition.size_code,
      bytes: preview.rawPayload.length,
      galleryMatchesDetailPreview: true,
    });
  }
  report.previewInventory = previewInventory;
  const name = "[AIA UI QA] " + randomBytes(8).toString("hex");
  const create = await send("POST", "/api/collections", {
    name,
    resourceIds: [asset.id],
  });
  assert.equal(create.statusCode, 200);
  created = Number(create.json().id);
  assert.ok(Number.isSafeInteger(created) && created > 0);
  assert.deepEqual(create.json().failed, []);
  assert.equal(
    (
      await send("POST", `/api/collections/${created}`, {
        name: name + " renamed",
      })
    ).statusCode,
    200,
  );
  const renamed = (await send("GET", "/api/collections"))
    .json()
    .collections.find((c: any) => Number(c.ref) === created);
  assert.equal(renamed?.name, name + " renamed");
  const detailMembership = (
    await send("GET", "/api/library/" + asset.id)
  ).json();
  assert.equal(detailMembership.collectionsAvailable, true);
  assert.ok(
    detailMembership.collections.some(
      (c: any) => c.ref === created && c.name === name + " renamed",
    ),
  );
  report.visibleCollectionMembershipProjected = true;
  const remove = await send("POST", `/api/collections/${created}/members`, {
    action: "remove",
    resourceIds: [asset.id],
  });
  assert.deepEqual(remove.json(), { updated: [asset.id], failed: [] });
  assert.equal(
    (await send("GET", `/api/library?search=!collection${created}`)).json()
      .total,
    0,
  );
  const add = await send("POST", `/api/collections/${created}/members`, {
    action: "add",
    resourceIds: [asset.id],
  });
  assert.deepEqual(add.json(), { updated: [asset.id], failed: [] });
  assert.ok(
    (await send("GET", `/api/library?search=!collection${created}`))
      .json()
      .items.some((a: any) => a.id === asset.id),
  );
  assert.equal(
    (
      await send("POST", `/api/collections/${created}`, {
        name: "[AIA Transfer] reserved",
      })
    ).statusCode,
    400,
  );
  report.nativeCreateRenameAddRemove = true;
  report.originalDetailStillAccessible =
    (await send("GET", "/api/library/" + asset.id)).statusCode === 200;
  assert.equal(report.originalDetailStillAccessible, true);
  const keywordsBefore = (await source.detail(identity, asset.id)).fields.find(
    (f) => f.name === "keywords",
  )?.value;
  const child = await send("POST", "/api/collections", {
    name: name + " PodiumCeremony",
    parentRef: created,
    resourceIds: [asset.id],
  });
  assert.equal(child.statusCode, 200, child.body);
  nested = Number(child.json().id);
  const nestedSearch = await send(
    "GET",
    `/api/library?collectionId=${created}`,
  );
  assert.equal(nestedSearch.statusCode, 200, nestedSearch.body);
  assert.equal(
    nestedSearch.json().items.filter((a: any) => a.id === asset.id).length,
    1,
  );
  const discovery = await send(
    "GET",
    "/api/library?search=" + encodeURIComponent(name.split(" ").at(-1)!),
  );
  assert.equal(discovery.statusCode, 200, discovery.body);
  assert.ok(
    discovery.json().matchingCollections.some((c: any) => c.ref === created),
  );
  assert.equal(
    (
      await send("POST", `/api/collections/${created}`, {
        name: name + " renamed",
        parentRef: nested,
      })
    ).statusCode,
    400,
  );
  assert.equal(
    (await source.detail(identity, asset.id)).fields.find(
      (f) => f.name === "keywords",
    )?.value,
    keywordsBefore,
  );
  report.nativeNestedCollectionDiscoveryAndSearch = true;
  report.collectionNamesDidNotChangeResourceTags = true;
  const deletedCollection = await send(
    "POST",
    `/api/collections/${created}/delete`,
    {
      name: name + " renamed",
    },
  );
  assert.equal(deletedCollection.statusCode, 200, deletedCollection.body);
  const collectionsAfter = await send("GET", "/api/collections");
  assert.ok(
    !collectionsAfter
      .json()
      .collections.some((c: any) => Number(c.ref) === created),
  );
  assert.equal((await send("GET", "/api/library/" + asset.id)).statusCode, 200);
  const remainingChild = (await send("GET", "/api/collections"))
    .json()
    .collections.find((c: any) => c.ref === nested);
  assert.equal(remainingChild.parentRef, null);
  const childDelete = await send("POST", `/api/collections/${nested}/delete`, {
    name: name + " PodiumCeremony",
  });
  assert.equal(childDelete.statusCode, 200, childDelete.body);
  nested = undefined;
  report.nativeCollectionDeletionPreservesMedia = true;
  report.testCollectionRemoved = true;
  created = undefined;
  const owner = instance.store.get<{ id: string }>(
    "SELECT id FROM users WHERE username='admin'",
  )!.id;
  uploadedFixture = await source.upload(
    identity,
    "qa_install_ingress_" + randomBytes(8).toString("hex") + ".png",
    new Blob(
      [
        readFileSync(
          new URL("../../tests/fixtures/profile.png", import.meta.url),
        ),
      ],
      { type: "image/png" },
    ),
    1,
    -1,
    (id) => {
      instance.store.run(
        "INSERT INTO media_uploads(resource_id,uploader) VALUES(?,?)",
        id,
        owner,
      );
    },
  );
  instance.store.run(
    "UPDATE media_uploads SET ready=1 WHERE resource_id=?",
    uploadedFixture,
  );
  assert.equal(
    (await source.detail(identity, uploadedFixture)).asset.state,
    -1,
  );
  const lifecycleFolder = await send("POST", "/api/collections", {
    name: name + " state checks",
    resourceIds: [uploadedFixture],
  });
  assert.equal(lifecycleFolder.statusCode, 200, lifecycleFolder.body);
  created = Number(lifecycleFolder.json().id);
  assert.equal(
    (await send("GET", `/api/library?collectionId=${created}`)).json().total,
    0,
  );
  assert.ok(
    (await send("GET", `/api/library?collectionId=${created}&state=-1`))
      .json()
      .items.some((a: any) => a.id === uploadedFixture),
  );
  instance.store.run("UPDATE users SET role='reviewer' WHERE id=?", owner);
  assert.equal(
    (await send("POST", `/api/library/${uploadedFixture}/state`, { state: 0 }))
      .statusCode,
    403,
  );
  instance.store.run("UPDATE users SET role='admin' WHERE id=?", owner);
  const approve = await send("POST", `/api/library/${uploadedFixture}/state`, {
    state: 0,
  });
  assert.equal(approve.statusCode, 200, approve.body);
  assert.ok(
    (await send("GET", `/api/library?collectionId=${created}`))
      .json()
      .items.some((a: any) => a.id === uploadedFixture),
  );
  assert.equal(
    (await send("GET", `/api/library?collectionId=${created}&state=-1`)).json()
      .total,
    0,
  );
  report.nativeCollectionWorkflowStateIsolationAndCacheInvalidation = true;
  assert.equal(
    (
      await send("POST", `/api/collections/${created}/delete`, {
        name: name + " state checks",
      })
    ).statusCode,
    200,
  );
  created = undefined;
  const archive = await send("POST", `/api/library/${uploadedFixture}/state`, {
    state: 2,
  });
  assert.equal(archive.statusCode, 200, archive.body);
  const deleted = await send("POST", `/api/library/${uploadedFixture}/delete`, {
    resourceId: uploadedFixture,
  });
  assert.equal(deleted.statusCode, 200, deleted.body);
  await assert.rejects(() =>
    source.call(identity, "get_resource_data", {
      resource: String(uploadedFixture),
    }),
  );
  report.nativePendingApprovalArchivePermanentDelete = true;
  uploadedFixture = undefined;
  report.passed = true;
} finally {
  if (nested)
    await source.call(identity, "delete_collection", { ref: String(nested) });
  if (uploadedFixture) {
    const row = await source.call<{ archive: number }>(
      identity,
      "get_resource_data",
      { resource: String(uploadedFixture) },
    );
    if (Number(row.archive) !== 2)
      await source.call(identity, "put_resource_data", {
        resource: String(uploadedFixture),
        data: JSON.stringify({ archive: 2 }),
      });
    await source.call(identity, "aia_media_delete_archived", {
      resource: String(uploadedFixture),
    });
  }
  if (created) {
    await source.call(identity, "delete_collection", { ref: String(created) });
    const remaining = await source.call<{ ref: number }[]>(
      identity,
      "get_user_collections",
    );
    assert.ok(
      !remaining.some((c) => Number(c.ref) === created),
      "New test collection cleanup failed",
    );
    report.testCollectionRemoved = true;
  }
  await instance.app.close();
}
console.log(JSON.stringify(report));

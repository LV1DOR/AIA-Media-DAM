import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createApp } from "../services/transfer-api/src/app.js";
import {
  ResourceSpace,
  UpstreamError,
} from "../services/transfer-api/src/adapters.js";
import {
  collectionPath,
  descendants,
  matchesCollection,
  relativeFolderPath,
  type Collection,
} from "../packages/contracts/src/index.js";
import {
  canBrowseLibrary,
  canSendTransfers,
  uploadState,
  externalRouteAllowed,
} from "../services/transfer-api/src/capabilities.js";

const origin = "https://media.test",
  password = "Synthetic-folder-password1!";
async function fixture(
  options: { createStarted?: () => void; waitForCreate?: Promise<void> } = {},
) {
  const native = new Map<
      number,
      { name: string; writable: boolean; members: Set<number> }
    >([
      [1, { name: "F1", writable: true, members: new Set([101]) }],
      [
        2,
        {
          name: "PodiumCeremony",
          writable: true,
          members: new Set([102, 103]),
        },
      ],
      [3, { name: "Read only", writable: false, members: new Set() }],
    ]),
    calls: { fn: string; args: any; identity: unknown }[] = [],
    searches: string[] = [];
  let sequence = 3;
  const rs = {
    call: async (_identity: unknown, fn: string, args: any = {}) => {
      calls.push({ fn, args, identity: _identity });
      if (fn === "aia_media_collections")
        return [...native].map(([ref, c]) => ({
          ref,
          name: c.name,
          writable: c.writable,
        }));
      if (fn === "create_collection") {
        options.createStarted?.();
        await options.waitForCreate;
        const ref = ++sequence;
        native.set(ref, {
          name: args.name,
          writable: true,
          members: new Set(),
        });
        return ref;
      }
      if (fn === "save_collection") {
        const c = native.get(Number(args.ref))!;
        if (!c.writable) return false;
        c.name = JSON.parse(args.coldata).name;
        return true;
      }
      if (fn === "aia_media_collection_resources")
        return [...native.get(Number(args.collection))!.members];
      if (fn === "aia_media_share_for_review") return { shared: true };
      if (fn === "aia_media_delete_collection") {
        const c = native.get(Number(args.collection));
        if (!c?.writable) throw new UpstreamError(403);
        native.delete(Number(args.collection));
        return { deleted: true };
      }
      throw Error("Unexpected native operation " + fn);
    },
    detail: async (_identity: unknown, id: number) => ({
      asset: { id, state: 0, access: 0 },
      fields: [],
    }),
    search: async (_identity: unknown, search: string, page: number) => {
      searches.push(search);
      return { items: [], total: 0, page };
    },
  } as unknown as ResourceSpace;
  const f = await createApp(
    {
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
      rsIdentity: { user: "synthetic", key: "synthetic" },
    },
    { rs },
  );
  const login = await f.app.inject({
      method: "POST",
      url: "/api/auth/login",
      headers: { origin },
      payload: { username: "admin", password },
    }),
    cookie = login.cookies
      .filter((c) => c.name === "aia_staff")
      .map((c) => c.name + "=" + c.value)
      .join("; ");
  const user = f.store.get<{ id: string }>(
    "SELECT id FROM users WHERE username='admin'",
  )!;
  const send = (url: string, payload?: any) =>
    f.app.inject({
      method: payload === undefined ? "GET" : "POST",
      url,
      headers: { origin, cookie },
      payload,
    });
  return { ...f, native, calls, searches, user, send };
}

test("Collection paths, discovery and descendants keep names separate from resource tags", () => {
  const collections: Collection[] = [
    { ref: 1, name: "F1", parentRef: null },
    { ref: 2, name: "PodiumCeremony", parentRef: 1 },
    { ref: 3, name: "Friday", parentRef: 2 },
  ];
  assert.deepEqual(
    collectionPath(collections, 3).map((c) => c.name),
    ["F1", "PodiumCeremony", "Friday"],
  );
  assert.deepEqual(descendants(collections, 1), [1, 2, 3]);
  assert.equal(
    matchesCollection(collections, collections[2], "f1 podium"),
    true,
  );
  assert.equal(
    matchesCollection(collections, collections[0], 'f1 "year:2026"'),
    true,
  );
  assert.equal(
    matchesCollection(collections, collections[2], "!collection1"),
    false,
  );
  assert.deepEqual(relativeFolderPath("F1/PodiumCeremony/image.jpg"), [
    "F1",
    "PodiumCeremony",
    "image.jpg",
  ]);
  for (const path of [
    "C:\\F1\\image.jpg",
    "/F1/image.jpg",
    "F1/../image.jpg",
    "F1//image.jpg",
  ])
    assert.throws(() => relativeFolderPath(path));
});

test("Nested collections persist in app metadata; search finds names without rewriting tags", async () => {
  const f = await fixture();
  try {
    const made = await f.send("/api/collections", {
      name: "Race 1",
      parentRef: 1,
    });
    assert.equal(made.statusCode, 200, made.body);
    const ref = made.json().id;
    const rows = (await f.send("/api/collections")).json().collections;
    assert.equal(rows.find((c: any) => c.ref === ref).parentRef, 1);
    assert.equal(
      f.store.get<{ parent_ref: number }>(
        "SELECT parent_ref FROM collection_folders WHERE ref=?",
        ref,
      )!.parent_ref,
      1,
    );
    const search = await f.send("/api/library?search=f1");
    assert.equal(search.statusCode, 200, search.body);
    assert.ok(
      search.json().matchingCollections.some((c: any) => c.name === "F1"),
    );
    assert.equal(
      f.calls.some((c) =>
        ["update_field", "add_node", "add_resource_nodes"].includes(c.fn),
      ),
      false,
    );
  } finally {
    await f.app.close();
  }
});

test("Opening a parent searches the complete descendant resource set with native permissions", async () => {
  const f = await fixture();
  try {
    f.store.run("INSERT INTO collection_folders(ref,parent_ref) VALUES(2,1)");
    const response = await f.send(
      "/api/library?collectionId=1&search=%22year:2026%22",
    );
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(f.searches[0], '!list101:102:103 "year:2026"');
    assert.deepEqual(
      f.calls
        .filter((c) => c.fn === "aia_media_collection_resources")
        .map((c) => c.args),
      [
        { collection: "1", state: "0" },
        { collection: "2", state: "0" },
      ],
    );
    assert.equal(
      (await f.send("/api/library?collectionId=999")).statusCode,
      404,
    );
  } finally {
    await f.app.close();
  }
});

test("Reparenting rejects cycles, duplicates, unreadable and read-only parents before native writes", async () => {
  const f = await fixture();
  try {
    f.store.run("INSERT INTO collection_folders(ref,parent_ref) VALUES(2,1)");
    for (const parentRef of [1, 2])
      assert.equal(
        (await f.send("/api/collections/1", { name: "F1", parentRef }))
          .statusCode,
        400,
      );
    assert.equal(
      (await f.send("/api/collections", { name: "Blocked", parentRef: 3 }))
        .statusCode,
      403,
    );
    assert.equal(
      (await f.send("/api/collections", { name: "Blocked", parentRef: 999 }))
        .statusCode,
      404,
    );
    assert.equal(
      (await f.send("/api/collections", { name: "f1" })).statusCode,
      409,
    );
    assert.equal(
      f.calls.some((c) =>
        ["create_collection", "save_collection"].includes(c.fn),
      ),
      false,
    );
  } finally {
    await f.app.close();
  }
});

test("Deleting a parent retains child collections, original memberships and resources", async () => {
  const f = await fixture();
  try {
    f.store.run("INSERT INTO collection_folders(ref,parent_ref) VALUES(2,1)");
    assert.equal(
      (await f.send("/api/collections/1/delete", { name: "F1" })).statusCode,
      200,
    );
    assert.deepEqual([...f.native.get(2)!.members], [102, 103]);
    assert.equal(
      (await f.send("/api/collections"))
        .json()
        .collections.find((c: any) => c.ref === 2).parentRef,
      null,
    );
    assert.equal(
      f.calls.some((c) => c.fn === "delete_resource"),
      false,
    );
  } finally {
    await f.app.close();
  }
});

test("Externo cannot browse, edit, send, inspect other staff or assign preexisting assets", async () => {
  const f = await fixture();
  try {
    f.store.run(
      "INSERT INTO users(id,username,name,role,password_hash,rs_credentials) SELECT 'review-admin','review-admin','Review administrator','admin',password_hash,rs_credentials FROM users WHERE id=?",
      f.user.id,
    );
    f.store.run("UPDATE users SET role='reviewer' WHERE id=?", f.user.id);
    for (const [path, payload] of [
      ["/api/library", undefined],
      ["/api/library/101", undefined],
      ["/api/library/101/preview", undefined],
      ["/api/library/101/download", undefined],
      ["/api/library/101/video", undefined],
      ["/api/library/101/tags", undefined],
      ["/api/library/selection", undefined],
      ["/api/library/101/state", { state: 0 }],
      ["/api/library/101/metadata", { fields: [] }],
      ["/api/transfers", undefined],
      ["/api/transfers", { source: "library", resourceIds: [101] }],
      ["/api/transfers/any/chunk", {}],
      ["/api/collections/1", { name: "Rename" }],
      ["/api/collections/1/members", { action: "add", resourceIds: [101] }],
      ["/api/admin/users", undefined],
    ] as const)
      assert.equal((await f.send(path, payload)).statusCode, 403, path);
    assert.equal(
      (
        await f.send("/api/collections", {
          name: "Destination",
          resourceIds: [101],
        })
      ).statusCode,
      403,
    );
    assert.equal(
      (
        await f.send("/api/collections", {
          name: "Upload destination",
          parentRef: 1,
        })
      ).statusCode,
      200,
    );
    assert.equal((await f.send("/api/auth/me")).statusCode, 200);
    assert.notEqual(
      (await f.send("/api/public/" + "x".repeat(43))).statusCode,
      403,
    );
    assert.equal(
      f.calls.some((c) => c.fn === "aia_media_collection_resources"),
      false,
    );
  } finally {
    await f.app.close();
  }
});

test("Only new Externo import folders are privately shared for administrator review and retries reuse them", async () => {
  const f = await fixture();
  try {
    f.store.run(
      "INSERT INTO users(id,username,name,role,password_hash,rs_credentials) SELECT 'review-admin','review-admin','Review administrator','admin',password_hash,rs_credentials FROM users WHERE id=?",
      f.user.id,
    );
    f.store.run("UPDATE users SET role='reviewer' WHERE id=?", f.user.id);
    const made = await f.send("/api/collections", { name: "External import" });
    assert.equal(made.statusCode, 200, made.body);
    const ref = made.json().id;
    assert.equal(
      f.store.get<{ review_owner: string }>(
        "SELECT review_owner FROM collection_folders WHERE ref=?",
        ref,
      )!.review_owner,
      f.user.id,
    );
    assert.deepEqual(
      f.calls
        .filter((c) => c.fn === "aia_media_share_for_review")
        .map((c) => c.args),
      [{ collection: String(ref), users: "synthetic" }],
    );
    const retry = await f.send("/api/collections", { name: "External import" });
    assert.equal(retry.statusCode, 200, retry.body);
    assert.equal(retry.json().id, ref);
    assert.equal(f.calls.filter((c) => c.fn === "create_collection").length, 1);
    assert.equal(
      (await f.send("/api/collections", { name: "F1" })).statusCode,
      409,
    );
    assert.equal(
      f.calls.some(
        (c) =>
          c.fn === "save_collection" && c.args.coldata.includes('"public"'),
      ),
      false,
    );
  } finally {
    await f.app.close();
  }
});

test("Unavailable review administrators stop an Externo folder before any file upload and remain retryable", async () => {
  const f = await fixture();
  try {
    f.store.run("UPDATE users SET role='reviewer' WHERE id=?", f.user.id);
    assert.equal(
      (await f.send("/api/collections", { name: "Retry review folder" }))
        .statusCode,
      503,
    );
    f.store.run(
      "INSERT INTO users(id,username,name,role,password_hash,rs_credentials) SELECT 'review-admin','review-admin','Review administrator','admin',password_hash,rs_credentials FROM users WHERE id=?",
      f.user.id,
    );
    const retry = await f.send("/api/collections", {
      name: "Retry review folder",
    });
    assert.equal(retry.statusCode, 200, retry.body);
    assert.equal(f.calls.filter((c) => c.fn === "create_collection").length, 1);
    assert.equal(
      f.calls.some((c) => c.fn === "upload_multipart"),
      false,
    );
  } finally {
    await f.app.close();
  }
});

test("Administrator native deletion fallback is limited to accessible new review folders", async () => {
  const f = await fixture();
  try {
    f.store.run(
      "UPDATE users SET rs_credentials=? WHERE id=?",
      f.box.seal({ user: "personal", key: "personal" }),
      f.user.id,
    );
    await f.send("/api/collections/1/delete", { name: "F1" });
    assert.deepEqual(
      f.calls.find((c) => c.fn === "aia_media_delete_collection")?.identity,
      { user: "personal", key: "personal" },
    );
    f.calls.length = 0;
    f.store.run(
      "INSERT INTO collection_folders(ref,parent_ref,review_owner) VALUES(2,NULL,'external-owner')",
    );
    assert.equal(
      (await f.send("/api/collections/2/delete", { name: "PodiumCeremony" }))
        .statusCode,
      200,
    );
    assert.deepEqual(
      f.calls.find((c) => c.fn === "aia_media_delete_collection")?.identity,
      { user: "synthetic", key: "synthetic" },
    );
    f.calls.length = 0;
    f.store.run(
      "INSERT INTO collection_folders(ref,parent_ref,review_owner) VALUES(999,NULL,'external-owner')",
    );
    assert.equal(
      (await f.send("/api/collections/999/delete", { name: "Hidden" }))
        .statusCode,
      404,
    );
    assert.equal(
      f.calls.some((c) => c.fn === "aia_media_delete_collection"),
      false,
    );
  } finally {
    await f.app.close();
  }
});

test("New review folders include the existing private service identity for maintenance", async () => {
  const f = await fixture();
  try {
    f.store.run(
      "INSERT INTO users(id,username,name,role,password_hash,rs_credentials) SELECT 'review-admin','review-admin','Review administrator','admin',password_hash,? FROM users WHERE id=?",
      f.box.seal({ user: "personal-admin", key: "personal" }),
      f.user.id,
    );
    f.store.run("UPDATE users SET role='reviewer' WHERE id=?", f.user.id);
    const made = await f.send("/api/collections", {
      name: "Private maintenance",
    });
    assert.equal(made.statusCode, 200, made.body);
    assert.equal(
      f.calls.find((c) => c.fn === "aia_media_share_for_review")?.args.users,
      "personal-admin,synthetic",
    );
  } finally {
    await f.app.close();
  }
});

test("An aborted collection request blocks account removal until native work finishes, then permits retry", async () => {
  let start!: () => void, finish!: () => void;
  const started = new Promise<void>((r) => (start = r)),
    blocked = new Promise<void>((r) => (finish = r));
  const f = await fixture({ createStarted: start, waitForCreate: blocked });
  const target = randomBytes(32).toString("base64url");
  let pending: Promise<unknown> | undefined;
  try {
    f.store.run(
      "INSERT INTO users(id,username,name,role,password_hash,rs_credentials) SELECT ?,'aborted-external','Aborted external','reviewer',password_hash,rs_credentials FROM users WHERE id=?",
      target,
      f.user.id,
    );
    const login = await f.app.inject({
      method: "POST",
      url: "/api/auth/login",
      headers: { origin },
      payload: { username: "aborted-external", password },
    });
    const cookie = login.cookies
      .filter((c) => c.name === "aia_staff")
      .map((c) => c.name + "=" + c.value)
      .join("; ");
    const address = await f.app.listen({ host: "127.0.0.1", port: 0 });
    const abort = new AbortController();
    pending = fetch(address + "/api/collections", {
      method: "POST",
      headers: { origin, cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Aborted import" }),
      signal: abort.signal,
    }).catch(() => undefined);
    await started;
    abort.abort();
    await pending;
    assert.equal(
      (
        await f.send("/api/admin/users/" + target + "/delete", {
          username: "aborted-external",
        })
      ).statusCode,
      409,
    );
    finish();
    let removed = await f.send("/api/admin/users/" + target + "/delete", {
      username: "aborted-external",
    });
    for (let retry = 0; removed.statusCode === 409 && retry < 100; retry++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
      removed = await f.send("/api/admin/users/" + target + "/delete", {
        username: "aborted-external",
      });
    }
    assert.equal(removed.statusCode, 200, removed.body);
    assert.equal(f.store.user(target), undefined);
  } finally {
    finish();
    await pending;
    await f.app.close();
  }
});

test("Role capabilities keep Marketing direct uploads and Externo approval independent of client flags", () => {
  assert.equal(canBrowseLibrary("reviewer"), false);
  assert.equal(canSendTransfers("reviewer"), false);
  assert.equal(uploadState("reviewer"), -1);
  for (const role of ["admin", "marketer"]) {
    assert.equal(canBrowseLibrary(role), true);
    assert.equal(canSendTransfers(role), true);
    assert.equal(uploadState(role), 0);
  }
  assert.equal(canBrowseLibrary("unexpected"), false);
  assert.equal(uploadState("unexpected"), -1);
  assert.equal(
    externalRouteAllowed("GET", "/api/public/link/files/file"),
    true,
  );
  assert.equal(
    externalRouteAllowed("POST", "/api/transfers/link/activate"),
    false,
  );
});

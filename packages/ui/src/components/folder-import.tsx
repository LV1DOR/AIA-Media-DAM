"use client";
import { useEffect, useRef, useState } from "react";
import { FolderOpen, Pause, Play, UploadCloud } from "lucide-react";
import {
  collectionPath,
  relativeFolderPath,
  type Collection,
} from "@aia/contracts";
import { api, post } from "../lib/api";
import { useI18n } from "./locale-provider";

type Entry = { file: File; parts: string[]; key: string };
const supported = /\.(jpe?g|png|webp|tiff?|dng|cr2|nef|arw|mp4|mov|m4v|webm)$/i;
export function FolderImport({
  currentCollection = null,
  approvalRequired = false,
  onDone,
  onBusyChange,
}: {
  currentCollection?: number | null;
  approvalRequired?: boolean;
  onDone: () => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const { tr, errorText } = useI18n();
  const [collections, setCollections] = useState<Collection[]>([]),
    [entries, setEntries] = useState<Entry[]>([]),
    [excluded, setExcluded] = useState<string[]>([]),
    [mode, setMode] = useState<"new" | "existing">(
      currentCollection ? "existing" : "new",
    ),
    [parent, setParent] = useState(
      currentCollection ? String(currentCollection) : "",
    ),
    [target, setTarget] = useState(
      currentCollection ? String(currentCollection) : "",
    ),
    [name, setName] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [done, setDone] = useState<Set<string>>(new Set()),
    [warnings, setWarnings] = useState<string[]>([]),
    [current, setCurrent] = useState(""),
    [progress, setProgress] = useState(0);
  const pause = useRef(false),
    running = useRef(false),
    rootRef = useRef<number | null>(null),
    destinations = useRef(new Map<string, number>());
  useEffect(() => {
    onBusyChange?.(busy);
    return () => onBusyChange?.(false);
  }, [busy, onBusyChange]);
  useEffect(() => {
    let active = true;
    api("/collections")
      .then((data) => {
        if (active) setCollections(data.collections);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
      pause.current = true;
    };
  }, []);
  function choose(files: FileList | null) {
    if (!files || busy) return;
    try {
      const accepted: Entry[] = [],
        skipped: string[] = [];
      for (const file of Array.from(files)) {
        const parts = relativeFolderPath(file.webkitRelativePath || file.name);
        if (
          !supported.test(file.name) ||
          file.size < 1 ||
          file.size > 20 * 1024 ** 3
        ) {
          skipped.push(parts.join("/"));
          continue;
        }
        accepted.push({
          file,
          parts,
          key: parts.join("/") + ":" + file.size + ":" + file.lastModified,
        });
      }
      accepted.sort((a, b) =>
        a.parts
          .join("/")
          .localeCompare(b.parts.join("/"), undefined, { numeric: true }),
      );
      setEntries(accepted);
      setExcluded(skipped);
      setName(accepted[0]?.parts.length > 1 ? accepted[0].parts[0] : "");
      setDone(new Set());
      setWarnings([]);
      rootRef.current = null;
      destinations.current.clear();
      setError("");
      setProgress(0);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function createFolder(
    folderName: string,
    parentRef: number | null,
    known: Collection[],
  ) {
    const existing = known.find(
      (c) =>
        c.parentRef === parentRef &&
        c.name.normalize("NFKC").toLowerCase() ===
          folderName.normalize("NFKC").toLowerCase(),
    );
    if (existing) {
      if (existing.writable !== true)
        throw Error("This collection is read-only");
      return existing.ref;
    }
    const made = await post("/collections", {
      name: folderName,
      parentRef,
      resourceIds: [],
    });
    const ref = Number(made.id);
    known.push({ ref, name: folderName, parentRef, writable: true });
    setCollections([...known]);
    return ref;
  }
  async function run() {
    if (running.current || !entries.length) return;
    running.current = true;
    pause.current = false;
    setBusy(true);
    setError("");
    try {
      const known = [...collections];
      if (!rootRef.current) {
        if (mode === "new") {
          if (!name.trim()) throw Error("Choose a collection name");
          if (
            known.some(
              (c) =>
                c.parentRef === (parent ? Number(parent) : null) &&
                c.name.normalize("NFKC").toLowerCase() ===
                  name.trim().normalize("NFKC").toLowerCase(),
            )
          )
            throw Error(
              "A collection with this name already exists here. Choose the existing collection or another name",
            );
          rootRef.current = await createFolder(
            name.trim(),
            parent ? Number(parent) : null,
            known,
          );
        } else {
          rootRef.current = Number(target);
          if (
            !known.some((c) => c.ref === rootRef.current && c.writable === true)
          )
            throw Error("Choose a writable destination collection");
        }
        destinations.current.set("", rootRef.current);
      }
      for (const entry of entries) {
        if (done.has(entry.key)) continue;
        if (pause.current) break;
        const folders = entry.parts.slice(entry.parts.length > 1 ? 1 : 0, -1);
        let id = rootRef.current;
        let path = "";
        for (const folder of folders) {
          path += (path ? "/" : "") + folder;
          if (!destinations.current.has(path))
            destinations.current.set(
              path,
              await createFolder(folder, id, known),
            );
          id = destinations.current.get(path)!;
        }
        setCurrent(entry.parts.join("/"));
        setProgress(0);
        const result = await new Promise<any>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open(
            "POST",
            "/api/library/upload?" +
              new URLSearchParams({
                size: String(entry.file.size),
                collectionId: String(id),
              }),
          );
          xhr.upload.onprogress = (e) => {
            if (e.lengthComputable)
              setProgress(Math.min(99, Math.round((e.loaded / e.total) * 100)));
          };
          xhr.onerror = () =>
            reject(Error("The upload connection ended. Retry this file."));
          xhr.onload = () => {
            let data: any = {};
            try {
              data = JSON.parse(xhr.responseText);
            } catch {}
            if (xhr.status >= 200 && xhr.status < 300) resolve(data);
            else reject(Error(data.error || "Library upload failed"));
          };
          const form = new FormData();
          form.set("file", entry.file, entry.parts[entry.parts.length - 1]);
          xhr.send(form);
        });
        setProgress(100);
        done.add(entry.key);
        setDone(new Set(done));
        if (result.warning)
          setWarnings((old) => [
            ...old,
            entry.file.name + ": " + tr(result.warning),
          ]);
      }
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  const changed = () => {
    if (done.size) return;
    rootRef.current = null;
    destinations.current.clear();
  };
  return (
    <section className="folder-import" aria-label={tr("Import a folder")}>
      <h2>
        <FolderOpen size={20} />
        {tr("Import a folder")}
      </h2>
      <p>
        {tr(
          "Keep your folder hierarchy as collections and subcollections. Folder names are not added as tags.",
        )}
      </p>
      <label className="button secondary folder-picker">
        <FolderOpen size={17} />
        {tr("Choose a folder")}
        <input
          type="file"
          multiple
          {...({ webkitdirectory: "", directory: "" } as Record<
            string,
            string
          >)}
          aria-label={tr("Choose a folder")}
          disabled={busy || done.size > 0}
          onChange={(e) => choose(e.target.files)}
        />
      </label>
      {entries.length > 0 && (
        <>
          <p>{tr("{v0} media files selected", { v0: entries.length })}</p>
          <div className="form-grid">
            <label>
              {tr("Import destination")}
              <select
                aria-label={tr("Import destination")}
                value={mode}
                disabled={busy || done.size > 0}
                onChange={(e) => {
                  setMode(e.target.value as "new" | "existing");
                  changed();
                }}
              >
                <option value="new">
                  {tr("New collection or subcollection")}
                </option>
                <option value="existing">
                  {tr("Current or existing collection")}
                </option>
              </select>
            </label>
            <label>
              {tr(
                mode === "new" ? "Parent collection" : "Destination collection",
              )}
              <select
                aria-label={tr(
                  mode === "new"
                    ? "Parent collection"
                    : "Destination collection",
                )}
                value={mode === "new" ? parent : target}
                disabled={busy || done.size > 0}
                onChange={(e) => {
                  if (mode === "new") setParent(e.target.value);
                  else setTarget(e.target.value);
                  changed();
                }}
              >
                <option value="">
                  {tr(mode === "new" ? "Top level" : "Choose a collection")}
                </option>
                {collections
                  .filter((c) => c.writable === true)
                  .map((c) => (
                    <option key={c.ref} value={c.ref}>
                      {collectionPath(collections, c.ref)
                        .map((n) => n.name)
                        .join(" / ")}
                    </option>
                  ))}
              </select>
            </label>
          </div>
          {mode === "new" && (
            <label>
              {tr("Collection name")}
              <input
                value={name}
                maxLength={100}
                disabled={busy || done.size > 0}
                onChange={(e) => {
                  setName(e.target.value);
                  changed();
                }}
              />
            </label>
          )}
          <p className="helper">
            {tr(
              "The chosen folder becomes the destination. Its subfolders become subcollections; files keep their names.",
            )}
          </p>
          {approvalRequired && (
            <p className="helper">
              {tr(
                "New Externo import folders are shared privately with administrators for review. Existing private collections keep their permissions.",
              )}
            </p>
          )}
          <p className="helper">
            {tr(
              approvalRequired
                ? "Uploads will wait for administrator approval. They are not published directly."
                : "Completed uploads are added directly to the library.",
            )}
          </p>
          <p role="status">
            {tr("{v0} of {v1} files imported", {
              v0: done.size,
              v1: entries.length,
            })}
            {current && (
              <>
                {" "}
                — {current} ({progress}%)
              </>
            )}
          </p>
          {error && (
            <p className="error" role="alert">
              {errorText(error)}
            </p>
          )}
          {warnings.length > 0 && (
            <ul role="alert">
              {warnings.map((warning, i) => (
                <li key={i}>{warning}</li>
              ))}
            </ul>
          )}
          {busy ? (
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                pause.current = true;
              }}
            >
              <Pause size={16} />
              {tr("Pause after this file")}
            </button>
          ) : done.size < entries.length ? (
            <button
              type="button"
              className="button primary"
              onClick={() => void run()}
            >
              {done.size ? <Play size={16} /> : <UploadCloud size={16} />}{" "}
              {tr(done.size ? "Resume folder import" : "Import folder")}
            </button>
          ) : (
            <p className="success">
              {tr(
                "Folder import completed. No tags were added from folder names.",
              )}
            </p>
          )}
        </>
      )}
      {excluded.length > 0 && (
        <details>
          <summary>
            {tr("{v0} unsupported or invalid files excluded", {
              v0: excluded.length,
            })}
          </summary>
          <p>
            {tr(
              "Only supported photos and videos between 1 byte and 20 GiB are imported. Original files on your device are unchanged.",
            )}
          </p>
          <ul>
            {excluded.map((name, i) => (
              <li key={i}>{name}</li>
            ))}
          </ul>
        </details>
      )}
      {!busy && done.size > 0 && (
        <button
          type="button"
          className="text-button"
          onClick={() => {
            setEntries([]);
            setExcluded([]);
            setDone(new Set());
            setWarnings([]);
            setCurrent("");
            setProgress(0);
            setError("");
            rootRef.current = null;
            destinations.current.clear();
          }}
        >
          {tr("Import another folder")}
        </button>
      )}
    </section>
  );
}

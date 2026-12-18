"use client";
import { useState } from "react";
import { ChevronDown, ChevronRight, Folder, FolderOpen } from "lucide-react";
import { collectionPath, type Collection } from "@aia/contracts";
import { useI18n } from "./locale-provider";

export function CollectionTree({
  collections,
  current,
  onOpen,
}: {
  collections: Collection[];
  current: number | null;
  onOpen: (ref: number | null) => void;
}) {
  const { tr } = useI18n();
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});
  const path = new Set(
    current ? collectionPath(collections, current).map((c) => c.ref) : [],
  );
  const children = (
    parent: number | null,
    seen = new Set<number>(),
  ): React.ReactNode =>
    collections
      .filter((c) => (c.parentRef ?? null) === parent && !seen.has(c.ref))
      .sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true }),
      )
      .map((c) => {
        const hasChildren = collections.some(
            (child) => child.parentRef === c.ref,
          ),
          open = expanded[c.ref] ?? path.has(c.ref),
          next = new Set([...seen, c.ref]);
        return (
          <li role="none" key={c.ref}>
            <div
              className={
                "collection-tree-row" + (current === c.ref ? " is-current" : "")
              }
            >
              <button
                type="button"
                className="collection-tree-expand"
                aria-label={tr(open ? "Collapse {v0}" : "Expand {v0}", {
                  v0: c.name,
                })}
                aria-expanded={hasChildren ? open : undefined}
                disabled={!hasChildren}
                onClick={() =>
                  setExpanded((old) => ({ ...old, [c.ref]: !open }))
                }
              >
                {hasChildren ? (
                  open ? (
                    <ChevronDown size={14} />
                  ) : (
                    <ChevronRight size={14} />
                  )
                ) : null}
              </button>
              <button
                type="button"
                role="treeitem"
                data-collection-ref={c.ref}
                aria-selected={current === c.ref}
                aria-expanded={hasChildren ? open : undefined}
                onClick={() => onOpen(c.ref)}
                onKeyDown={(event) => {
                  if (
                    ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)
                  ) {
                    event.preventDefault();
                    const rows = Array.from(
                      event.currentTarget
                        .closest("nav")!
                        .querySelectorAll<HTMLButtonElement>(
                          '[role="treeitem"]',
                        ),
                    );
                    const index = rows.indexOf(event.currentTarget);
                    rows[
                      event.key === "Home"
                        ? 0
                        : event.key === "End"
                          ? rows.length - 1
                          : Math.max(
                              0,
                              Math.min(
                                rows.length - 1,
                                index + (event.key === "ArrowDown" ? 1 : -1),
                              ),
                            )
                    ]?.focus();
                  }
                  if (event.key === "ArrowRight") {
                    event.preventDefault();
                    setExpanded((old) => ({ ...old, [c.ref]: true }));
                  }
                  if (event.key === "ArrowLeft") {
                    event.preventDefault();
                    setExpanded((old) => ({ ...old, [c.ref]: false }));
                  }
                }}
              >
                {open ? <FolderOpen size={16} /> : <Folder size={16} />}
                <span>{c.name}</span>
              </button>
            </div>
            {hasChildren && open && (
              <ul role="group">{children(c.ref, next)}</ul>
            )}
          </li>
        );
      });
  return (
    <nav className="collection-tree" aria-label={tr("Collection folders")}>
      <button
        type="button"
        className="text-button"
        onClick={() => onOpen(null)}
      >
        {tr("All collections")}
      </button>
      <ul role="tree" aria-label={tr("Collection folders")}>
        {children(null)}
      </ul>
    </nav>
  );
}

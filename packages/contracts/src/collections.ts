export type Collection = {
  ref: number;
  name: string;
  parentRef: number | null;
  writable?: boolean;
};
export function collectionPath(
  collections: readonly Collection[],
  ref: number,
) {
  const result: Collection[] = [],
    seen = new Set<number>();
  let node = collections.find((c) => c.ref === ref);
  while (node && !seen.has(node.ref)) {
    seen.add(node.ref);
    result.unshift(node);
    node = node.parentRef
      ? collections.find((c) => c.ref === node!.parentRef)
      : undefined;
  }
  return result;
}
export function descendants(
  collections: readonly Collection[],
  ref: number,
): number[] {
  const found = new Set<number>([ref]);
  for (let changed = true; changed;) {
    changed = false;
    for (const c of collections)
      if (c.parentRef && found.has(c.parentRef) && !found.has(c.ref)) {
        found.add(c.ref);
        changed = true;
      }
  }
  return [...found];
}
export function matchesCollection(
  collections: readonly Collection[],
  collection: Collection,
  search: string,
) {
  const terms =
    search
      .normalize("NFKC")
      .toLocaleLowerCase("pt-PT")
      .match(/"[^"]*"|\S+/g) || [];
  const words = terms
    .filter((t) => !t.includes(":") && !t.startsWith("!"))
    .map((t) => t.replaceAll('"', ""));
  const path = collectionPath(collections, collection.ref)
    .map((c) => c.name)
    .join(" / ")
    .normalize("NFKC")
    .toLocaleLowerCase("pt-PT");
  return words.length > 0 && words.every((word) => path.includes(word));
}
export function relativeFolderPath(value: string) {
  if (
    !value ||
    value.length > 2000 ||
    /^[\\/]|^[A-Za-z]:|[\x00-\x1f]/.test(value)
  )
    throw new Error("Choose a relative folder path");
  const parts = value.replaceAll("\\", "/").split("/");
  if (
    parts.some(
      (p, i) =>
        !p ||
        p === "." ||
        p === ".." ||
        p.length > (i === parts.length - 1 ? 255 : 100),
    ) ||
    parts.length > 32
  )
    throw new Error("Choose a valid folder path");
  return parts;
}

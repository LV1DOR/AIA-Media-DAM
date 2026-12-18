// Keep persisted/native role identifiers stable. "reviewer" is now the
// owner-requested Externo role: upload submissions only, never a sender.
export const canBrowseLibrary = (role: string) =>
  ["admin", "marketer"].includes(role);
export const canSendTransfers = (role: string) =>
  ["admin", "marketer"].includes(role);
export const uploadState = (role: string) =>
  ["admin", "marketer"].includes(role) ? 0 : -1;
export function externalRouteAllowed(method: string, route: string) {
  if (
    route === "/api/health" ||
    route.startsWith("/api/public/") ||
    route.startsWith("/api/auth/")
  )
    return true;
  if (method === "GET" && /^\/api\/staff\/[^/]+\/photo$/.test(route))
    return true; // Handler still checks self.
  if (route === "/api/library/upload" && method === "POST") return true;
  // Names/destinations only; no assets or membership may be read. Creation is
  // limited to empty upload destinations in the collection handler.
  return route === "/api/collections" && ["GET", "POST"].includes(method);
}

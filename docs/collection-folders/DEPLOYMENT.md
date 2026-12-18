# Collection folders and upload roles

Candidate implementation, 18 December 2026. Deployment receipts and native/public acceptance will be recorded here after promotion.

Collections have an expandable folder tree, breadcrumbs and subcollections. Ordinary library search matches collection names and full paths case-insensitively. Opening a collection includes its descendants. Collection names remain separate from resource tags; no technical collection search tokens are generated in the interface. Deleting a parent keeps its media and moves its children up one level.

Choose **Import a folder** and select a local directory in the browser. Choose a new top-level collection, a new subcollection under an existing parent, or a current/existing collection. The selected folder becomes that destination; nested folders become subcollections. Supported photo/video files keep their basenames. Unsupported files are counted and skipped. Browsers do not provide empty directories, so create empty collections manually. Uploads run sequentially, can pause between files and retry remaining files while this panel stays open. No folder-derived tags are added. This uses the existing whole-file upload endpoint and its 20 GiB application limit; Cloudflare's per-request limit still applies if enabled later.

Marketing uploads directly to the approved library. Existing pending submissions are not automatically approved. **Externo** is the displayed name of the existing persisted `reviewer` role: only media submission and personal account/security controls are available. Uploads are forced pending by the server, irrespective of client input. Private library browsing, media edits and transfer sending are blocked at the API boundary, including through `/transfer`. Public receiving links remain available without a staff login and are still governed by expiry/password/permissions. No existing passwords, MFA registrations or remembered devices are reset.

The hierarchy is additive application registry schema 10 (`collection_folders`); native collections still own memberships and ResourceSpace enforces resource permissions. Its native parent field is reserved for featured/public collections, so using it for private folders would alter visibility. The application stores only parent IDs and the owner marker for new Externo review folders. Legacy collections remain at the top level and retain private visibility. New Externo folders are attached privately to active application administrators and the existing server-side review service using native functions. Administrator deletion can use the existing server-side service identity only for these marked, accessible review folders. Legacy collection operations retain the actor's native permission checks. Native keys and URLs remain server-side.

No Caddy, hostname, public address, Docker network, listener or port changes are required. Media remains `/`, Transfer `/transfer`, invitations `/join`, public receiving `/t/<id>`. LAN access is preserved. The plugin update is backed up and PHP-linted without restarting the native engine. The API and both UI containers are rebuilt using checksummed deployment helpers, with a pre-promotion encrypted registry checkpoint and permanent-file/account/session preservation gates.

## Validation and branding references

Local model/API coverage includes hierarchy, descendants, duplicate/cycle/read-only checks, deletion without media loss, private review sharing and retries, narrowly scoped deletion identity, Marketing direct publication and Externo sender/library restrictions. Optimized fixture browser workflows cover the tree, folder import and role UI. Fixtures are distinguished from actual NAS/native and public acceptance evidence.

`corepack pnpm capture:branding` produces 78 full-resolution screenshots, an HTML gallery and ZIP in ignored `.local/branding-reference`, covering 39 desktop/mobile page and dialog states in both languages. These use synthetic content only; invitations and QR values grant no production access. This is a branding reference, not human acceptance. Main branding files are the public logo/circuit images in both apps, shared UI styles and `packages/ui/src/lib/badge-images.ts`; sign-in background photos are managed in administrator Settings.

## Testing

1. Use the existing trusted HTTPS address, choose English or Português beside the theme control and sign in with MFA.
2. In Collections, create `F1`, then `PodiumCeremony` under it. Expand/collapse the tree and open the child. Search `f1` from Library and open the matching collection; descendant media should appear.
3. Import nested photo/video files into new, existing and new child destinations. Verify names, folder tree, counts and unchanged tags. Pause/retry without closing the import panel if needed.
4. Marketing: upload a disposable photo and verify immediate availability. Externo: verify upload-only screen, pending submission and no library/sender access. An administrator should see new Externo folders privately and approve the photo through Pending approval.
5. Create a transfer from an approved disposable file. Open its `/t/` link in a private browser, download and verify bytes; Externo must be able to receive it too. Expiry/revocation remain enforced.
6. Delete the test collections and confirm their media survives. Archive/permanently delete only disposable test media. Existing real media should remain unchanged.

## Rollback

Keep the registry volume and original master key. Do not restore an older registry over current uploads, run `down -v`, delete real media or reset identities. Schema 10 is additive and can remain during rollback.

The previous release is `lan-20261217-3395a6e2`. An old API would restore previous `reviewer` capabilities. Prefer rolling back the UI while retaining new API enforcement; if a full old-API rollback is unavoidable, first disable Externo accounts through the supported administrator workflow and record that operational exception. Restore the prior `AIA_RELEASE` in private `compose.env`, run the existing three-service compose rollout against the previous release, verify health and switch `current` back. Keep private ingress overrides and runtime environment intact. Restore backed-up native and staged `api_bindings.php` only if needed; the additive native binding is backward compatible. PHP-lint the restored binding and verify the source engine remains running. Native collection sharing already performed is retained; no private ResourceSpace SQL writes are part of rollback.

Interrupted requests stay counted until native work has finished; a disconnected browser then releases its request count so supported account removal can be retried. The native collection save wrapper accepts this installed version's successful null return, while still rejecting false.

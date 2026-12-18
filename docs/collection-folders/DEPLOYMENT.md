# Collection folders and upload roles

Deployed and healthy on 18 December 2026: **`lan-20261218-1cb393ea`**, application source **`11751b9`**, SHA-256 **`1cb393ea3a94ff50c5cf3a094d84b596c92a60bd53d69936ecca757ece857737`**. Git documentation/evidence commits follow the immutable application source. All 85 API/model tests, 55 optimized fixture browser workflows, native preflight, actual public workflow acceptance and strict public/LAN HTTPS checks pass. The original five accounts/security records and existing media are preserved; disposable accounts, media, collections and receiving links were removed or revoked.

Collections have an expandable folder tree, breadcrumbs and subcollections. Ordinary library search matches collection names and full paths case-insensitively. Opening a collection includes its descendants. Collection names remain separate from resource tags; no technical collection search tokens are generated in the interface. Deleting a parent keeps its media and moves its children up one level.

Choose **Import a folder** and select a local directory in the browser. Choose a new top-level collection, a new subcollection under an existing parent, or a current/existing collection. The selected folder becomes that destination; nested folders become subcollections. Supported photo/video files keep their basenames. Unsupported files are counted and skipped. Browsers do not provide empty directories, so create empty collections manually. Uploads run sequentially, can pause between files and retry remaining files while this panel stays open. No folder-derived tags are added. This uses the existing whole-file upload endpoint and its 20 GiB application limit; Cloudflare's per-request limit still applies if enabled later.

Marketing uploads directly to the approved library. Existing pending submissions are not automatically approved. **Externo** is the displayed name of the existing persisted `reviewer` role: only media submission and personal account/security controls are available. Uploads are forced pending by the server, irrespective of client input. Private library browsing, media edits and transfer sending are blocked at the API boundary, including through `/transfer`. Public receiving links remain available without a staff login and are still governed by expiry/password/permissions. No existing passwords, MFA registrations or remembered devices are reset.

The hierarchy is additive application registry schema 10 (`collection_folders`); native collections still own memberships and ResourceSpace enforces resource permissions. Its native parent field is reserved for featured/public collections, so using it for private folders would alter visibility. The application stores only parent IDs and the owner marker for new Externo review folders. Legacy collections remain at the top level and retain private visibility. New Externo folders are attached privately to active application administrators and the existing server-side review service using native functions. Administrator deletion can use the existing server-side service identity only for these marked, accessible review folders. Legacy collection operations retain the actor's native permission checks. Native keys and URLs remain server-side.

No Caddy, hostname, public address, Docker network, listener or port changes are required. Media remains `/`, Transfer `/transfer`, invitations `/join`, public receiving `/t/<id>`. LAN access is preserved. The plugin update is backed up and PHP-linted without restarting the native engine. The API and both UI containers are rebuilt using checksummed deployment helpers, with a pre-promotion encrypted registry checkpoint and permanent-file/account/session preservation gates.

## Files and network configuration

| Area | Modified files |
| --- | --- |
| Contracts and hierarchy | `packages/contracts/src/collections.ts`, contract exports, `services/transfer-api/src/store.ts` |
| Application policy/native integration | API `app.ts`, `capabilities.ts`, `adapters.ts`; native `services/resourcespace-plugin/aia_transfer/api/api_bindings.php` |
| Shared interface | Collection tree/folder importer, shared workspace, gallery pagination, sidebar/header/account creation, upload copy, styles and PT-PT dictionary |
| Deployment and verification | Schema gate in `promote-frontend-release.py`, native preflight, fixture server/browser suites, branding capture script |
| Handoff | `STATUS.md`, `FRONTEND_DEPLOYMENT.md`, staff guide and this report/evidence |

| Service | Host exposure |
| --- | --- |
| Caddy ingress | NAS `192.168.250.80:8443`; existing Check Point public endpoint `95.93.2.254:8443` |
| Compatibility listener | NAS `192.168.250.80:8444`, existing LAN restrictions retained |
| API / Media / Transfer | Docker-only `4100` / `3100` / `3101`, no host bindings |
| Gokapi | Docker-only `53842`, no host binding |
| ResourceSpace | Existing `127.0.0.1:8088` compatibility access; Docker backend |
| Database | No host port binding |

Public testing uses `https://95.93.2.254:8443/`, `/transfer`, `/join` and `/t/<id>`. LAN testing uses the existing NAS HTTPS entry point and the same paths. No temporary hostname or hosts-file entry is required for public testing. Trust the existing AIA private CA on test devices; no certificate, CA, firewall, DNS, Cloudflare or NAS interface/VLAN changes were made for this feature.

Temporary-transfer uploads use **16 MiB chunks**, below the specified Cloudflare 100 MB per-request limit. Permanent library and folder imports still send each file as one request, so files above that limit require a future upload route that bypasses the Cloudflare proxy or a chunked permanent-library protocol. Directory selection does not make an individual file chunked. No Cloudflare configuration was implemented. The current direct-IP test endpoint is unaffected by that Cloudflare limit. A future domain deployment still needs its domain/origin/certificate and external routing configuration; retain the current authentication, role and expiry checks.

## Validation and branding references

- **Local fixtures:** 85 API/model checks and 55 browser workflows, with zero failures/flakes; type checks, formatting and secret scan pass. The aborted-request regression uses a real loopback HTTP connection while keeping native work deliberately blocked, then verifies supported account-removal retry.
- **Native NAS preflight:** actual ResourceSpace collection creation/rename/membership, nested discovery/descendant search, unchanged resource tags, approval-state isolation/cache refresh, collection deletion without media loss, previews, approval/archive/permanent deletion and test cleanup pass. This uses an isolated in-memory registry and temporary native fixtures.
- **Final public endpoint:** real invitations, private profile photos and MFA; Externo recursive three-file import forced pending; private administrator review and approval; Marketing direct publication; case-insensitive collection discovery and descendant browsing; parent deletion retaining children/media; deleting the active collection through the UI and returning to Library; anonymous and signed-in Externo receiving with exact original bytes. Zero page errors or missing frontend assets. All four disposable media resources were removed and the transfer revoked; the original five accounts remain.
- **Preservation:** registry integrity is `ok`, foreign-key violations zero, original account-security digest unchanged, no forced enrollment of existing users and no disposable accounts/upload rows remain. All 70 tracked filestore files match the final release baseline. Across the whole implementation, the only intentional change to the original 70-file snapshot was the native plugin file; the other 69 files were unchanged. Native engines and Caddy retained their container identities/start times; private runtime configuration and valid sessions were preserved.
- **Transport:** strict CA/hostname validation passes for public and forced-LAN transport, including IP access without SNI, root Media, `/transfer`, invitations, receiving routes, static assets, hostile Host/Origin checks and blocked administration/setup paths. Functional Playwright contexts use `ignoreHTTPSErrors` for the private CA; separate transport checks enforce certificate validation.
- **Backup:** the final encrypted checkpoint was independently authenticated/decrypted into memory and its SQLite integrity, foreign keys, schema 10, original five-account security digest and Compose environment verified. No plaintext recovery database was written to disk.

See [local checks](evidence/local-validation.json), [native preflight](evidence/native.json), [public browser acceptance](evidence/public.json), [final integrity](evidence/integrity.json), [backup recovery](evidence/checkpoint.json) and [deployment receipt](evidence/deployment.json). This is automated acceptance; human branding acceptance remains with the owner.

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

Immediate rollback is **`lan-20261218-82be3b7e`**. It retains schema 10 and the Externo restrictions, private review sharing and interrupted-request fix; it predates only the selected-collection navigation correction. Retain the current native plugin and live registry/master key.

From an authorized NAS operator shell, run:

```sh
root=/volume1/docker/aia-media-ecosystem
AIA_RELEASE=lan-20261218-82be3b7e docker compose \
  --env-file "$root/.private/compose.env" \
  -f "$root/releases/lan-20261218-82be3b7e/infra/compose/compose.yaml" \
  -f "$root/.private/ingress.override.yaml" \
  up -d --no-deps --no-build api media transfer
```

Require healthy services and retest authentication, upload roles and receiving, then atomically update private `compose.env`'s `AIA_RELEASE` and the `current` symlink to that release. Retain all volumes, native services, private ingress and the existing TLS renewal. If checks fail, use the same command with `lan-20261218-1cb393ea` and its release path.

The final checkpoint is `.private/lan-20261218-1cb393ea-registry-checkpoint.tar.cms`, SHA-256 `020053badd353e2b637515e41cfa7b8f9ecd630f039445265a2fe67419f46bb1`. The original native/staged plugin and native config were backed up under `.private/media-lifecycle-20261218T112230Z/`; final installed plugin SHA-256 is `cbc39b7c6a6c1d557c5cf5695b14918f0c382d47c3d317a36c39cbb4eb25eab5`. Do not restore that older plugin during immediate application rollback; schema-10 APIs require the current bindings.

Full feature removal to the older Portuguese release `lan-20261217-3395a6e2` would restore previous `reviewer` capabilities. First disable Externo accounts through the supported administrator workflow if that older API must be used. An old registry restore is disaster recovery, not routine application rollback: it would discard subsequent security/data changes. Native collection sharing already performed is retained; no private ResourceSpace SQL writes are part of rollback.

Interrupted requests stay counted until native work has finished; a disconnected browser then releases its request count so supported account removal can be retried. The native collection save wrapper accepts this installed version's successful null return, while still rejecting false.

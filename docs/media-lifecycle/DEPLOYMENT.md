# Media approval, archive and account removal

Deployed and validated on 16 November 2026: **`lan-20261116-48cd3776`**, source SHA-256 `48cd3776094806d7c64a58bfd1a548eb2a5cde2b4be38007f193e1df50a1f824`.

## Using the changes

- **Connected apps** is removed. Use **Transfers** in the Media sidebar. The existing `/transfer` entry point and unauthenticated `/t/<id>` receiving routes still work at `https://95.93.2.254:8443`.
- **Settings → Staff → Remove account** removes another application account after its username is entered. This ends sessions, invalidates invitations, revokes owned transfer links, cleans native temporary files/shares, disables the managed native identity, and removes the application profile/MFA/account records. A source failure leaves the account disabled; retry removal after cleanup recovers. Self-removal is blocked. Library originals and audit attribution are retained. Disabled native identities remain for ResourceSpace attribution; this is not an erasure of historical native audit records. Removed application usernames can be invited again with a new native identity.
- **Library uploads from every non-administrator role await approval.** Administrators publish directly. Administrators open **Pending approval**, view a submission and choose **Approve and publish**, or **Archive** to withhold publication. Editors cannot bypass approval by changing state or restoring an unapproved archived submission. Temporary Transfer uploads retain their existing independent workflow.
- **Archive** is available to administrators and media editors. Open an archived item to **Restore to library**. Administrators also have **Delete permanently**, requiring the asset number. This removes the original, previews and native collection memberships through ResourceSpace's native deletion function. It cannot be undone by rolling back application code.

No existing account or original media was selected for deletion during implementation. Destructive acceptance tests used newly created disposable accounts and PNGs only. Existing archived media remains available.

## Implementation

[ADR 003](../decisions/ADR-003-MEDIA-APPROVAL-AND-REMOVAL.md) supersedes ADR 002's direct-publication rule for non-administrators. New registry schema **7** adds only `media_uploads(resource_id,uploader,ready,approved)`. Completion and approval survive API restarts. Incomplete uploads cannot be published or deleted through lifecycle endpoints. Native pending state is verified with a read because this ResourceSpace version returns false for an unchanged `put_resource_data` value.

ResourceSpace requires native permission `v` to list other contributors' pending submissions. Only the administrator-only pending list uses the existing private service identity. The account must still have library access. Asset details, previews, edits, approval/archive and permanent deletion retain the requesting account's native checks. No native group permissions were expanded, no source credentials or native URLs were sent to the browser, and no private ResourceSpace/Gokapi tables were written.

The new `aia_media_delete_archived` plugin binding requires an editable state-2 resource and delegates to native `delete_resource`. Its request-local deletion state makes the explicit permanent action remove the existing archive directly; native edit, lock, read-only-file and transcoding safeguards remain in force. The original global deletion state is restored in `finally`.

Account removal revokes access before native cleanup and removes app-owned dependent rows in a transaction only after cleanup succeeds. Active requests must drain. Native failures preserve a disabled, retryable account and audit trail. Existing invitation-only setup, password policy, MFA/replay prevention, same-origin cookies and transfer authorization remain in place.

## Files and services

| Area | Files |
| --- | --- |
| Workspace, Staff, approval/archive controls | `packages/ui/src/index.tsx`, `components/files/sidebar.tsx`, `components/infinite-gallery.tsx`, `components/ui/image-gallery.tsx` |
| API, upload finalization, additive registry | `services/transfer-api/src/app.ts`, `adapters.ts`, `store.ts` |
| Native supported deletion | `services/resourcespace-plugin/aia_transfer/api/api_bindings.php` |
| Deployment and private QA maintenance | `scripts/deploy/promote-frontend-release.py`, `update-media-lifecycle-plugin.py`, `scripts/operations/operator.mjs` |
| Fixture and native checks | `tests/security.test.ts`, `tests/react-bits.test.ts`, `tests/browser/workflows.spec.ts`, `scripts/test/frontend-fixtures.mjs`, `frontend-native.mts`, `media-lifecycle-browser.mjs`, `hostname-ingress.mjs` |
| Decision and handoff | ADR 003, this report and evidence, `STATUS.md`, `FRONTEND_DEPLOYMENT.md`, staff guide |

API, Media and Transfer images were rebuilt and promoted. ResourceSpace, its database, Gokapi and Caddy remained running with the same container identities/start times. The existing persistent native plugin was updated without restarting ResourceSpace. Private application environment, origins, proxy configuration, TLS materials and networks were preserved.

## Final routing and ports

| Listener/service | Reachability |
| --- | --- |
| `95.93.2.254:8443` → existing Check Point forwarding → Caddy | Existing public entry; `/` Media, `/transfer` Transfer, `/api/*` API, `/join` invitation, `/t/*` guest receiving |
| `192.168.250.80:8443` | Existing LAN Media HTTPS |
| `192.168.250.80:8444` | Existing LAN Transfer compatibility listener; no additional external forwarding introduced |
| API 4100, Media 3100, Transfer 3101, Gokapi 53842 | Docker internal; no host port bindings |
| ResourceSpace | Existing NAS-loopback `127.0.0.1:8088` only |
| Database | No host port binding |

No new ports, services, public hostnames, hosts-file changes, NAS interface changes, Check Point changes, DNS changes or Cloudflare configuration were introduced. Existing private-CA trust is still required for the IP certificate; use the previously supplied AIA CA from the trusted IT channel. Automated HTTPS checks validated the certificate chain and IP names with that CA. Browser acceptance used an isolated test context allowing that private certificate, separately from strict TLS verification.

## Validation evidence

| Check | Result and boundary |
| --- | --- |
| Typecheck and secret scan | Pass; Node 22 / pnpm 10.14 |
| API/model tests | **56 passed**; isolated fixtures, including approval bypass, processing guards, native-source failure during account removal, username reuse and service-identity restrictions |
| Optimized UI browser suite | **43 passed**, zero failures/flaky tests; synthetic loopback services |
| Candidate/native preflight | Pass; in-memory app registry with real NAS ResourceSpace: previews, collections, pending upload, blocked editor publication, approval, archive and permanent deletion; disposable resource/collection removed |
| Actual public-IP browser | Pass for **marketer and reviewer**: invitation/MFA, private pending upload, admin approval, exact native original download, anonymous receiving, archived-original download denial, restore, typed permanent deletion, typed account removal and session/invitation invalidation. Same-origin session preserved; **zero page errors and zero missing frontend assets** |
| Deployed NAS HTTPS/native transfer | **128 MiB** with **16 MiB requests**, resume at **32 MiB**, exact SHA-256 download, range and ZIP streams, password enforcement, native library share/revoke, expired/revoked cached-link denial. Measured upload 44.52 MiB/s in this internal test, not an external WAN benchmark |
| Strict TLS/public and LAN | Pass after final deployment, 14 static assets checked per route set; root Media, `/transfer`, invitation and receiving routes retained |
| Final preservation and cleanup | **8 original application accounts**, no disposable application accounts, no tracked test uploads, **148 permanent files matched**, SQLite quick-check `ok`, **zero foreign-key violations**, all services running and application/native health checks healthy |

The 128 MiB test used NAS LAN transport through Caddy with the public Host and strict certificate verification. The separate browser test traversed the actual public IP. No public 128 MiB/WAN performance benchmark or human acceptance is claimed. Existing share metadata can remain visible after archive; the native original download is denied. Revoked/expired links are independently blocked as before.

Sanitized receipts are in [evidence](evidence/): deployment, native preflight, native browser, native transfer, TLS checks, local test summary and final integrity/ports. Disposable native identities remain disabled for native attribution. All test media and application accounts were removed.

Cloudflare was not configured. Prior limitations remain: temporary Transfer files use 16 MiB chunks, while library multipart uploads larger than 100 MB require an upload bypass or future chunked library-upload implementation if placed behind Cloudflare's 100 MB per-request limit. See the existing ingress reports for external-domain/Cloudflare rollout requirements.

## Manual acceptance

1. Sign in as an administrator at the public IP or existing LAN Media URL. Confirm **Connected apps** is absent and **Transfers** opens the existing transfer workspace.
2. Invite a disposable Media editor or marketing account with library access. Complete its photo/password/authenticator setup, upload a small test image and confirm it is absent from the active library.
3. In the administrator session, open **Pending approval**, inspect it and **Approve and publish**. Confirm the uploader can now browse/download it. Use a fresh submission to test **Archive** without publishing; an editor must not be able to restore it into publication.
4. Archive the approved test image. Browse **Archive**, restore it, archive again, then **Delete permanently** after entering its number. Test only disposable media: deletion is irreversible.
5. In **Settings → Staff**, remove the disposable account after typing its username. Confirm its session and invitation fail, its transfer links are inactive and unrelated library content remains available.

## Backups and rollback

NAS root: `/volume1/docker/aia-media-ecosystem`.

- Native plugin/config backup: `.private/media-lifecycle-20261116T162256Z/` (`api_bindings.php`, original staged plugin, ResourceSpace config and receipt).
- Consistent encrypted registry/config checkpoint before schema 7: `.private/lan-20261116-b9a216f6-registry-checkpoint.tar.cms` (schema 6).
- Final pre-promotion checkpoint: `.private/lan-20261116-48cd3776-registry-checkpoint.tar.cms` (schema 7), SHA-256 `91375d4e9c68e60f695bc3e5f0d0ed1742fbe43409ae642481a22d139ca06452`.
- Stable release before this feature: **`lan-20261115-f785d11b`**. Use this tag for a full feature rollback; earlier same-day candidates are not the recommended baseline.

For a frontend-only incident, keep the current API and registry to preserve the approval rule. Over authenticated NAS SSH as root, temporarily run the previous frontend images:

```sh
root=/volume1/docker/aia-media-ecosystem
previous=lan-20261115-f785d11b
AIA_RELEASE="$previous" docker compose \
  --env-file "$root/.private/compose.env" \
  -f "$root/releases/$previous/infra/compose/compose.yaml" \
  -f "$root/.private/ingress.override.yaml" \
  up -d --no-deps --no-build media transfer
```

To return to the completed deployment, use `AIA_RELEASE=lan-20261116-48cd3776` and its release compose file in that command. A temporary frontend rollback does not update the persistent release selection; avoid unrelated Compose operations during that maintenance window.

A **full** rollback restores the former automatic-publication behavior. Arrange maintenance and suspend non-administrator library uploads/state changes first. Use the prior stable release's Compose file with the same private environment/ingress overlay and services `api media transfer`; update `.private/compose.env`'s `AIA_RELEASE` and the `current` symlink to the selected stable release. Preserve the live registry volume and matching master key. Schema 7 adds a table and is compatible with the old columns; do not restore an older registry merely for an image rollback, as that would discard newer accounts/sessions/changes. The old API may reset the schema marker to 6 while leaving the additive table intact.

The extra native binding is unused by old application images. If removing it too, restore the backed-up staged plugin and copy `api_bindings.php` back to `resourcespace:/var/www/html/filestore/plugins/aia_transfer/api/api_bindings.php`, then explicitly `chmod 644` on both installed/staged files and run PHP lint. No native engine restart or config restore is needed for this binding-only rollback.

Encrypted recovery uses the existing protected recovery identity and documented IT runbook. Checkpoints were created before promotion and hash-verified; a destructive restore drill was not performed. **Code/config rollback cannot recover permanently deleted originals or removed account data.** Recovery of such data requires an appropriate media/registry backup and separate deliberate restoration.

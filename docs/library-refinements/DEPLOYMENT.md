# Library controls and authenticator reset — deployed 17 December 2026

Current NAS release: **`lan-20261217-a02540c4`**. Source archive SHA-256: `a02540c424c3c70acdec8f9348e6c6d097fb6ffb1dc8786397ca0e208437e276`. API, Media and Transfer images are deployed and healthy. Registry schema migrated additively from **7 to 8**. The December local candidate is now deployed, with the owner's latest animation-placement amendment.

## Using the features

- **Reset your authenticator:** as an administrator, open **Settings → Account → Reset my MFA**, enter your username and confirm. Sign in again, choose **Set up authenticator**, scan the new QR code and confirm a fresh code. The old setup, sessions and remembered-device tokens are invalidated. Administrators can reset another active account under **Settings → Staff → Reset MFA**. Reset does not grant password-only workspace access: re-enrollment is mandatory for every reset role.
- **Animations:** the control stays in the bottom-right corner on password/MFA sign-in and required-enrollment screens. Once the workspace opens, it is in the sidebar footer. Expand the desktop sidebar or open the mobile sidebar to use it. The saved setting persists; the lanyard remains independent.
- **Collections:** open **Collections → Delete collection**, enter its name and confirm. Images remain in the library. A new account's AIA collection list starts empty. Listing uses native `get_user_collections(..., false)` and hides ResourceSpace's protected internal defaults and Transfer-managed collections. Protected native defaults remain internal; they are not destructively removed or shown as user-created collections.
- **Bulk media actions:** select individual images or **Select all** for every matching result, including unloaded pages. Choose **Archive selected**. In **Archive**, choose **Restore selected** or, as administrator, **Delete selected permanently** and type `DELETE`. Permanent deletion requires archived media. Work runs in batches of at most 100; failed targets remain selected for retry. The selection itself is not capped at 100. Permanent deletion cannot be undone by restoring application code.

The prior approval rule remains enforced: non-administrator library uploads require administrator approval. Existing credentials, authenticators and account permissions were preserved during migration. No real account's authenticator was reset as part of deployment; MFA acceptance used disposable accounts only.

## Implementation and persistence

The deployed candidate includes the previously approved library selection, editorial-field, collection and remembered-browser changes described in [ADR 004](../decisions/ADR-004-LIBRARY-CONTROLS-AND-DEVICE-MFA.md) and [the historical local review](REVIEW.md). Schema 8 adds default-zero `users.mfa_required` and indexed `trusted_devices`; device tokens are hashed, expire after 90 days and remain bound to account security version. Passwords remain required.

Principal files are `services/transfer-api/src/app.ts`, `store.ts`, `adapters.ts`; `packages/contracts/src/index.ts`; shared UI workspace, sidebar, gallery, motion-preference controls/styles and the two application layouts; native `aia_transfer/api/api_bindings.php`; deployment/restore/operator scripts and tests. The latest placement amendment is in `packages/ui/src/components/smooth-follower.tsx`, `index.tsx`, `unified.css` and browser coverage. Source credentials and native URLs remain server-side. Native collection/media changes call supported functions; no private ResourceSpace/Gokapi table writes were introduced.

ResourceSpace, its database, Gokapi and Caddy kept their container IDs/start times. The native plugin was backed up and updated without restarting ResourceSpace. Private application environment and network configuration were preserved.

## HTTPS maintenance correction

Live testing found that Caddy was still serving a certificate that expired on **12 December**, although the file had already renewed on disk. Reloading identical Caddy configuration without `--force` did not reload the static certificate.

`scripts/operations/renew-external-ip.py` and the existing NAS-private scheduled copy now use **`caddy reload --force`**, including the rollback reload. The old script/certificate were backed up, a fresh seven-day leaf was issued with the existing private CA/key setup, and Caddy was gracefully reloaded. Strict public-IP and LAN verification passed. The new leaf expires **24 December 2026, 15:09:43 UTC**; the retained hourly job renews before expiry. The trusted root is unchanged, so clients retain their existing AIA CA trust. No Check Point, DNS, Cloudflare, NAS interface or port-forwarding configuration was changed.

## Evidence and boundaries

Sanitized receipts are in [evidence/deployment-20261217](evidence/deployment-20261217/).

| Check | Result |
| --- | --- |
| Local API/model tests | **64 passed**, using isolated fixtures |
| Optimized browser workflows | **48 passed**, zero failures/flakes; synthetic loopback services |
| Both frontend builds and typecheck | Passed locally and in the NAS build |
| Native candidate preflight | Passed: real ResourceSpace previews/collections, collection deletion retaining media, pending approval/archive/permanent deletion; isolated app registry and disposable native records |
| Actual public-IP browser | Passed: animation placement before/after login; empty new-account collection UI; collection deletion with retained images; bulk archive/restore/permanent delete on three disposable images; archived receiving download denial and restored delivery; administrator self-reset, old-session/device/code rejection, QR re-enrollment and remembered-browser login; same-origin Transfer navigation |
| Browser errors/assets | **Zero page errors and zero missing frontend assets** |
| Deployed NAS transfer regression | Passed: **128 MiB**, **16 MiB chunks**, resume at **32 MiB**, exact original digest, range/ZIP downloads, passwords, expiry and cached-link revocation. Enrollment-code replay also correctly rejected |
| Trusted HTTPS | Public IP and forced-LAN checks passed with certificate validation enabled, covering root Media, `/transfer`, receiving, invitations and referenced assets |
| Final registry and preservation | **5 original accounts**, original user-security digest unchanged, zero original users forced to enroll, SQLite quick-check `ok`, zero FK violations, no disposable accounts or fixture upload records |
| Permanent files | **58 current pre-rollout permanent files matched exactly** after native test cleanup |

The public browser traversed `https://95.93.2.254:8443`. Its isolated context accepted the private certificate; separate strict tests verified the actual CA chain/IP names. The 128 MiB test used NAS LAN transport through Caddy with public Host routing and strict TLS; it is not a WAN throughput benchmark. Measured internal upload was 59.9 MiB/s. No human acceptance is claimed.

Disposable application accounts, transfers, collections and media were cleaned up. Their native identities remain disabled for attribution; audit confirmed only protected internal default collections remain for those source identities, with **zero workspace collections**.

## Network and exposure

Routing remains `/` Media, `/transfer` Transfer, `/api/*` API, `/join` invitation and `/t/*` unauthenticated receiving. Existing LAN Media/Transfer addresses remain available.

Only Caddy has NAS address bindings: `192.168.250.80:8443` and the existing LAN compatibility listener `:8444`. API, both frontend services, Gokapi and the database have no host port bindings. ResourceSpace retains only `127.0.0.1:8088`. No additional externally exposed port or hostname/hosts-file requirement was introduced. Existing private-CA trust requirements continue to apply.

## Backups and rollback

NAS project root: `/volume1/docker/aia-media-ecosystem`.

- Previous stable application release: **`lan-20261116-48cd3776`**.
- Native plugin/staged plugin and config backup: `.private/media-lifecycle-20261217T150354Z/`.
- Consistent encrypted pre-promotion registry/config checkpoint: `.private/lan-20261217-a02540c4-registry-checkpoint.tar.cms`, SHA-256 `ccc4f0bb2a747ba802dec97501dc2f5a64b2926953c196e4458f9680def37efd`.
- Certificate renewal script and old leaf backup: `.private/tls-reload-fix-20261217T150943Z/`.
- Final integrity receipt: `.private/lan-20261217-a02540c4-media-lifecycle-final.json`.

For a frontend-only rollback, keep the current API so reset enforcement remains active. Run the prior Media/Transfer images with the existing private environment and ingress overlay, using `AIA_RELEASE=lan-20261116-48cd3776` and the old release's Compose file, services `media transfer`. This temporarily removes the new controls; return to the current tag to restore them.

A full coordinated rollback requires preserving an encrypted current registry checkpoint, checking `mfa_required`, restoring the previous API/frontends and the previous plugin/staged plugin together, and retaining the live registry volume/master key. **Complete re-enrollment or disable any account with `mfa_required=1` before starting an older API**, because schema-7 code does not enforce that flag for non-admins. Do not restore an older identity checkpoint merely to undo MFA reset; that would reinstate the removed authenticator/security state. Schema 8 adds a column/table and need not be discarded for image rollback. Update `.private/compose.env` and `current` consistently for a persistent full rollback.

Plugin rollback copies the backed-up native binding to the staged path and `resourcespace:/var/www/html/filestore/plugins/aia_transfer/api/api_bindings.php`; explicitly restore mode `644` and run PHP lint. No source engine restart is necessary. Retain the certificate reload correction and valid certificate during application rollback: the old renewal script reproduces the expired-certificate problem.

Code rollback does not recover deleted collections/membership or permanently deleted media. Such restoration needs an appropriate independent data backup. Encrypted checkpoint hashes were verified; no destructive restore drill was performed during this deployment.

# Media root and shared-origin Transfer

15 November 2026. Release `lan-20261115-f785d11b` is deployed and validated through the existing public Check Point endpoint.

| Application flow | Public address |
| --- | --- |
| AIA Media | `https://95.93.2.254:8443/` |
| AIA Transfer | `https://95.93.2.254:8443/transfer` |
| Guest receiving links | `https://95.93.2.254:8443/t/<id>` |
| Staff invitation setup | `https://95.93.2.254:8443/join#<token>` |

All public flows use this single IP, port and HTTPS origin. Media's Connected apps navigation opens Transfer at `/transfer`, and Transfer's Connected apps navigation returns to Media. A staff login and MFA session work across both pages. Guest receiving pages use their existing link/password authorization independently of staff access.

[Sanitized evidence](evidence/receipt.json).

Both frontend applications already used the same `Workspace` component, shared styles and public assets. The Media frontend now has a `/transfer` page rendering the existing Transfer workspace and a `/t/[id]` page rendering the existing public receiver. Caddy sends the public host's frontend traffic to that frontend. This gives the public origin a single Next.js asset namespace and retains the existing UI implementations. The Transfer frontend container continues serving its existing LAN entry point.

The API's external Media and Transfer origins are both `https://95.93.2.254:8443`. Its navigation response adds `/transfer` when the two configured origins coincide. Transfer receiving URLs keep `/t/<id>` at the origin root. New/reissued invitation links use `/join` on the public IP. Existing public receiving addresses retain their paths and identifiers.

APIs stay under `/api/*`. Staff and recipient cookies retain Secure, HttpOnly and SameSite=Strict. The staff cookie's `/` path covers both workspaces. Public mutation requests still require the configured origin, and authentication, MFA, roles, ownership, quota, expiry and revocation checks remain enforced. Caddy's Host/SNI validation, header sanitation and native-path blocks remain active. Public access retains the owner's earlier authorization for any source.

LAN Media remains `https://192.168.250.80:8443`, and LAN Transfer remains `https://192.168.250.80:8444`. Their API navigation still returns those LAN URLs. The current certificate and hourly renewal serve the public and LAN IPs. Existing private-CA trust requirements apply. Check Point and DNS configuration remain owner-managed.

The public product entry point uses 8443. Container endpoints 3100, 3101, 4100, 53842 and MariaDB retain their existing Docker scope. The gateway's NAS publications remain `192.168.250.80:8443` and the existing private-peer compatibility 8444. ResourceSpace retains its loopback-only 8088 operator route. Its database, permanent media and Gokapi configuration retain their existing storage and networks.

Validation passed as follows.

- NAS optimized builds, typechecking and 52 API/model tests passed.
- All 41 fixture browser workflows passed with zero failures, skips or flaky results. The added workflow covers connected-app navigation on one origin, Transfer metadata and guest receiving from the Media frontend.
- CA-verified HTTPS checks reached the real public IP. Media `/`, Transfer `/transfer`, `/join` and `/t/...` returned the intended product pages. Referenced assets loaded, `/transfer/` canonicalized to `/transfer`, and Host/SNI, wrong-origin, native-path and compatibility-port checks passed.
- A real Chromium browser used only host `95.93.2.254`. It signed into Media with password/MFA, followed Connected apps to Transfer using the same staff cookie, created a temporary transfer through the UI and followed Connected apps back to Media.
- A separate guest browser opened the generated `/t/...` link and downloaded the exact uploaded bytes. Revocation displayed the inactive receiving page. A generated `/join#...` invitation opened its setup form at the public IP.
- Logout cleared staff access across both workspaces. Signing in directly at `/transfer` returned to the Transfer workspace. There were zero JavaScript page errors or missing assets.
- Native tests passed library browse/preview/upload/original Range, 128 MiB temporary upload with 16 MiB chunks, resume from the saved 32 MiB offset, exact-hash download, encrypted-source Range and ZIP streaming. Native library sharing, permissions, single-use invitations, expiry and independent revocation also passed.
- All five original accounts and their security/profile records, valid sessions and the original application environment were preserved. All 148 permanent file hashes matched, with zero extra permanent files after fixture cleanup. ResourceSpace, MariaDB and Gokapi retained their container identities and start times. Registry schema remains 6.
- The encrypted routing checkpoint was copied off NAS, decrypted independently and SQLite-checked with five accounts. Previous images remain retained for rollback.

Chromium used an isolated certificate exception. Independent Node HTTPS checks enforced the retained CA and intended IP identity on both the public path and the NAS LAN path. Browser and native trials used disposable identities and synthetic media, which were removed afterward. The native harness uses explicit NAS transport because NAS-to-public-IP hairpin routing did not complete during the initial harness attempt. Actual browser and HTTPS public validation used the public IP directly.

The implementation adds `apps/media-web/app/transfer/page.tsx` and `apps/media-web/app/t/[id]/page.tsx`, adds bidirectional Connected apps links in `packages/ui/src/components/files/sidebar.tsx`, and updates navigation URL generation in `services/transfer-api/src/app.ts`. The public Caddy route and Compose overlay select Media and the shared origin. API/browser regression coverage and the HTTPS/native test helpers were updated. `scripts/deploy/configure-path-routing.py` captures an encrypted checkpoint, validates configuration, applies the private overlay and restores it on a failed cutover. Source changes remain uncommitted.

The active private gateway files are selected through `.private/compose.env` and `.private/ingress.override.yaml`. The routing checkpoint and new Caddy configuration are under `.private/path-routing-20261115T102442Z`. Application images and the `current` symlink select `lan-20261115-f785d11b`. Application secrets and the existing TLS files were retained.

For a manual check, open the public root, sign in and use Connected apps > AIA Transfer. Confirm the URL ends in `/transfer` and that a second staff sign-in is unnecessary. Create a synthetic transfer and open its generated link in a signed-out browser. Verify a download, revoke the link, and confirm it becomes inactive. Check the existing LAN URLs separately. `node scripts/test/external-ip-http.mjs` exercises the public routing and strict certificate checks, while `--via-lan` explicitly selects NAS LAN transport.

Rollback restores the preceding application and routing configuration while retaining the current registry, master key, native media and engine volumes. The following commands are for the authorized NAS operator.

```sh
root=/volume1/docker/aia-media-ecosystem
checkpoint="$root/.private/path-routing-20261115T102442Z"
cp "$checkpoint/compose.env" "$root/.private/compose.env"
cp "$checkpoint/ingress.override.yaml" "$root/.private/ingress.override.yaml"
sed -i 's/^AIA_RELEASE=.*/AIA_RELEASE=lan-20261114-89837c12/' \
  "$root/.private/compose.env"
docker compose --env-file "$root/.private/compose.env" \
  -f "$root/releases/lan-20261114-89837c12/infra/compose/compose.yaml" \
  -f "$root/.private/ingress.override.yaml" \
  up -d --no-deps --no-build api media transfer gateway
```

After health and the restored entry points pass, atomically select `releases/lan-20261114-89837c12` through the existing `current` symlink workflow. This restores the previous public Transfer root and hostname-based Media arrangement. Database restoration is a separate recovery operation. The rollback configuration, retained images and encrypted recovery set were checked. A full live rollback remains unexercised.

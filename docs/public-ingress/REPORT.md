# NAS hostname ingress deployment

14 November 2026. Application release `lan-20261114-8dbfafd0` is deployed on the UGREEN NAS. Both products operate through the shared hostname ingress on TCP 8443. Existing IP-based access remains available on the LAN. Public networking is awaiting its separate configuration stage.

[Sanitized deployment and acceptance receipt](evidence/receipt.json).

## Architecture and decisions

Retained the installed, digest-pinned Caddy 2.11.9 gateway. It already connected the two Next.js applications and Fastify API to the native engines. Reusing it keeps TLS state, existing storage and the operating model together. Adding Nginx or another proxy would add a second ingress service without resolving an application requirement.

The NAS management Nginx already owns ports 80 and 443. Caddy continues binding the NAS's existing LAN address on 8443. A future Cloudflare destination-port rule can direct standard HTTPS traffic to this port while retaining the requested product hostname in both Host and SNI. NAS management listeners and interfaces retain their existing configuration.

Internal pilot names are `media.aia.test` and `transfer.aia.test`. They are reserved test names resolved explicitly by the test clients. Public DNS and workstation hosts files were untouched. Canonical application origins still use the established IP URLs to preserve existing navigation, invitations and links. The two pilot HTTPS origins are explicitly allowed for mutations. When actual domains are supplied, canonical origins and gateway hostnames can be updated together through private configuration.

The hostname entry point is shared. A separate LAN-only compatibility listener on 8444 preserves existing Transfer URLs. Both IP routes deny non-private transport peers. This compatibility choice avoids invalidating existing links during domain preparation. Only 8443 is intended for future external forwarding. The compatibility overlay can be retired after the LAN/domain transition.

## Implementation

- Exact hostname routing sends `/api/*` directly to Fastify and other paths to the corresponding frontend. Unknown hosts and mismatched nonempty SNI/Host pairs receive 421. Existing no-SNI IP clients continue to work.
- Native setup, administration and upload-request paths remain blocked at ingress. Application administration under `/api/admin/*` retains its role checks.
- TLS uses the preserved private CA during this internal milestone. Hostname TLS directives and a read-only certificate directory are separately mounted. The IP compatibility sites retain their own private-CA policy, allowing future hostname certificate changes independently.
- Caddy administration uses a container-local Unix socket. HTTP/1.1 and HTTP/2 are enabled. Header-read and idle deadlines are bounded. The proxy streams request and response bodies and retains the 22 GB envelope for the application's 20 GiB file limit.
- Fastify trusts forwarded addresses from the gateway's reserved `172.22.0.5` address. Caddy supplies the verified client address and removes alternate client-address headers. The API continues enforcing its explicit origins, CSRF checks, permissions, expiry and download quotas.
- Staff and recipient cookies remain Secure, HttpOnly, SameSite=Strict and host-scoped. Each hostname has its own browser cookies and sign-in state. Native URLs and credentials remain server-side.
- Original-media downloads now forward single Range requests and preserve Content-Range and Accept-Ranges. Unsatisfied native ranges return 416.
- Encrypted Gokapi downloads that ignore Range are adapted into bounded 206 streams in the API. The NAS discards the decrypted prefix and stops the upstream stream after the requested interval. Existing encryption is preserved. Seeking late into a large encrypted transfer requires reading its prefix on the NAS, which adds CPU and internal I/O work.
- Frontend promotion now reads the persistent private ingress overlay, keeping hostname routing and port policy in effect during later application releases.

No registry schema migration was added. Source engines retained their container identities and start times. Existing files were preserved. Synthetic resources were removed through native ResourceSpace functions. Disposable application identities and transfer records were removed from the application-owned registry after their native cleanup completed.

## Modified files and services

| Repository file | Purpose |
| --- | --- |
| `infra/proxy/hostname.Caddyfile` | Shared hostname ingress, TLS imports, headers, rejection rules and streaming |
| `infra/proxy/lan-compat.Caddyfile` | Existing IP origins with private-peer checks |
| `infra/compose/hostname.override.yaml` | One-port hostname deployment, private mounts and reserved gateway address |
| `infra/compose/lan-compat.override.yaml` | Optional LAN 8444 compatibility publication |
| `services/transfer-api/src/app.ts` | Explicit proxy/origin configuration and original/recipient Range handling |
| `services/transfer-api/src/index.ts` | Runtime proxy and additional-origin settings |
| `services/transfer-api/src/ranges.ts` | Bounded encrypted-source range adapter |
| `scripts/deploy/configure-hostname-ingress.py` | Encrypted checkpoint, preflight, persistence and configuration rollback |
| `scripts/deploy/promote-frontend-release.py` | Persistent private ingress overlay during promotion |
| `scripts/test/hostname-http.mjs` | CA-verified hostname, asset and isolation checks |
| `scripts/test/hostname-ingress.mjs` | Disposable NAS/native functional acceptance |
| `tests/ingress.test.ts`, `tests/security.test.ts` | Proxy, origin and byte-range regression coverage |
| `README.md`, `FRONTEND_DEPLOYMENT.md`, `STATUS.md`, this report and evidence | Deployment handoff |

Under `/volume1/docker/aia-media-ecosystem/.private`, `compose.env` and `ingress.override.yaml` select the live policy. Runtime proxy files are `hostname-20261114.Caddyfile` and `compat-20261114.Caddyfile`. `ingress-tls.caddy` contains `tls internal`, and `ingress-certificates` is the future certificate mount. Application secrets in `app.env` were preserved byte-for-byte. The live proxy hashes in the receipt identify the final private configuration, which was hardened after the application archive was built.

API, Media and Transfer images were rebuilt and promoted through the existing immutable release process. The gateway was recreated for its environment, mounts and reserved address, then subsequent configuration corrections used graceful reloads. Gokapi, ResourceSpace and MariaDB kept running. Source changes remain uncommitted in this checkout.

## Final network and ports

| Service | Container endpoint | Host publication |
| --- | --- | --- |
| Caddy hostname ingress | TCP 8443 | `192.168.250.80:8443` |
| Caddy LAN compatibility | TCP 8444 | `192.168.250.80:8444`, private-peer IP route |
| Caddy administration | Unix `/config/admin.sock` | Container-local |
| Media | TCP 3100 | Docker only |
| Transfer | TCP 3101 | Docker only |
| API | TCP 4100 | Docker only |
| Gokapi | TCP 53842 | Internal Docker network |
| ResourceSpace | TCP 80 | Existing `127.0.0.1:8088` operator route |
| MariaDB | TCP 3306 | Docker backend network |

Existing networks remain `aia-media_edge` (`172.22.0.0/16`), `aia-media_private` (`172.21.0.0/16`, internal), `resourcespace_frontend` (`172.18.0.0/16`) and `resourcespace_backend` (`172.19.0.0/16`). Caddy joins edge only. The API reaches the native engines through their existing networks. Frontends join edge. MariaDB joins the ResourceSpace backend network.

All services retain `unless-stopped`. Existing resource limits, no-new-privileges, capability drops and log rotation remain in effect. The existing scheduled encrypted backup captures `.private`, the registry, native configuration and Caddy data. Its monitoring checks remain available. NAS management, SMB, SSH and other NAS-owned listeners remain LAN services. Future external policy must forward only the product ingress port and account for IPv6 independently.

## Validation results

| Check | Result |
| --- | --- |
| Node 22 and pnpm 10.14 | Verified |
| NAS optimized builds, typecheck and 51 API/model tests | Passed |
| Formatting, secret scan and production dependency audit | Passed, zero reported audit vulnerabilities |
| Both hostname pages, 14 referenced static assets per page, private-CA TLS and security headers | Passed |
| Existing IP HTTPS access on both ports | Passed after gateway recreation and reload |
| Unknown hosts, SNI mismatch, native management paths and anonymous library access | Denied as expected |
| Forged X-Forwarded-For / CF-Connecting-IP login attempts | Six 401 responses followed by 429 despite changing forged addresses |
| External probes of 3100, 3101, 4100, 53842, 3306, 2019 and NAS 8088 | All refused |
| Actual Chromium password/MFA login into both named workspaces | Passed, zero page errors |
| Invitation photo/password/MFA, single-use invite and restricted staff permissions | Passed through deployed HTTPS/API |
| Native browse, preview, library upload, original hash and original Range | Passed |
| 128 MiB temporary upload, saved-offset resume, finalize and exact SHA-256 download | Passed using 16 MiB requests |
| Temporary Range and ZIP streaming | Passed |
| Native library share, exact original delivery and independent cached-link revocation | Passed |
| Expiry enforcement | Passed using an explicitly expired synthetic record |
| Anonymous Chromium receiving page, actual exact-byte download and revoked receiving page | Passed |
| Original users, invitations, profile/background records, valid sessions and private app environment | Preserved |
| Original permanent files | All 148 hashes matched, zero extra permanent files after cleanup |
| Source engine identities and start times | Preserved |
| Recovery | Pre-change and final encrypted checkpoints independently decrypted and SQLite-checked off NAS |

The final 128 MiB run uploaded at 59.73 MiB/s on the NAS-local test path. Ten warmed health samples had median 2.04 ms through the compatibility route and 1.85 ms through hostname routing. These samples establish functioning streaming and low routing overhead on the tested path. WAN throughput, event-scale concurrency, representative slow clients and human acceptance remain separate tests. The earlier 10 GiB NAS trial is historical evidence and was not repeated in this task.

## Internal testing and maintenance

Existing access remains `https://192.168.250.80:8443` for Media and `https://192.168.250.80:8444` for Transfer. Use the existing credentials and authenticator.

For named access, an internal test client must resolve both test names to `192.168.250.80` and trust the retained AIA LAN CA. The automated checks supply resolution locally to their processes. This command verifies TLS without editing DNS or the hosts file, using a curl build with PEM CA support.

```sh
curl --cacert .local/deployment/AIA-LAN-CA.crt \
  --resolve media.aia.test:8443:192.168.250.80 \
  https://media.aia.test:8443/api/health
```

Windows Schannel curl can report unavailable revocation status for this private CA. `node scripts/test/hostname-http.mjs` performs the retained-CA verification directly with Node's TLS implementation.

Use the persistent environment and overlay for operations on the NAS.

```sh
root=/volume1/docker/aia-media-ecosystem
docker compose --env-file "$root/.private/compose.env" \
  -f "$root/current/infra/compose/compose.yaml" \
  -f "$root/.private/ingress.override.yaml" ps
docker exec aia-media-gateway caddy validate --config /etc/caddy/Caddyfile
docker exec aia-media-gateway caddy reload \
  --address unix//config/admin.sock --config /etc/caddy/Caddyfile
```

Certificate files mounted through `/certs` can be replaced and then reloaded. Hostname environment changes require gateway recreation. Canonical-origin changes also require API recreation. Keep private file references and the original master key. Revalidate both products after changes. Run the native fixture script through the operator channel with a uniquely created QA identity, private stdin and explicit cleanup. Its expiry check deliberately changes only its own synthetic record.

## Cloudflare assessment and remaining launch work

Cloudflare documents a 100 MB request limit on Free and Pro plans. Origin Rules can change the destination port. That routing feature leaves the request-size and connection limits applicable. [Request limits](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/4xx-client-error/error-413/), [Origin Rules](https://developers.cloudflare.com/rules/origin-rules/features/).

Temporary transfer chunks are 16,777,216 bytes each, comfortably below 100 MB. The 128 MiB test exercised multiple requests and saved-offset resume. A proxy or network interruption can be resumed from the durable offset.

Library uploads remain one multipart request per file, with an application limit of 20 GiB. Files above the effective Cloudflare request limit will receive 413 before reaching the NAS. Choose a private/direct staff upload path to this same NAS, or implement resumable library chunks before routing large library uploads through the 100 MB Cloudflare path. A larger plan still has a finite request cap. Both choices preserve the NAS as the host.

Temporary finalization also remains synchronous. The recorded 8 November 10 GiB run needed 188.076 seconds for native finalization. Cloudflare currently documents a 125-second proxy read timeout, so large finalizations can time out even though all upload chunks fit. The API retains durable finalization intent and reconciliation, allowing later recovery. For consistently proxied large transfers, use asynchronous finalization with short polling requests, or keep the staff upload/finalize path private/direct. This compatibility decision remains open. [Connection limits](https://developers.cloudflare.com/fundamentals/reference/connection-limits/), [historical NAS trial](../testing/evidence/nas-large-transfer.json).

Before enabling public access, supply the actual domains and matching HTTPS certificate policy. Set `AIA_MEDIA_HOST`, `AIA_TRANSFER_HOST`, the canonical origins and exact allowed origins together. A supplied certificate/key can be mounted under `/certs` with `tls /certs/fullchain.pem /certs/privkey.pem` in the private TLS directive. Public CA automation requires its own valid challenge path. Cloudflare Origin CA requires Cloudflare Full (strict) and provides origin trust for Cloudflare. Preserve browser trust requirements for direct LAN access.

At the Cloudflare stage, preserve each application's Host and SNI while targeting port 8443. Configure origin client-IP trust using verified Cloudflare source ranges and its verified client-IP header. The API continues trusting the single gateway address. Review cache bypass for authenticated/API/recipient responses, which already carry no-store, so expiry and revocation remain effective. Configure the intended external firewall policy, DNS and TLS settings, then perform actual Internet and slow/concurrent transfer tests. Cloudflare, DNS, firewall and router configuration were outside this implementation.

The NAS-side ingress is deployed and internally validated. Public launch remains conditional on those external settings and the stated large-upload/finalization route decision.

## Backups and rollback

The pre-ingress checkpoint is `.private/ingress-20261114T173445Z`. It contains the preceding Compose environment/overlay and an encrypted registry/configuration/Caddy checkpoint. A pre-task application checkpoint and original image release `lan-20261109-e3791678` remain retained. The final encrypted configuration checkpoint is `.private/ingress-final-20261114T175741Z.tar.cms`. Both encrypted configurations were copied to ignored workstation storage and independently decrypted. Registry integrity was `ok` with five accounts. Preserve the original recovery-key reference and its Windows profile.

To roll the ingress back, restore that checkpoint's `compose.env` and `ingress.override.yaml` into `.private`, then apply its release through Compose. This returns the original IP-based gateway configuration and prior API environment. Current registry and media volumes remain mounted.

To restore the complete pre-task application and gateway, use the retained original release after restoring the pre-ingress configuration. Update only the release reference in the restored Compose environment and select the original base Compose file.

```sh
root=/volume1/docker/aia-media-ecosystem
checkpoint="$root/.private/ingress-20261114T173445Z"
cp "$checkpoint/compose.env" "$root/.private/compose.env"
cp "$checkpoint/ingress.override.yaml" "$root/.private/ingress.override.yaml"
sed -i 's/^AIA_RELEASE=.*/AIA_RELEASE=lan-20261109-e3791678/' \
  "$root/.private/compose.env"
docker compose --env-file "$root/.private/compose.env" \
  -f "$root/releases/lan-20261109-e3791678/infra/compose/compose.yaml" \
  -f "$root/.private/ingress.override.yaml" \
  up -d --no-deps --no-build api media transfer gateway
```

After healthy API/frontends and both original HTTPS URLs are verified, replace `current` atomically with a symlink to that original release. Retain the current registry, master key, CA data and native engine volumes. Ordinary rollback uses configuration and images. A historical registry restore would discard subsequent legitimate changes and requires a distinct recovery decision. Volume removal and `down -v` have no role in this rollback.

Retained image availability and encrypted recovery were verified. A deliberate full live rollback was not executed. The installer has rollback handling for failed cutovers. Its first validation run encountered a reserved-address conflict in its temporary validation container, which was corrected by validating with isolated networking before applying live configuration.

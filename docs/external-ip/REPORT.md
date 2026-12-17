# Temporary external IP testing

14 November 2026. NAS application release `lan-20261114-89837c12` is deployed and internally validated for temporary external testing. The endpoint is `https://95.93.2.254:8443`. The owner's clarification authorizes any external test source, so ingress source access is unrestricted for the supported external applications. Staff authentication, MFA, invitation-only registration and transfer authorization remain enforced.

[Deployment evidence](evidence/receipt.json).

## Application access

| Purpose | URL | Test-device preparation |
| --- | --- | --- |
| Transfer staff workspace | `https://95.93.2.254:8443` | Trust the AIA test CA |
| Public recipient links | `https://95.93.2.254:8443/t/<id>` | Trust the AIA test CA |
| Media workspace and staff invitations | `https://media.aia.test:8443` | Trust the CA and map the hostname to the public IP |
| LAN Media | `https://192.168.250.80:8443` | Existing LAN access |
| LAN Transfer | `https://192.168.250.80:8444` | Existing LAN access |

Transfer uses the public IP directly so recipients can open a link with ordinary IP routing. Media uses the existing hostname route through the same public IP and TCP port. Both Next.js applications retain their existing root-relative pages and assets. This arrangement requires one tester-side hostname mapping and keeps their separate frontend services.

On each external Media test device, add the following hosts-file entry. On Windows, its location is `%SystemRoot%\System32\drivers\etc\hosts`. Preserve any previous value for restoration after testing.

```text
95.93.2.254 media.aia.test
```

An invited staff member also needs this mapping because the invitation page is served by Media. Transfer recipients use the IP URL and CA trust alone. The existing `transfer.aia.test` alias continues serving its previous pilot role. The external testing URLs in the table define the public navigation pair.

## TLS and trust

The temporary certificate covers both `95.93.2.254` and `192.168.250.80`, plus `media.aia.test` and `transfer.aia.test`. It is signed by the existing AIA private CA. Many IP clients omit SNI. Caddy now uses the public IP as the default certificate selection name, and the same certificate's SANs validate both IP addresses. This preserves ordinary LAN IP clients during the test.

The public CA certificate is available on the workstation at `.local/external-ip/AIA-LAN-CA.crt`, also retained at `.local/deployment/AIA-LAN-CA.crt`. Transfer only this public certificate to test devices. Verify its SHA-256 certificate fingerprint before trusting it.

```text
A7:7D:35:A6:F9:E4:66:D6:A8:D9:D0:86:CC:4C:CD:FC:A9:C4:F5:5A:AD:84:7B:2D:72:07:B4:74:25:CD:93:97
```

Install that CA in the test user's trusted root store. Windows users can import it into Current User > Trusted Root Certification Authorities. Firefox may need its own Authorities import or OS-root trust setting. Caddy documents the private-CA trust requirements for internal HTTPS. [Caddy HTTPS documentation](https://caddyserver.com/docs/automatic-https/).

The current leaf expires **21 November 2026 at 23:30:24 UTC**, also Lisbon time on that date. An hourly NAS cron job renews it when fewer than 48 hours remain, then gracefully reloads Caddy. A forced renewal was executed and followed by successful CA-verified checks of both IPs and hostnames. The original CA and leaf private key are retained. All key material stays in private NAS storage. Certificate fingerprints change on renewal while the trusted root stays the same.

The job is `/etc/cron.d/aia-media-external-ip-tls`, backed by `.private/renew-external-ip.py`. It runs only while the external-origin overlay is active. Renewal failures are written to the local system log under `aia-media-external-tls`. The configuration and job survive ordinary NAS/container restarts.

## Application and proxy changes

- The public IP host routes to Transfer on the existing Caddy 8443 listener. Named Media routing remains on the same listener. Unknown hosts and nonempty SNI/Host mismatches are rejected. Setup, native administration and upload-request paths remain blocked.
- Public-origin requests use the fixed Media/Transfer URL pair in the table. This applies to navigation, created/reopened/activated transfer links, new invitations and reissued invitations. LAN IP requests retain their existing LAN URLs. Generated URLs use the configured pair.
- The public HTTPS origin is explicitly included in the API's mutation-origin policy. Secure, HttpOnly, SameSite=Strict and host-only cookies retain their current attributes. Each application origin requires its own staff sign-in/MFA.
- Caddy continues sanitizing forwarded client headers. The API trusts its reserved gateway address. Request streaming, original byte ranges, encrypted-transfer range handling, quotas, expiration and revocation remain active.
- Host publications are still `192.168.250.80:8443` and the existing LAN compatibility `192.168.250.80:8444`. The public IP host on listener 8444 is rejected. API 4100, frontends 3100/3101, Gokapi 53842 and MariaDB remain Docker-only. Native ResourceSpace retains its loopback-only operator port 8088.

The intended network handoff is TCP `95.93.2.254:8443` to `192.168.250.80:8443`, carrying TLS and the original Host/SNI through to Caddy. Port 8443 is the sole external product destination. NAS management and the LAN compatibility listener keep their existing scope. Check Point, DNS and Cloudflare remain owner-managed outside this deployment.

If Check Point source-NATs all clients to one address, application rate limits aggregate those clients. Caddy's private-peer rules also see that translated address. Source preservation gives Caddy accurate client addresses. Any future source allowlist requires a source address the NAS can distinguish.

## Verification

The direct public endpoint timed out from this workstation before and after deployment. Check Point traversal therefore remains pending verification. The following passed against the real NAS using public URL identities with explicitly LAN-routed transport.

| Check | Result |
| --- | --- |
| NAS optimized builds and typechecking | Passed |
| API/model automated tests | 52 passed |
| Formatting and secret scan | Passed |
| Private-CA TLS for public and LAN IPs without SNI | Passed |
| Media, Transfer and retained alias pages and referenced assets | Passed |
| Unknown Host, SNI mismatch, public Host on 8444 and native management paths | Rejected |
| Wrong-origin mutations and anonymous library access | Rejected |
| Staff password/MFA and external navigation in actual Chromium | Passed for both recommended external URLs |
| Public navigation, invitation and transfer URL assertions | Passed |
| Native library browse, previews, upload, exact original and Range | Passed |
| Temporary 128 MiB upload, 16 MiB requests and resume from saved 32 MiB offset | Passed |
| Exact-hash download, encrypted-source Range and ZIP streaming | Passed |
| Invitation-only setup, single-use invitation and restricted staff permissions | Passed |
| Native library share, independent revocation and synthetic expiry | Passed |
| Anonymous public-IP receiving page and actual exact-byte browser download | Passed |
| Revoked receiving page | Inactive as expected |
| Original accounts and valid sessions | All five accounts and security/profile records preserved |
| Original media and native engines | All 148 hashes matched, zero extra permanent files, source containers retained identities/start times |
| Synthetic cleanup | Disposable identities, transfers and native media removed |
| Recovery | Pre-change and final encrypted checkpoints independently decrypted and SQLite-checked |
| Renewal | Forced renewal, live reload and subsequent TLS verification passed |

Chromium used an isolated test context with a certificate exception. Independent Node HTTPS tests enforced certificate validation for every intended IP/hostname. Its loopback CONNECT tunnel carried the real browser's public-IP URL through the NAS LAN path. These tests establish NAS-side operation. Actual external routing, Check Point timeouts and WAN throughput still need the external trial.

## External test procedure

1. Have the network owner enable the intended single-port handoff, preserving TLS and application hostnames.
2. Use an external connection and verify the AIA CA trust and Media hosts-file mapping on the test device.
3. Open the Transfer public-IP URL, sign in with an existing staff account and complete MFA. Open Media using its test hostname and complete its sign-in.
4. Browse and preview media. Upload an explicitly synthetic file, download it, create a temporary transfer, pause/resume it and confirm the final bytes. Create a library share from permitted test media.
5. Open the generated public-IP transfer link in a signed-out browser. Exercise a transfer password, download and ZIP, then revoke the link and confirm the inactive state. Use explicit synthetic fixtures for expiry checks.
6. Check that the browser stays on the intended public origins and uses the root-trusted certificate. Verify LAN access independently through both existing IP URLs.

From the repository, `node scripts/test/external-ip-http.mjs` checks the actual public endpoint and host identities. `node scripts/test/external-ip-http.mjs --via-lan` explicitly checks the prepared configuration through the NAS LAN transport.

For a curl build with PEM CA support, these requests verify the two external interfaces without a DNS change.

```sh
curl --cacert AIA-LAN-CA.crt https://95.93.2.254:8443/api/health
curl --cacert AIA-LAN-CA.crt \
  --resolve media.aia.test:8443:95.93.2.254 \
  https://media.aia.test:8443/api/health
```

The API's existing per-file limit is 20 GiB. The current acceptance run used 128 MiB synthetic data. The earlier Cloudflare-specific request-size and synchronous-finalization assessment remains available in the [ingress report](../public-ingress/REPORT.md). This trial uses direct Caddy HTTPS.

## Files and persistence

Repository changes include `services/transfer-api/src/app.ts`, its environment loader, `tests/ingress.test.ts`, `infra/proxy/external-ip.Caddyfile`, `infra/compose/external-ip.override.yaml`, `scripts/deploy/configure-external-ip.py`, `scripts/operations/renew-external-ip.py`, `scripts/test/external-ip-http.mjs` and the native acceptance helper's configurable origins. Status and deployment documents record the handoff.

Private `compose.env` and `ingress.override.yaml` select the active proxy, compatibility and TLS files under `.private/external-ip-20261114T232056Z`. The certificate/key directory is `.private/ingress-certificates/external-ip-20261114T232056Z`. Runtime secrets in `app.env`, original encryption identity and native service configuration were preserved. Operational scripts and the cron job were installed separately from the application image archive. Source changes remain uncommitted.

The rollback checkpoint is `.private/external-ip-20261114T232056Z/configuration-registry.tar.cms`. The final configuration/certificate/renewal checkpoint is `.private/external-ip-final-20261114T233308Z.tar.cms`. Both have independently checked encrypted workstation copies under ignored `.local/external-ip`. The existing scheduled backup also captures the private runtime files.

## Rollback

The checkpoint includes a validated `lan-only-rollback.Caddyfile` and environment. They restore the preceding image release and make hostname routes private-peer-only. Native data and the current registry remain mounted. The rollback configuration passed Caddy validation. Executing a full live rollback remains unverified.

Run the following on the NAS as the authorized operator.

```sh
root=/volume1/docker/aia-media-ecosystem
checkpoint="$root/.private/external-ip-20261114T232056Z"
cp "$checkpoint/lan-only-rollback.env" "$root/.private/compose.env"
cp "$checkpoint/ingress.override.yaml" "$root/.private/ingress.override.yaml"
docker compose --env-file "$root/.private/compose.env" \
  -f "$root/releases/lan-20261114-8dbfafd0/infra/compose/compose.yaml" \
  -f "$root/.private/ingress.override.yaml" \
  up -d --no-deps --no-build api media transfer gateway
rm /etc/cron.d/aia-media-external-ip-tls
```

After both LAN URLs and container health pass, atomically point `current` to `releases/lan-20261114-8dbfafd0` using the retained release workflow. Retain the registry and original master key. The rollback's original Caddy TLS policy restores private-CA-managed LAN certificates. The temporary renewal helper becomes inactive when external mode is removed.

The network owner should withdraw the temporary Check Point handoff when testing ends. If source NAT obscures external clients, withdrawing that handoff is also how external reachability is closed completely. Restore each tester's previous hosts entry and remove the temporary CA trust when it is no longer needed. Keep encrypted recovery artifacts and the existing native data.

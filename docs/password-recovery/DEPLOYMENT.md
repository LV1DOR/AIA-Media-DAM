# Authenticator password recovery — deployed 17 December 2026

NAS release **`lan-20261217-eec11abb`** is healthy. It was built from exact Git source commit **`8936a2087fa2f25a63905212bcecc4a2d6cb6c7b`**. Source archive SHA-256: `eec11abb0d9b96f0d4350af1f7ca6874ec70a2a13ba2896d61fd94e4cb88ed43`. Subsequent Git changes record deployment evidence and instructions; they do not change the installed source or images.

## Using recovery

On the Media or Transfer sign-in page:

1. Choose **Forgot password?** and enter your username.
2. Enter a current six-digit code from the authenticator already enrolled on that account.
3. Choose and confirm a new password using the existing password policy.
4. After **Password updated**, return to sign-in. Use the new password and a fresh authenticator code. Wait for the next code if the current one was used for recovery.

Recovery retains the authenticator and permissions. It invalidates the old password, previous sessions, remembered browsers and pending sign-in challenges. It does not sign the user in automatically. Unknown, disabled, invitation-pending and unenrolled accounts cannot recover this way. A lost authenticator still requires approved administrator/operator recovery.

Media remains at `https://95.93.2.254:8443/`; Transfer remains at `/transfer`, sharing the same staff session. LAN access at `https://192.168.250.80:8443` and the existing Transfer compatibility listener `:8444` is preserved. Clients must trust the existing AIA CA after verifying its fingerprint through IT; there is no new trust root. Separate strict TLS tests verified the chain and IP names. No hostname or hosts-file changes are required.

## Implementation and security

The shared login UI implements username, authenticator and new-password stages. Three same-origin POST routes under `/api/auth/password-recovery/` provide recovery without workspace authorization. [ADR 005](../decisions/ADR-005-AUTHENTICATOR-PASSWORD-RECOVERY.md) records the owner's choice of the existing authenticator as the recovery factor.

Challenges and reset grants last five minutes and are separate from sign-in sessions. Their opaque values are hashed in bounded process-local maps and bound to the current account security version, password hash and TOTP secret. Cookies are host-only, HttpOnly, SameSite=Strict, Secure over HTTPS and restricted to the recovery API path. API restarts invalidate unfinished flows. Reset grants are single-use, including concurrent submissions.

Existing persisted OTP replay protection prevents reuse of a consumed code. IP limits, per-challenge attempts and a persistent six-attempt username budget per 15 minutes limit guessing across browsers/IPs and restarts. The budget does not lock normal sign-in. Unknown/unavailable accounts return generic responses. Passwords, codes and raw capability values are not logged.

Registry schema **8 -> 9** adds only the recovery-attempt table and index. No real account password or authenticator was reset during deployment. Runtime secrets, original master key, native mappings and data volumes are unchanged. Only the API/Media/Transfer containers were recreated. ResourceSpace, its database, Gokapi and Caddy retained their container identities/start times.

Principal source changes:

- `services/transfer-api/src/password-recovery.ts`, `app.ts`, `store.ts`: recovery capabilities, endpoints, atomic credential/session changes and persistent attempt counters.
- `packages/ui/src/components/password-recovery.tsx`, `mfa-challenge.tsx`, `index.tsx`: the shared recovery flow in both applications.
- `scripts/deploy/promote-frontend-release.py`: explicit schema-9 deployment gate.
- `tests/password-recovery.test.ts`, existing browser fixtures/workflows and schema assertions: isolated regression coverage.
- ADR 005, STATUS, deployment/operations guides and this evidence directory: controls, acceptance and rollback.

No additional backend listener, hostname, port, Check Point, DNS or Cloudflare configuration was introduced. Caddy retains NAS bindings `192.168.250.80:8443` and LAN compatibility `:8444`. API, both frontend services, Gokapi and the database have no host port bindings. ResourceSpace remains loopback-only at `127.0.0.1:8088`.

## Validation and evidence

Sanitized receipts are in [evidence](evidence/). Automated fixture tests, actual native integration and public deployment acceptance are distinguished below. Human acceptance is not claimed.

| Check | Result and scope |
| --- | --- |
| API/model suite | **70 passed**, zero failed/skipped; isolated fixtures, including both non-administrator roles and recovery security cases |
| Optimized browser suite | **49 passed**, zero unexpected/flaky/skipped; synthetic services, including both applications' recovery UI |
| Builds/typecheck | Both optimized frontend builds and typecheck passed; separate NAS image builds passed |
| Native candidate preflight | Actual ResourceSpace previews/collections, collection deletion retaining media and pending-approval/archive/permanent-deletion checks passed using an isolated app registry and disposable native records; cleanup restored all 58 original file hashes |
| Actual public browser | Recovery through `95.93.2.254:8443` passed with a disposable account: used-code rejection, new password confirmation, no implicit sign-in, single-use grant, old-password/session/device/challenge rejection, fresh-code sign-in, generic unknown-account failure and same-origin Transfer session |
| Browser resources | Zero page errors and zero missing frontend assets; public browser requests stayed on the public IP/port |
| Strict TLS/security checks | Actual public transport and forced LAN transport passed with certificate validation enabled: Media root, Transfer path, receiving/invitation routes, referenced assets, unauthorized staff denial, unknown/mismatched Host/SNI denial, cross-origin rejection and blocked internal administration routes |
| Final registry | Quick-check `ok`, zero FK violations, **five original accounts/security records unchanged**, zero test accounts, zero original users forced to enroll |
| Data and exposure | **58 permanent files unchanged**, protected native engines/gateway unchanged, all services running/healthy, no new host bindings |
| Recovery checkpoint | Ciphertext checksum verified; independently authenticated-decrypted into memory and SQLite-checked, with five original user records matching the pre-rollout security digest; no live restore |

The isolated Chromium public test accepted the private certificate; separate strict tests above verified it. The checkpoint's WAL-mode header was adapted only in the transient in-memory inspection image so SQLite could deserialize it; the authenticated archive and live database were unchanged. This check is not a full filestore disaster-recovery drill.

The [earlier same-day rollout](../library-refinements/DEPLOYMENT.md) verified the requested authenticator reset, sidebar animations, collection deletion/empty defaults, bulk archive/restore/deletion and a 128 MiB resumable transfer. Those features are included in source `8936a20`; the expanded fixture suite and native preflight passed again for this release. The large-transfer trial was not repeated for this authentication-only change and is not a new WAN performance claim.

For a manual retest, use a disposable, enrolled account rather than resetting a real user's password. Follow the recovery instructions, confirm the old browser is signed out, then open Transfers after signing in with the new password/fresh code. Existing real passwords/authenticators must remain untouched. Re-run `corepack pnpm test`, `corepack pnpm test:browser` and `node scripts/test/external-ip-http.mjs` as appropriate; strict TLS checks use the private CA at the ignored workstation path `.local/deployment/AIA-LAN-CA.crt`. Add `--via-lan` to verify LAN routing separately. Local tests must retain isolated identity directories.

## Backup and rollback

NAS project root: `/volume1/docker/aia-media-ecosystem`.

- Immediate previous release/images: **`lan-20261217-a02540c4`**.
- Consistent encrypted pre-promotion registry/config checkpoint: `.private/lan-20261217-eec11abb-registry-checkpoint.tar.cms`.
- Checkpoint SHA-256: `6ffe281309fc2ac9fbd49179e17efe43688448a135186f85a017b73b0e41752f`.
- Final private integrity receipt: `.private/lan-20261217-eec11abb-password-recovery-final.json`.
- Existing private runtime configuration, registry volume/master key, native plugin and working TLS renewal remain in place.

Application rollback keeps the **live registry and original master key**, including passwords changed since deployment. Do not restore the old checkpoint merely to undo this feature: that would resurrect old passwords, sessions and security state.

1. Save a new encrypted, consistent registry/config checkpoint before rollback. Verify the retained previous release/images exist.
2. From an approved NAS operator shell, run the previous three application images with the existing private Compose environment/ingress overlay:

   ```sh
   root=/volume1/docker/aia-media-ecosystem
   AIA_RELEASE=lan-20261217-a02540c4 docker compose \
     --env-file "$root/.private/compose.env" \
     -f "$root/releases/lan-20261217-a02540c4/infra/compose/compose.yaml" \
     -f "$root/.private/ingress.override.yaml" \
     up -d --no-deps --no-build api media transfer
   ```

3. Require healthy API/Media/Transfer and retest sign-in, MFA, Media and Transfer routing. Then atomically update `.private/compose.env`'s `AIA_RELEASE` and the `current` symlink to the previous immutable release so maintenance preserves the rollback. If validation fails, run the same command with the current release/path and retain its pointers.
4. Retain all volumes, native services, private ingress and the corrected TLS renewal. Do not use `down -v` or restore the older renewal script.

Schema 9's extra table can remain with schema-8 application code; that code may relabel the schema version as 8 on startup, while preserving the additional table. A rollback to `a02540c4` retains mandatory MFA-reset enforcement. The more restrictive precautions in the previous deployment report still apply before any rollback to code older than schema 8. Rolling back application code does not restore deleted media/collections or revert passwords. No rollback was applied to the live service during validation.

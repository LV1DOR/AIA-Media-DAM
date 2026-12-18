# European Portuguese — deployed 18 December 2026

Release **`lan-20261217-3395a6e2`**, committed application source **`2c222aa`**, is healthy on the NAS. Source SHA-256: `3395a6e27a26f99b348017b0766c0a4380724ef6be280feef892437ada0fabc3`.

Choose **English** or **Português** (Portugal) beside dark mode. A selector is also available on sign-in, recovery, required enrollment, invitation and recipient screens. It remembers the choice for this browser/origin, updates other open tabs and document language, and preserves open forms/session state. English remains the default. Different LAN origins have separate browser preferences.

The shared interface uses European Portuguese copy: palavra-passe, utilizador, ficheiros, Definições, carregar and descarregar. Archive is **Lixo**; restoring and confirmed permanent deletion retain their existing permissions. Names, file names, user messages, tags and native field values remain unchanged. Bulk deletion still requires typing `DELETE`, as its translated instruction states. Dates, relevant sizes and counters use the chosen locale. [ADR 006](../decisions/ADR-006-EUROPEAN-PORTUGUESE.md) records the design.

Principal changes: shared `locale-provider.tsx`, `locale-switcher.tsx`, `lib/i18n.ts`, `lib/pt-PT.ts`; explicit translation calls across shared components; both root layouts; header/mobile control styling; model/browser tests and documentation. No translation service or new dependency was added. No database migration, API authorization, routing, cookie, generated URL, proxy, NAS interface or exposed port changed.

## Verification

Sanitized receipts are in [evidence](evidence/).

- **73 API/model tests** and **51 optimized fixture browser workflows** passed, without failures, flakes or skipped tests in the final suite. Fixtures use isolated identities; no real user's credentials were reset.
- Both frontends build, NAS image builds, typecheck, formatting and secret scan passed. A final mobile visual check refined the selector layout; actual deployed mobile acceptance also passed.
- Native preflight passed real ResourceSpace previews/collections and disposable approval/archive/deletion checks, with cleanup.
- Actual public-IP browser acceptance passed Portuguese password/MFA sign-in, theme/language adjacency, Lixo/Coleções/Transferências navigation, real temporary upload, correct generated public link, anonymous exact-byte native download, preserved Portuguese file/title text, shared standalone Transfer session/language, mobile fit and switching back to English. Zero page errors or missing assets; requests stayed on the public IP/port.
- Separate strict public and forced-LAN HTTPS checks validated the retained CA/IP names, pages/static assets, anonymous staff denial, cross-origin rejection and Host/SNI/internal-route restrictions.
- Five original account/security records are unchanged. SQLite quick-check is `ok`, with zero FK violations. The disposable application account and revoked transfer records were removed; native temporary cleanup completed.
- **70 current permanent files** match their pre-promotion hashes. All protected native engines and Caddy kept their container IDs/start times. API, Media and Transfer are healthy.

The first promotion detected two newly uploaded JPEGs plus their previews while comparing the original 58-file baseline. It automatically rolled back to the healthy previous application release. No original file changed or disappeared, and no new upload was removed. The operator retained that initial state/checkpoint, expanded the baseline to all 70 files, repeated native verification and successfully promoted. The final gate and receipt cover all 70 files.

Public Chromium testing used an isolated context accepting the private certificate; separate strict tests verified actual CA trust and IP identity. No human acceptance or new WAN throughput benchmark is claimed. The later requested collection hierarchy/folder imports and revised Marketing/Externo roles are a separate follow-up; this release retains the previous role policy.

## Maintenance and rollback

Existing entry points remain Media `/`, Transfer `/transfer`, invitations `/join`, anonymous receiving `/t/<id>` on `https://95.93.2.254:8443`, plus existing LAN access. Only Caddy binds NAS 8443/8444; backend services stay Docker-only, except native ResourceSpace loopback 8088. Trust the existing AIA CA through IT. Check Point, DNS and Cloudflare were not changed.

NAS root: `/volume1/docker/aia-media-ecosystem`. The consistent encrypted checkpoint is `.private/lan-20261217-3395a6e2-registry-checkpoint.tar.cms`, SHA-256 `d20dc56641c720c7c585cfbf7414c6028398f6247ac369c9acc81389914b8456`. Its digest and presence were verified. The final private receipt is `.private/lan-20261217-3395a6e2-portuguese-final.json`. The initial failed-promotion checkpoint and baseline are retained separately. No destructive restore was performed.

To roll back application images, first save a fresh consistent encrypted checkpoint, then run:

```sh
root=/volume1/docker/aia-media-ecosystem
AIA_RELEASE=lan-20261217-eec11abb docker compose \
  --env-file "$root/.private/compose.env" \
  -f "$root/releases/lan-20261217-eec11abb/infra/compose/compose.yaml" \
  -f "$root/.private/ingress.override.yaml" \
  up -d --no-deps --no-build api media transfer
```

Verify health/sign-in/routing, then atomically align `.private/compose.env`'s `AIA_RELEASE` and `current` with that previous release for persistent maintenance. Retain the live registry, original master key, media volumes and TLS renewal correction. Do not use `down -v` or restore an older identity checkpoint. Schema remains 9. The saved browser language preference is harmless when older images ignore it; switching back to this release restores the choice.

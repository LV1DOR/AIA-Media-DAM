# Library controls, metadata and remembered-device MFA

**Deployed 17 December 2026 as `lan-20261217-a02540c4`.** See [current deployment, live evidence and rollback](DEPLOYMENT.md). The sections below preserve the historical local review and its then-open validation limits.

Historical snapshot, 13 December 2026: **implemented in this workspace; not deployed at that time.** This work builds on the existing uncommitted lifecycle/routing changes and preserves those changes. No production account, MFA secret, media, native database, infrastructure or durable local review identity was modified by this task.

## Behavior

Select all fetches all matching pages on the server through one browser request, retains selected metadata independently of gallery virtualization and cancels selection when the view changes. Search/type/collection/state filters remain in effect; native calls retain the requesting identity and role gates. Account validity is checked between pages, and unfinished pending uploads are excluded without stopping pagination. The selection endpoint is separately rate-limited to six requests per minute, avoiding the ordinary browser request limit for large result sets. Deselect all, Done and Escape clear selection. Archive/restore and administrator-only permanent deletion run in batches of at most 100; the selected set itself is uncapped. Confirmation reviews a fixed selection. Each batch preflights every target and rechecks access immediately before each native write. Completed changes remain saved; failures remain selected for retry. Permanent deletion still requires archived media and typed `DELETE`. Share and collection-member requests retain their existing 100-asset limit; larger selections show disabled actions with an explanation. The legacy multi-window Download action is also bounded to 100 originals per action.

Metadata uses one explicit editorial allowlist shared by API and UI: title, caption, date, year, AIA event (`event89`), championship, credit, copyright, notes and **Keywords - Other** (`keywords`). API metadata writes must reference these available fields. Subject, emotion, built-in keyword event, recognition, landmark, person, camera/EXIF and extracted technical fields are hidden without deleting native values. Custom tag reads/writes still use the existing native keywords field and node functions.

Collection listing and membership projection use the new `aia_media_collections` binding. It calls native `get_user_collections(..., false)` to suppress automatic default creation, omits native protected defaults/Transfer-managed collections, and returns only IDs and names. The collection delete dialog confirms the name and explains that media remains. The plugin checks native readability/writeability/deletion permissions before calling `delete_collection`; no resource deletion or private native-table write is involved. These native function contracts were checked against [ResourceSpace's collection documentation](https://www.resourcespace.com/documentor/files/include-collections-functions.html); this is not evidence of execution against the installed NAS version.

The animation toggle is a normal sidebar footer control, hidden when the desktop rail is collapsed and available inside the mobile sidebar. The floating root-layout toggle has been removed from both applications. Saved preferences still affect backgrounds/cursor; the lanyard remains independent.

## Authentication and migration

Correct passwords remain mandatory. A successful MFA check, invitation completion or enrollment issues a browser-specific `aia_device` cookie for 90 days. The registry stores only its SHA-256 digest, account, absolute expiry and security version. Trusted sign-in does not renew that expiry. Unknown, forged, expired, cross-account or invalidated tokens do not bypass MFA. Logout retains browser trust. Changing/resetting a password, disabling an account or resetting MFA invalidates remembered-device authorization through the account security version. Cookies remain HttpOnly, SameSite=Strict, host-only and Secure in the HTTPS deployment. Clearing cookies/private browsing is treated as a new browser.

Settings → Staff → Reset MFA requires the target username. Administrators may also choose Reset my MFA under Account. Reset transactionally removes the old active secret, sessions, remembered devices and TOTP replay row and sets `mfa_required=1`; outstanding challenges fail their security binding and pending enrollment is discarded. Every reset account, including non-admins, is restricted to enrollment/authentication until a fresh code confirms a new secret. A successful enrollment rotates the staff session, records the consumed TOTP step, clears the requirement and remembers that browser. Operator `reset-mfa` uses the same durable requirement/revocation. Account removal also cleans remembered-device records.

Schema **8** is additive: a default-zero `mfa_required` column plus the indexed `trusted_devices` table. Existing credential hashes, encrypted TOTP secrets, identities, native mappings and sessions are not migrated or reset. Local tests use isolated temporary registries. `%LOCALAPPDATA%/AIA-Media/review-identity` and its master key were not touched. The promotion script allows an explicitly requested schema 8; registry restore rehearsal now clears remembered devices alongside sessions and recipient grants.

## Validation and evidence

Final results are recorded in [the receipt](evidence/receipt.json). API/model tests use synthetic native adapters; browser workflows use isolated synthetic media and API fixtures. They do not prove installed ResourceSpace execution or stakeholder acceptance.

| Check | Result |
| --- | --- |
| API/model tests (`pnpm test`) | 64 passed, 0 failed |
| Optimized fixture browser suite | 48 passed, 0 failed/flaky |
| Both optimized frontend builds | Passed; explicit build exit code 0 |
| Workspace typecheck, formatting, secret scan | Passed |
| Promotion/restore Python syntax | Passed |
| Installed native plugin, HTTPS transport, human acceptance | Not executed / open |

Coverage includes all 1,000 selected results, filtered selection beyond the first 48, cancellation during a delayed selection, archive partial-failure retry, bulk restore, typed bulk deletion, collection deletion with retained assets, empty collections, metadata filtering with retained custom tags, administrator reset UI, desktop/mobile regression layouts, sidebar animation persistence and unchanged lanyard behavior. Actual API tests additionally verify 10,000 selected assets through one request, unchanged native query/type/state filters, pending selection past entirely unfinished pages, remembered-device registry restart persistence, password-first authentication, unknown/expired/version-mismatched/cross-account rejection, old-session/challenge invalidation, old-secret removal, non-admin re-enrollment and administrator self-reset. Existing lifecycle, sharing, invitation, range, role and media-preservation tests remain in the suite.

Native NAS integration, PHP runtime validation, HTTPS cookie delivery and human acceptance for this candidate remain **unexecuted**. Before promotion, back up the installed/staged native plugin and registry/config, deploy the coordinated candidate, and use only disposable media/accounts to verify no automatic default, collection-only deletion, archive/bulk deletion, custom tags and a new-browser/trusted-browser/reset/re-enrollment cycle. Verify original permanent hashes and existing accounts/security fields across deployment. Do not mark the candidate deployed from fixture results.

## Rollback

The pre-edit workspace files are retained privately under `.local/library-refinements/before/`; apply only this feature's diff because the workspace already contained lifecycle/routing work. No Git reset or identity-directory cleanup is needed. The promotion gate's maximum schema changed from 7 to 8. New source files can be removed separately to revert this candidate before deployment.

For a deployed rollback, stop only application services, preserve an encrypted current registry checkpoint, restore the previous application images and native plugin/staged plugin together, and retain all native media and identity volumes. Schema 8 is additive, but an older API does not enforce the new `mfa_required` column: **disable accounts awaiting MFA re-enrollment before starting an older API**, or keep the new authentication code until those accounts enroll. Do not restore an older identity checkpoint to undo an MFA reset: that would reinstate the removed authenticator/security state. Retain the current registry and valid master key. Old frontends/logic can otherwise ignore the additional table/column; older code resumes asking for MFA at each sign-in.

Collection deletion and permanent media deletion cannot be undone by restoring application code. Archiving can be reversed through Restore; deleted collection membership requires recreation and deleted originals require an independently verified media backup. No permanent deletion or native collection removal was executed on production for this review.

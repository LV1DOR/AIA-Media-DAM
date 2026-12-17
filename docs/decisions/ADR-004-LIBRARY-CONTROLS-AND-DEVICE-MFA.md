# ADR 004: Library controls and remembered-device MFA

Accepted 13 December 2026 at the owner's request. This extends ADR 003 without changing approval roles, native media ownership or Transfer limits.

- **Select all** selects every result in the current library, archive or pending view, including unloaded pages and the current search/type/collection filters. It has no 100-item selection cap. Native operations still reauthorize each asset.
- Editors and administrators may bulk archive/restore. Only administrators may permanently delete archived selections, after typing `DELETE`. Native deletion, edit, lock and media-completion rules remain enforced. Partial successes are reported and only unsuccessful targets remain for retry.
- Metadata exposes title, caption, date, year, AIA event, championship, credit, copyright, notes and the existing `keywords` field (**Keywords - Other**). Technical metadata and built-in subject/emotion/recognition vocabularies remain preserved in ResourceSpace and are omitted from this editor. Custom tags retain their native field and tag editor.
- Collection listing calls native `get_user_collections` with automatic default creation disabled. Native protected defaults and Transfer-managed collections are hidden. Explicitly confirmed collection deletion calls native `delete_collection`, subject to native permissions; resources are retained.
- A successful authenticator check/enrollment remembers that browser for 90 days through an opaque HttpOnly, SameSite cookie (Secure in HTTPS deployments) and a hashed, expiring, account/version-bound registry record. Password verification remains required. New browsers, lost cookies, expiry or security-state invalidation require MFA again. Logout ends the staff session and retains remembered-device status.
- Administrators may reset MFA for an active account, including their own, after confirming its username. Reset removes the active encrypted authenticator secret and replay state, revokes sessions/devices and requires enrollment before workspace access for every role. Existing operator recovery follows the same requirement. No reset happens as part of installing this feature.
- The saved animation control belongs in the signed-in sidebar. It has no floating overlay on login, invitation, recipient, dialog or workspace content. Existing lanyard behavior is unchanged.

Registry schema 8 adds `users.mfa_required` (default zero) and `trusted_devices`; existing identities, master keys, authenticators, sessions, media and native mappings are retained. The candidate must be deployed with its API, both frontends and native plugin together. Review evidence, native acceptance still required and rollback constraints are recorded in [the review](../library-refinements/REVIEW.md).

## 17 December amendment and deployment

The owner requested that the floating animation control remain on sign-in before entering the workspace. It now appears on password/MFA sign-in and required enrollment screens; the signed-in workspace uses only the sidebar control. This supersedes the earlier removal from login screens. The coordinated candidate is deployed as `lan-20261217-a02540c4`; native/public-browser acceptance and rollback are recorded in [the deployment report](../library-refinements/DEPLOYMENT.md).

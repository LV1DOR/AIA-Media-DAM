# ADR 003: Library approval, archive access and account removal

Accepted 16 November 2026 at the owner's explicit request. This supersedes ADR 002's automatic publication rule for non-administrator accounts.

Administrators publish library uploads directly. All other roles submit completed uploads in native ResourceSpace state -1, pending administrator approval. Temporary AIA Transfer uploads remain independent. The administrator-only Pending approval view can publish a submission or archive it without publication. No existing media is bulk changed.

The application registry records each new native resource's uploader, completion and approval. Native uploads remain private while processing. Incomplete uploads cannot be approved, archived or permanently deleted through the application. Non-administrators cannot publish pending submissions, including submissions first archived by an administrator. Ordinary editor restore of previously approved media remains available. Pending media cannot be shared publicly; the native sharing plugin still enforces state 0 and public access on every manifest/download.

ResourceSpace's native `v` permission is required to list other contributors' pending files. The administrator-only pending list uses the existing private service identity with that permission. Preview, metadata and lifecycle actions continue to use the requesting account's mapped native identity. Editor/marketing native groups and their permissions are unchanged. Pending completion is verified with a native read: setting an unchanged archive value would return false in this ResourceSpace version.

Archive is available to administrators and media editors. Administrators may permanently delete one archived asset after entering its asset number. The plugin delegates deletion to ResourceSpace's native `delete_resource` function, retaining edit, lock, read-only-file and transcoding checks. It treats state 2 as the deletion state for that request only, avoiding a hidden intermediate trash state or direct database/file writes. This also removes native collection memberships and native external keys for the resource. Original and preview deletion cannot be undone by rolling back application code.

Administrators may remove another application account after confirming its username. Removal immediately disables the account, invalidates sessions/invitations and blocks transfer links. Active requests must drain; native transfer cleanup and managed source-account disablement must succeed before transactional deletion of the application account, profile photo, MFA state and owned transfer registry records. Source outages leave the account disabled and retryable. Native disabled identities remain for native media attribution; existing library media and audit records remain intact. Administrators cannot remove themselves.

The Connected apps group is removed. The existing Transfers sidebar and `/transfer` entry point remain available with the existing same-origin authentication and receiving routes.

The registry migration is additive, schema 7. Deployment must back up the prior native plugin/config and encrypt a consistent registry checkpoint. Validation distinguishes isolated fixtures, native NAS integrations, public HTTPS transport and owner acceptance; see the feature deployment report for evidence and rollback details.

# AIA Media and Transfer quick guide

Collection folders: use the tree in Collections, create subcollections with a parent, or choose **Import a folder** for recursive local import. Folder names do not become tags. Search a collection name from Library to find it directly; opening it includes child media. Deleting a parent keeps its media and moves child collections up. Marketing uploads directly. **Externo** replaces the displayed Media editor role and can only submit media for administrator approval and receive public transfers; it cannot browse the library or send transfers. [Instructions and rollback](../collection-folders/DEPLOYMENT.md).

Media: https://192.168.250.80:8443 · Transfer: https://192.168.250.80:8443/transfer

Use the public test endpoint https://95.93.2.254:8443 for Media and its Transfers sidebar (direct entry: /transfer). The LAN addresses above work on the AIA network or approved VPN. Recipients use the generated /t/ link without a staff login. IT must supply the AIA CA through a trusted channel after checking its fingerprint; do not bypass certificate warnings. Administrator MFA remains required.

Choose **English** or **Português** (Portugal) beside the light/dark control. Before login and on invitations/recipient pages, the language selector is at the top right. The choice is saved for this browser and address. In Portuguese, Archive is **Lixo**, with **Restaurar** and administrator-only **Eliminar definitivamente**. File names, titles, messages and tags retain their original text.

1. **Find media.** Search titles or indexed year, event, championship and tags. Choose Photos or Films. Switch between grid and list. Open a file for metadata, preview and an authorized original download. Video playback needs a supported browser codec.
2. **Contribute and approve permanent media.** Administrator and Marketing uploads publish directly. Externo uploads are submitted for administrator approval. Administrators open Pending approval to inspect and Approve and publish, or Archive without publication. Externo accounts cannot bypass approval by restoring an unapproved submission. Metadata and tag editing retain their native permissions. Existing legacy media is not mass-published.
3. **Share library media.** Select library files and choose Share. Set a title, message, lifetime and optional recipient password. Copy the one Transfer link. Originals remain in ResourceSpace; this action does not upload them into temporary storage. A source permission or archive change can stop an existing share.
4. **Send temporary files.** Use Transfers in the Media sidebar or the direct /transfer entry point. Select up to 100 files, each no larger than 20 GiB. Set a lifetime (7 days by default; 30 maximum), optional password and optional download-start limit. Upload all files before the link becomes active. Recipients can download individual originals or a combined ZIP. Temporary transfers have an independent workflow from library approval.
5. **Resume or retry.** Temporary uploads resume from confirmed 16 MiB chunks. Select exactly the same files in the original order, with the same names and sizes. Do not replace a file with different contents. Library uploads are whole-file uploads: retry incomplete files and exclude already completed submissions. Non-administrator submissions remain pending until approved. At 99%, native media processing may still be running.
6. **Manage links.** Open Transfer history to inspect either source, copy a link or revoke it. Revocation blocks gateway access immediately; source deletion/revocation retries if a backend is unavailable. Library originals survive. Already downloaded copies cannot be recalled. A download-start limit counts individual file requests, including restarted/range requests, not successful completed batches.
7. **Staff administration.** Administrators invite Externo, Marketing or Administrator accounts under Settings -> Staff. Library access provisions a separate native identity. Disable ends access and blocks links; Remove account additionally removes the application account/profile/MFA records after its username is entered and native cleanup succeeds. Source failures leave it disabled and retryable. Native disabled identities retain media attribution. Self-removal is blocked; originals and audit records are preserved. Removed usernames can be invited again. Password resets and lost-MFA recovery remain available through the existing approved workflow.

8. **Browse the archive.** Administrators can open Archive and Restore to library. Administrators can also Delete permanently after typing the asset number. This removes originals, previews and native collection memberships and cannot be undone by code rollback. Use disposable media when testing this action.

Transfer payloads are disposable and excluded from recurring backups. Backups retain permanent media and the registry, and restored links are quarantined. Do not use Transfer as an archive. No external upload requests, automated email or Transfer-to-library import are provided.

## Invitation onboarding

Staff creation uses **Settings ? Staff ? Add staff ? Create invitation**. Copy the private single-use link and send it through an approved channel. The recipient chooses a password (8?128 characters, including uppercase, a number and a symbol), scans the authenticator QR code and confirms a six-digit code. Access starts only after confirmation. Invitations expire after 48 hours; an opened password/setup flow lasts 15 minutes and can resume in the same browser. Create a replacement link from the pending staff row if it expires or the recipient changes browsers; the previous link/setup stops working. Disabling a pending user also invalidates setup. Existing active accounts keep their credentials and existing MFA policy.

The welcome badge uses the required, privately stored Profile photo (JPEG/PNG/WebP up to 5 MiB). Administrators can change explicitly public login/signup photos under Settings ? Background photos; uploads there are public and separate from the private library. No invitation email is sent automatically.

[16 November implementation, validation and rollback](../media-lifecycle/DEPLOYMENT.md).

## Deployed library and account controls

The [17 December deployment](../library-refinements/DEPLOYMENT.md) includes **Select all** across all matching pages, **Archive selected**, **Restore selected**, and administrator-only **Delete selected permanently** from Archive after typing `DELETE`. Failed bulk targets remain selected for retry. Sharing remains limited to 100 assets per transfer.

Metadata keeps useful editorial fields and **Keywords - Other**, your custom tags. Built-in subject/emotion keywords and camera data are hidden. Collections appear only when created/shared explicitly; **Delete collection** removes the collection while retaining every image/video. The **Animations** toggle is inside the sidebar (expand the desktop rail or open the mobile menu).

After one successful authenticator check, the browser is remembered for 90 days. Passwords are still required; new browsers, cleared cookies, expiry or security resets require MFA again. Logout retains browser trust. Administrators can use **Settings → Staff → Reset MFA**, confirm the username, and have the user sign in and register a new authenticator. The old setup, sessions and remembered-device records are removed. **Reset my MFA** is also available to administrators under Account and signs them out immediately.

## 17 December controls

Administrators can use Settings -> Account -> Reset my MFA, or Settings -> Staff -> Reset MFA for another active account. Confirm the username, sign in again and register a new authenticator. Reset invalidates the old setup, sessions and remembered browsers and requires fresh enrollment.

The animation control is in the sidebar after login and in the bottom-right corner on sign-in/enrollment screens. Collections starts empty for new users; Delete collection removes the collection only and keeps media. Internal protected ResourceSpace defaults remain hidden. Select all includes unloaded matching pages; use Archive selected, then restore or confirm permanent deletion from Archive. See [deployment and rollback](../library-refinements/DEPLOYMENT.md).

## Forgotten password

On either sign-in page, choose **Forgot password?**, enter your username, then enter a current six-digit code from your existing authenticator. Choose and confirm a new password. The same password rules apply as during invitation setup. Each recovery step expires after five minutes; too many attempts require waiting before trying again.

After **Password updated**, choose **Back to sign in** and use the new password with a fresh authenticator code. Wait for the next code if the current one was used for recovery. Your authenticator stays enrolled. All previous sessions and remembered browsers are revoked, so other devices must sign in again.

If the authenticator is lost, contact an administrator through the approved recovery process. Password recovery does not reset or replace the authenticator. Pending invitations, disabled accounts and accounts awaiting authenticator enrollment cannot use this flow. [Deployment, tests and rollback](../password-recovery/DEPLOYMENT.md).

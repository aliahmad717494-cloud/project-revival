# Community security checks — 30 November 2026

## Rule
Another ordinary signed-in user must not retrieve media from an unpublished post; deliberately shared assistant answers and installer downloads remain shared.

## Live tests
Two distinct, confirmed, non-admin test accounts were used against the connected backend, with real stored test objects.

| Case | Image | Video |
|---|---|---|
| Owner downloads never-published pending media | Allowed | Allowed |
| Second user downloads ready media on never-published post | Denied: 400 Object not found | Denied: 400 Object not found |
| Second user creates a signed link for that media | Denied | Denied |
| Same post temporarily published | Download allowed | Download allowed |
| Post unpublished again, regular download | Still allowed from cache | Still allowed from cache |
| Post unpublished again, unique fresh request | Denied: 400 | Denied: 400 |
| Owner downloads after unpublishing | Allowed | Allowed |

The second user also could not read the unpublished post or its media rows. Both community media findings remain active because the extended check exposed cached access after unpublishing. No permissions or product code were changed. All test posts, media rows, likes, and storage objects were removed; database counts confirmed zero remaining test posts/media/files.

## Installer
The APK bucket contains zero objects. Imported settings point to an external Google Drive download and say version 1.2, size 161609109 bytes, uploaded 2026-11-22. No build number is recorded and no binary was inspected, so this is metadata, not verified binary version information.

## Community verification
The actual home screen showed the signed-in second account. Opening Community displayed unavailable feed and saved-post services, with no page runtime exceptions. Backend calls for posts, own followers, and own following returned 404 Unknown function. Database-level own-like insert/read/delete passed, but that is not end-to-end screen verification.

Read the feed, post-card like/media/badge rendering, follow button, own follower counts, public profile search, community API adapter, server dispatcher, social read policies, and public profile badge projection. They depend on missing legacy community services. The dispatcher has no community handler. Follow and badge tables have read policies only; public-profile badge projection preserves an aggregate verified flag through its database function. No new fix is claimed for community functionality. Porting those services requires user approval and is outside this verification request.

## Security scan
Quick scan completed with four active findings before dismissal: shared knowledge, installer, community images, community videos. Deep scan started and is running asynchronously. Only shared knowledge and installer are proposed for dismissal, per explicit user intent; critical findings require the tool's approval card.

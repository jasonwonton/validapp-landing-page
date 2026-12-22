# For You profile banner and TikTok import

Compared PWA `817fedd` to iOS and API `b8cb0f9b9`. The first four synthetic regressions failed on main. Both editor renders lacked the import row, the banner stayed unchanged after a config refresh and a completed import hid the reason the profile handle stayed put.

## Checks against iOS

- `Views/Feed/ForYou/ForYouAutoProfileCard.swift` and `ViewModels/Feed/ForYouAutoProfileCardStore.swift` show the selected auto-named profile’s avatar and handle with Edit, Use my TikTok and Dismiss. Dismissal stays local to that profile. Renaming retires this card. The import control now follows the signed-in config on return to a running tab without another profile read.
- `Views/Profile/PostingIdentityEditor.swift` lines 128–129 and 181–182 offer import in Edit and refresh the profile on return. Edit from the banner, the profile switcher and Manage profiles now share a check for the signed-in account and selected destination, including when opened outside the profile grid. Imported defaults update untouched fields. Unsaved edits stay. An unsuccessful refresh prevents Save from overwriting a matched name or bio.
- `Views/Profile/TikTokImportParts.swift` lines 393–398 and `Views/Profile/TikTokImportScreen.swift` lines 455–461 show when a name was taken or refused. Use the completed status’s `profile.notes.name` in `app/api/tiktok_imports.py`. Only show this line for a matched profile option, at least one posted video and an import bound to this profile. An account-wide import status alone never identifies the destination.
- The existing `for_you_tiktok_import_enabled` switch removes the action from the banner, open profile and editor. A retired sheet closes and polling stops without a cancel or delete request. Re-enabling restores the actions. No identity or import is created by opening the editor. The server still enforces audience and posting rights. No change to account creation, public visibility, Story sharing, analytics, backend or flags.

## Copy for review

- “@[TikTok handle] was taken on Valid, so you’re still @[Valid handle].”
- “Your handle didn’t change, so you’re still @[Valid handle].”
- Reused controls and error text include “Edit”, “Use my TikTok”, “Dismiss”, “Import from TikTok”, “Bring over your videos, and your name, photo and bio if you want.”, “Couldn’t load your import. Try again.” and “OK”.

## Scope and limits

The iPhone may auto-create a profile when no profile is selected. Web setup explicitly requires a choice, with coverage in `tests/for-you-setup.spec.js`. The card appears for an existing `auto_named` profile. The web importer retains its conservative privacy rules. It starts only as the selected profile, rechecks the selected audience immediately before posting and never attaches a resumed account-wide preview to a guessed profile. No TikTok Story link or third-party call was added.

The editor uses the existing profile reads only when a user chooses import. The change adds no poller, persistent data, upload or paid service. The existing config and client rollback cover this correction. Browser checks use Android Chromium emulation and synthetic accounts. No physical device, real profile change, real TikTok import or production switch change was exercised.

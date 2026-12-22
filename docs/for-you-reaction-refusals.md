# For You reaction refusals on the PWA

When a post is limited to followers, one of the account's profiles may be able to see it while the selected profile cannot like it. Making the selected profile public does not change whom it follows. The server checks the acting profile on a like, even when another profile follows the creator. See `app/api/posting_identities_posts.py`, `app/api/posts_comment_support.py` and `app/api/posts_common.py` in six7 at `1723752cd`. The iPhone's `ForYouProfileGate.swift` identifies the same refusal.

## What the PWA does

- Only an attempted like on another profile's post, with a selected profile and a 403 `for_you_profile_not_follower`, offers a switch or a visit to the creator. The profile picker lets the user choose explicitly. The creator page lets them follow or request access under normal rules. The sheet contains no handles from the server and gives no hint which profile can follow or already follows. Switching, following or closing never replays a like.
- The optimistic count and heart return to their last confirmed values. Refused taps emit no accepted like event. Moving to another post or switching profile dismisses the offer. The existing setup, watch-only and app-off gates remain in charge. A 403 profile age or parent restriction refreshes the actor and shows its own message.
- A repost is an account save. The server checks visibility, and public posting uses the selected profile when eligible. There is no follower requirement on the acting profile for this action. See `app/api/posts_reactions.py`. A post-specific 404 or a 429 `posts_rate_limited` gets a short explanation. A plain “Not found” does not prove the post disappeared. Other save failures retain the existing explicit retry with its original visibility and profile. No retry changes a private save to public.
- No new background polling, profile matching, analytics, storage, backend changes or switches. Existing For You and saves gates apply. The extra reads are the existing user-opened switches or profiles, and one selection refresh after a profile restriction. Revert the client commit to restore the previous refusal copy.

## Copy for review

- “Followers only”
- “To like this post, follow the creator from this profile or switch to one that already follows them.”
- “Switch profile”, “View creator”, “Cancel”
- “Couldn't open profiles. Try again.”
- “This post isn't available.”
- “Too many tries. Wait a moment and try again.”
- Existing lines reused include “Your account can watch For You. Liking, commenting and following aren’t available.”, “A parent turned off For You profiles.” and “Couldn't update your like. Try again.”

## Checks and limits

The Android Chrome regression first failed on `38fc24e` because the existing toast provided no way to act. The focused Playwright tests use synthetic profiles with the same error shapes as the server. They check the two choices, dismissal, account privacy, actor changes, rollback, double-write prevention, private repost retries, and 320-pixel light and dark renders. The repost queue has separate Node coverage for unrelated status and code combinations. No affected live account, physical device, backend change or production write was used. This reproduces one cause of a refusal and does not establish how often it explains Android reports.

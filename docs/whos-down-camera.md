# Who’s Down camera and review

Source references are WhosDownCameraFlow, WhosDownReviewView, WhosDownReviewSections and WhosDownReviewModel. This browser flow takes the back photo first, then a selfie. Both images stay in the draft until Send. The existing Memento uploader finalizes the two versions of the cover. Only the plan uses the result. No daily post is created.

The existing Plans, Who’s Down and chat gates still apply. The camera requires both enable_web_mementos and enable_chat_daily_ledger. Without them the review offers later times only. School posting is a separate opt-in and the server makes the final decision. The existing optional note stays available. Audience details are paginated on demand. Counts appear only once all pages have loaded.

## Verification

Use tests/plans.spec.js with demo accounts. The light and dark camera renders use two generated video tracks. They exercise capture and JPEG encoding without accessing a real camera or writing to any service. The test suite also covers denial, delayed permission, backgrounding, disabled features, retakes, manual retry, idempotency, expired uploads and keeping a pending Send separate from discard. Test actual phones and the live feature independently before claiming device parity.

## Copy for review

- “Who's down?”, “Memento camera”, “Your plans”, “Show what you're up to”, “Plan for later”, “Your photo”, “Retake”, “Add a photo”, “Send”, “Done” and “Done · {count}”.
- “Who's down to hang out?”, “Who's down to get food?”, “Who's down for boba?”, “Who's down for a movie?”, “Who's down for the mall?”, “Who's down to play games?”, “Who's down to study?”, “Who's down for the game?”, “Who's down for something?” and “Who's down for {activity}?”.
- “Friends see your photo and tap I'm in. You only see who's in.” or “Friends see it and tap I'm in. You only see who's in.”
- “Now”, “Later today”, “This weekend”, “Pick a time”, “Who sees it”, “Your friends”, “Your friends · {count}”, “In their Recent. No push to everyone.”, “None of your friends can see it yet.”, “Load more”, “Also ping”, “Also ping: {names}” and “Friends see this on Recent. Only the friends you pick get a ping.”
- “That photo could not be captured. Please try again.”, “Camera paused.”, “The camera needs a connection to load. Reconnect and try again.”, “Live capture is unavailable here. Open in a supported browser.” and “That upload expired. Tap Send to try again.”

The shared Chats discovery read is checked on entry and again before uploading a new cover. A processing response keeps both upload receipts so Send retries finalization without replacing stored bytes.

Additional copy for review includes “You have no open plans left. Try again when one ends.”, “Couldn't check your plans. Try again.” and “Your photo is still processing. Try again in a moment.”

## Preview startup

A granted stream can stall while the browser starts playback. The camera now separates the permission prompt from preview startup. If the browser reports playback with current video data, the shutter can be used. After two seconds without that signal or a resolved play request, the preview reattaches the same granted stream once. A second timeout stops the tracks and leaves the existing retry action usable. Closing cancels the wait. No additional permission request, alternate camera or file picker is triggered by this recovery. The synthetic startup cases are in scripts/tests/camera-preview.test.mjs.

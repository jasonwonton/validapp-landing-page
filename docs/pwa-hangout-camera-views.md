# Hangout camera views

The album now shows one camera view at a time, matching the iPhone HangoutAlbumViewer. The viewer uses dark camera controls in both themes and leaves native video controls alone. A second photo is decoded only on an explicit switch. The previous view stays on screen if decoding fails. Navigating to another item discards a late result. No new server calls, flags, permissions, sharing, downloads or external destinations. Existing Hangout eligibility and media URLs apply. Revert the web merge or restore the preceding web pin to roll back.

The initial test found two visible images. Local integrated Android Chromium passed 14 viewer and paging checks. Inspected the light and dark 320px renders and checked keyboard focus, stale swaps and missing images.

Reused wording for review includes “⇄ Alternate view”, “⇄ Primary view”, “Show alternate Memento view”, “Show primary Memento view” and “That Memento view could not be opened.”

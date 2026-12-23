# For You like confirmation on the web

The iOS client addresses likes to the post owner (PostingIdentitiesAPI.swift and PostsAPI.swift). APIClient can retry idempotent requests. Web uses the existing server state for a lost response because a repeated action can be attributed to a different profile.

A controlled test committed a demo like, waited 2.1 seconds and dropped the response. The heart used to revert. HTTP 408, 5xx and transport status 0 during a write now allow one read of the same post. Only an explicit matching liked_by_me on the same viewer and a freshly confirmed selection can settle it. No extra write or like analytics event. The count comes from the returned post when available. A definite refusal still reverts and follows existing recovery.

The creator endpoint refreshes one post, the main endpoint reads one post. These reads share no persistent cache. Superseding taps or reset cancel an outstanding post read. An explicit Undo still serializes behind a sent write. Checking the selection is shared with the feed. A profile change invalidates pending reactions. A disabled feed or parent restriction uses existing controls.

Verification covers both routes, counts, omitted cards, late responses, account switches, refusal, sign-out, Undo and delayed success. The browser case uses a demo transport, not a real user. A server that cannot return current state may still require a fresh tap. No new copy, switches, data model or rollout cohorts. Revert this change or restore the previous web release.

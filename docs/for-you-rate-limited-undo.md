# Removing a repost after a rate limit

When a public repost reaches the server but the reply is lost, a rate-limited Undo cannot prove the repost was removed. The feed now keeps the existing removal Retry alongside the wait message. It honors a supplied Retry-After for this action. An explicit Retry sends only DELETE, never a fresh repost. No timers or background writes.

The existing saves switch and session guards apply. Ordinary refused reposts still show only their explanation. No new copy, persisted data, API changes, additional automatic requests or experiment. Revert this web commit to restore the prior behavior.

The lost PUT reply followed by a rejected removal reproduced on main in a Node check and a synthetic Android Chromium journey. After the change 16 Node checks and 14 Android Chromium checks passed, including both themes. Reviewed failed Undo, cooldown, repeated taps, sign-out, actor changes, confirmed fresh cards and disabled saves. No real account or device tested.

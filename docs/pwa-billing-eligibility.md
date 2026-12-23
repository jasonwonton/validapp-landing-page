# God Mode billing on the web

The browser billing response can explicitly deny checkout. Previously the PWA treated every missing yearly plan as a weekly offer and every yearly checkout conflict as a reason to try weekly. That could show a price to an Apple-managed account or invite a second subscription when an existing web payment needed attention.

Profile and the paywall now use the same server price. The first paywall read keeps Earn usable while checkout eligibility is pending. An explicit denial hides purchase and renewal text. Only an account with a blocked web subscription and a server-authorized portal can open Manage billing here. A yearly plan withdrawn at checkout still falls back to weekly. Other checkout conflicts refresh billing. Older responses without plan information keep the legacy checkout request.

A billing read can repair a missed webhook. If the account still looks inactive after Profile finishes, the client rechecks the user once. Only a confirmed entitlement for the same login enables benefits. An older billing response cannot supersede a newer one.

The static carousel moved into an inert HTML template. The existing weekly reveal count, account-specific Memify policy, and animated artwork still apply. The release marker is unchanged.

## Review

New messages are “This account’s God Mode billing is managed through Apple.” and “Checkout is unavailable right now.” The actions reuse “Earn God Mode” and “Manage billing”.

The server keeps controlling availability, plans, access, and payment authorization. No price, backend, flag, recurring work, cache, or experiment changes. Roll back the web bundle as a unit. Keep eligibility and session checks consistent for all accounts.

Local Playwright checks in god-mode-eligibility, god-mode-yearly, and billing-session-transition use demo or intercepted responses and simulated checkout tabs. Real purchases, invites, and grants are outside these checks.
